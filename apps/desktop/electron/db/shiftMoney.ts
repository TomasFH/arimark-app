/**
 * Plata del turno, calculada desde SQLite.
 *
 * La sella solo la PC que abrió el turno. Una copia bajada de Firestore
 * (openedLocally falso), aunque tenga una seña o una venta, no se calcula:
 * un cero o un parcial pisaría la ficha ya cerrada en la otra PC.
 */
import { and, eq, isNotNull, isNull, ne } from 'drizzle-orm'
import log from 'electron-log'
import { getDb } from './client'
import { debtEvents, expenses, orders, saleItems, sales, salePayments, shifts } from './schema'
import { isSobreAparte, sealedSoldHoursJson, type PaymentSplit, type ShiftMoneyFigures } from '@carniceria/shared'
import { addDepositToTotals, emptyDepositTotals } from '../lib/depositPayments'
import { readProviderExpenseTotal } from './providerExpenseTotal'

type AppDb = ReturnType<typeof getDb>

export interface ShiftMoneySnapshot {
  soldTotal: number
  cashTotal: number
  cardWalletTotal: number
  debtTotal: number
  expenseTotal: number
  contributionTotal: number
  walletCashTotal: number
  /** Sobre aparte. No entra en la caja. 0 es un dato de este cálculo. */
  sobreAparteTotal: number
  /** Ventas a cuenta de proveedor. No es efectivo ni tarjeta. 0 es un dato de este cálculo. */
  providerAccountTotal: number
  debitTotal: number
  walletTotal: number
  creditTotal: number
  moneySnapshottedAt: string
  /** 24 montos. Veinticuatro ceros son un turno sin ventas. */
  soldHoursJson: string
  /**
   * Gastos a proveedores. Null solo si no se pudo calcular:
   * el resto de la ficha se sella igual.
   */
  providerExpenseTotal: number | null
  /** Ventas confirmadas con algún producto fuera de la lista. */
  priceChangedSales: number
}

function isWalletCash(row: { injectReason: string | null; concept: string | null }): boolean {
  return row.injectReason === 'wallet_cash' || row.concept === 'Efectivo por digital'
}

/** true solo si este SQLite abrió el turno. Una copia ajena no sella. */
export function shouldSnapshotShiftMoney(
  db: AppDb,
  shift: { id: string; openedLocally: boolean },
): boolean {
  void db
  return shift.openedLocally
}

/**
 * Vendió: ventas confirmadas (el fiado cuenta el día que se vendió).
 * Efectivo: cobros, señas y cobranzas de fiado en efectivo. Sin apertura ni aportes.
 * Tarjeta y billetera: débito, crédito y billetera (ventas, señas y cobranzas).
 * Se fió: eventos `created` de las ventas del turno.
 * Gastos: salidas. Aportes: ingresos de los dueños.
 * Efectivo por digital queda aparte: no es venta, ni gasto, ni aporte.
 */
export function computeShiftMoney(
  db: Pick<AppDb, 'select'>,
  shiftId: string,
): Omit<ShiftMoneySnapshot, 'moneySnapshottedAt' | 'debitTotal' | 'walletTotal' | 'creditTotal' | 'priceChangedSales'> & { paymentSplit: PaymentSplit } {
  const confirmed = db
    .select({ status: sales.status, createdAt: sales.createdAt, total: sales.total })
    .from(sales)
    .where(and(eq(sales.shiftId, shiftId), eq(sales.status, 'confirmed')))
    .all()
  const soldTotal = confirmed.reduce((acc, row) => acc + Number(row.total ?? 0), 0)
  const startedAt = db.select({ startedAt: shifts.startedAt }).from(shifts).where(eq(shifts.id, shiftId)).get()?.startedAt ?? ''
  const hoursJson = sealedSoldHoursJson(confirmed, startedAt)

  const paymentRows = db
    .select({ method: salePayments.paymentMethod, amount: salePayments.amount })
    .from(salePayments)
    .innerJoin(sales, eq(salePayments.saleId, sales.id))
    .where(and(eq(sales.shiftId, shiftId), eq(sales.status, 'confirmed')))
    .all()

  let cashSales = 0
  let cardSales = 0
  let providerAccountTotal = 0
  const paymentSplit = { debit: 0, wallet: 0, credit: 0 }
  for (const row of paymentRows) {
    const amount = Number(row.amount ?? 0)
    if (row.method === 'cash') cashSales += amount
    else if (row.method === 'provider') providerAccountTotal += amount
    else if (addCardMethod(paymentSplit, row.method, amount)) cardSales += amount
  }

  const depositOrders = db
    .select({
      depositAmount: orders.depositAmount,
      depositMethod: orders.depositMethod,
      depositPayments: orders.depositPayments,
    })
    .from(orders)
    .where(eq(orders.depositShiftId, shiftId))
    .all()

  const depositTotals = emptyDepositTotals()
  for (const row of depositOrders) {
    if (row.depositAmount <= 0 && !row.depositPayments) continue
    addDepositToTotals(row, depositTotals)
  }
  const cardDeposits = depositTotals.debit + depositTotals.wallet + depositTotals.credit

  const debtPaymentRows = db
    .select({ amount: debtEvents.amount, paymentMethod: debtEvents.paymentMethod, eventType: debtEvents.eventType })
    .from(debtEvents)
    .where(eq(debtEvents.shiftId, shiftId))
    .all()

  let cashDebt = 0
  let cardDebt = 0
  for (const row of debtPaymentRows) {
    if (row.paymentMethod == null) continue
    // Un cobro suma; su anulación ('reopened', mismo medio y turno) resta.
    const sign = row.eventType === 'reopened' ? -1 : 1
    const amount = sign * Math.abs(Number(row.amount ?? 0))
    if (row.paymentMethod === 'cash') cashDebt += amount
    else if (addCardMethod(paymentSplit, row.paymentMethod, amount)) cardDebt += amount
  }

  const createdDebts = db
    .select({ amount: debtEvents.amount })
    .from(debtEvents)
    .innerJoin(sales, eq(debtEvents.saleId, sales.id))
    .where(and(
      eq(sales.shiftId, shiftId),
      ne(sales.status, 'cancelled'),
      eq(debtEvents.eventType, 'created'),
    ))
    .all()
  const debtTotal = createdDebts.reduce((acc, row) => acc + Number(row.amount ?? 0), 0)

  const expenseRows = db
    .select({
      amount: expenses.amount,
      kind: expenses.kind,
      injectReason: expenses.injectReason,
      concept: expenses.concept,
    })
    .from(expenses)
    // Un gasto anulado al corregir el turno no suma.
    .where(and(eq(expenses.shiftId, shiftId), isNull(expenses.voidedAt)))
    .all()

  let expenseTotal = 0
  let contributionTotal = 0
  let walletCashTotal = 0
  let sobreAparteTotal = 0
  for (const row of expenseRows) {
    const amount = Number(row.amount ?? 0)
    if (row.kind === 'inject') {
      if (isSobreAparte(row.injectReason)) sobreAparteTotal += amount
      else if (isWalletCash(row)) walletCashTotal += amount
      else contributionTotal += amount
    } else {
      expenseTotal += amount
    }
  }

  paymentSplit.debit += depositTotals.debit
  paymentSplit.wallet += depositTotals.wallet
  paymentSplit.credit += depositTotals.credit

  let providerExpenseTotal: number | null = 0
  try {
    providerExpenseTotal = readProviderExpenseTotal(db, shiftId)
  } catch (err) {
    providerExpenseTotal = null
    log.error('[shiftMoney] No se pudieron calcular los gastos a proveedores', { shiftId, err })
  }

  return {
    soldTotal,
    cashTotal: cashSales + depositTotals.cash + cashDebt,
    cardWalletTotal: cardSales + cardDeposits + cardDebt,
    debtTotal,
    expenseTotal,
    contributionTotal,
    walletCashTotal,
    sobreAparteTotal,
    providerAccountTotal,
    paymentSplit,
    soldHoursJson: hoursJson,
    providerExpenseTotal,
  }
}

/**
 * La plata del turno para medir una corrección: lo mismo que se sella, más lo
 * cobrado «Sin saber el medio» (que no tiene lugar en la ficha). Lee solo esta PC:
 * la diferencia antes/después sale bien aunque falten filas de otras PCs.
 */
export function shiftMoneyFigures(db: Pick<AppDb, 'select'>, shiftId: string): ShiftMoneyFigures {
  const computed = computeShiftMoney(db, shiftId)
  const unknownTotal = db
    .select({ amount: salePayments.amount })
    .from(salePayments)
    .innerJoin(sales, eq(salePayments.saleId, sales.id))
    .where(and(eq(sales.shiftId, shiftId), eq(sales.status, 'confirmed'), eq(salePayments.paymentMethod, 'unknown')))
    .all()
    .reduce((acc, row) => acc + Number(row.amount ?? 0), 0)
  return {
    soldTotal: computed.soldTotal,
    cashTotal: computed.cashTotal,
    cardWalletTotal: computed.cardWalletTotal,
    debtTotal: computed.debtTotal,
    expenseTotal: computed.expenseTotal,
    contributionTotal: computed.contributionTotal,
    walletCashTotal: computed.walletCashTotal,
    sobreAparteTotal: computed.sobreAparteTotal,
    providerAccountTotal: computed.providerAccountTotal,
    providerExpenseTotal: computed.providerExpenseTotal,
    unknownTotal,
    paymentSplit: { ...computed.paymentSplit },
  }
}

function addCardMethod(
  split: { debit: number; wallet: number; credit: number },
  method: string,
  amount: number,
): boolean {
  if (method === 'debit') {
    split.debit += amount
    return true
  }
  if (method === 'wallet') {
    split.wallet += amount
    return true
  }
  if (method === 'credit') {
    split.credit += amount
    return true
  }
  return false
}

/** Ventas confirmadas del turno con algún producto cobrado fuera de la lista. */
export function priceChangedSalesInShift(db: AppDb, shiftId: string): number {
  return db
    .selectDistinct({ saleId: saleItems.saleId })
    .from(saleItems)
    .innerJoin(sales, eq(saleItems.saleId, sales.id))
    .where(and(eq(sales.shiftId, shiftId), eq(sales.status, 'confirmed'), isNotNull(saleItems.priceFlag)))
    .all()
    .length
}

/** Null si esta base no tiene los movimientos del turno. */
export function snapshotShiftMoney(
  db: AppDb,
  shift: { id: string; openedLocally: boolean },
  at: string,
): ShiftMoneySnapshot | null {
  if (!shouldSnapshotShiftMoney(db, shift)) return null
  const computed = computeShiftMoney(db, shift.id)
  const { paymentSplit, ...parts } = computed
  return {
    ...parts,
    debitTotal: paymentSplit.debit,
    walletTotal: paymentSplit.wallet,
    creditTotal: paymentSplit.credit,
    priceChangedSales: priceChangedSalesInShift(db, shift.id),
    moneySnapshottedAt: at,
  }
}
