/**
 * Lectura de historial operativo desde Firestore (turnos, ventas, gastos, vales).
 *
 * Usado por el panel admin cuando la PC no tiene (o no tiene completo)
 * el SQLite del local — ej. admin desde casa.
 *
 * Paths:
 *   licenses/{tenantId}/shifts/{shiftId}
 *   licenses/{tenantId}/sales/{saleId}
 *   licenses/{tenantId}/expenses/{expenseId}
 *   licenses/{tenantId}/employeeVales/{id}
 */

import { debtPaymentMethod } from '../lib/debtPaymentMethod'
import { shiftDebtSummary } from '../lib/shiftDebtSummary'
import { cashDebtCollected } from '../lib/debtCash'
import { getFirestore, collection, getDocs, doc, getDoc, query, where, orderBy } from 'firebase/firestore'
import log from 'electron-log'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import { getBusinessConfig } from '../businessConfig'
import {
  cashAmountFromDeposit,
  digitalAmountFromDeposit,
  depositPaymentsToJson,
} from '../lib/depositPayments'
import { argentinaCivilDay, argentinaEndOfDayIso, argentinaMidnightIso, buildCashHandoverAudit, coerceInjectReason, isSobreAparte, normalizeSurchargePercent, parseBillLines, parseMerchLinesFromUnknown, parseSaleTickets, parseTalonSummary, sobreAparteShown, type SaleLineSource, type SalePriceFlag, type SalePriceOrigin } from '@carniceria/shared'
import { closedByOther, historyListRowFromFicha } from './historyListRow'
import { parsePartialDeliveries } from '../db/partialDeliveries'
import { historyVisitLinesFromSnapshots, unpaidArrivalFromIntake } from './historyVisitLines'
import type {
  HistoryShiftRow,
  HistoryShiftDetail,
  HistorySaleRow,
  HistoryExpenseRow,
  HistoryOrderRow,
  HistoryDebtRow,
  HistoryValeRow,
  RemoteEmployeeValeRow,
  ShiftType,
} from '../../src/types/hw-api'

interface FsShift {
  id: string
  storeId: string
  userId: string
  cashierName?: string | null
  closedByUserId?: string | null
  closedByName?: string | null
  shiftType: ShiftType
  startedAt: string
  closedAt: string | null
  openingCash: number
  closingCash: number | null
  cashLeft?: number | null
  deliveredAmount: number | null
  deliveredTo: string | null
  notes: string | null
  source?: string
  openingBills?: unknown
  closingBills?: unknown
  handoverExpectedBills?: unknown
  openingBillsCounted?: boolean
  closingBillsCounted?: boolean
  handoverFromShiftId?: string | null
  handoverFromCashierName?: string | null
  handoverFromClosedAt?: string | null
  soldTotal?: number | null
  cashTotal?: number | null
  cardWalletTotal?: number | null
  debtTotal?: number | null
  expenseTotal?: number | null
  contributionTotal?: number | null
  walletCashTotal?: number | null
  moneySnapshottedAt?: string | null
  sobreAparteTotal?: number | null
  providerAccountTotal?: number | null
  partialDeliveries?: unknown
  talonControl?: unknown
  cashMargin?: number | null
}

interface FsSaleItem {
  productName?: string | null
  quantity: number
  unitPrice: number
  subtotal: number
  listPrice?: number | null
  priceFlag?: string | null
  priceOrigin?: string | null
  scaleSource?: unknown
  ticketNo?: unknown
}

function fsPriceFlag(value: unknown): SalePriceFlag | null {
  return value === 'changed' || value === 'no_list' ? value : null
}

function fsPriceOrigin(value: unknown): SalePriceOrigin | null {
  return value === 'typed' || value === 'order' || value === 'ticket' ? value : null
}

interface FsSalePayment {
  paymentMethod: 'cash' | 'debit' | 'wallet' | 'credit' | 'unknown'
  amount: number
}

interface FsSale {
  id: string
  shiftId: string
  storeId: string
  total: number
  status: string
  isDebt: boolean
  manualEntry: boolean
  createdAt: string
  discountException?: boolean
  discountPercent?: number
  discountAmount?: number
  surchargeAmount?: number
  surchargePercent?: number
  notes?: string | null
  items?: FsSaleItem[]
  tickets?: unknown
  payments?: FsSalePayment[]
}

interface FsExpense {
  id: string
  shiftId: string
  concept?: string | null
  providerName?: string | null
  amount: number
  notes?: string | null
  createdAt: string
  createdBy: string
  deleted?: boolean
  kind?: 'expense' | 'inject'
  injectReason?: 'aporte' | 'wallet_cash' | string | null
  /** Solo Efectivo por digital con recargo. Ausente en los viejos. */
  surchargePercent?: number | null
  surchargeAmount?: number | null
  voidedAt?: string | null
  voidedByName?: string | null
  voidedReason?: string | null
}

interface FsOrder {
  id?: string
  customerName?: string
  phone?: string | null
  items?: string
  depositAmount?: number
  depositMethod?: string | null
  depositPayments?: unknown
  depositShiftId?: string | null
  depositRefundedAt?: string | null
  depositRefundedByName?: string | null
  createdAt?: string
  status?: string
  deleted?: boolean
}

interface FsDebtEvent {
  id?: string
  customerId?: string
  saleId?: string | null
  shiftId?: string | null
  amount?: number
  eventType?: string
  notes?: string | null
  createdAt?: string
  paymentMethod?: string | null
  /** En un 'reopened': el cobro que anula. */
  voidsEventId?: string | null
  createdByName?: string | null
  deleted?: boolean
}

const FIRESTORE_IN_LIMIT = 30
const HISTORY_DEFAULT_DAYS = 7

export function defaultHistoryFromDate(now = new Date()): string {
  const d = new Date(now)
  d.setDate(d.getDate() - HISTORY_DEFAULT_DAYS)
  return d.toISOString().slice(0, 10)
}

function chunkIds(ids: string[], size = FIRESTORE_IN_LIMIT): string[][] {
  const out: string[][] = []
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size))
  return out
}

export interface HistoryShiftsFilter {
  fromDate?: string
  toDate?: string
  effectiveStoreId: string | null
}

function saleToHistoryRow(s: FsSale): HistorySaleRow {
  const payments = s.payments ?? []
  const cashAmount = payments.filter(p => p.paymentMethod === 'cash').reduce((a, p) => a + p.amount, 0)
  // «Sin saber el medio» no es efectivo ni digital.
  const digitalAmount = payments
    .filter(p => p.paymentMethod !== 'cash' && p.paymentMethod !== 'unknown')
    .reduce((a, p) => a + p.amount, 0)
  const methods = [...new Set(payments.map(p => p.paymentMethod))]
  const byMethod = new Map<FsSalePayment['paymentMethod'], number>()
  for (const pay of payments) byMethod.set(pay.paymentMethod, (byMethod.get(pay.paymentMethod) ?? 0) + pay.amount)
  return {
    id: s.id,
    createdAt: s.createdAt,
    total: s.total,
    status: s.status === 'cancelled' ? 'cancelled' : 'confirmed',
    cashAmount,
    digitalAmount,
    paymentMethods: methods,
    payments: [...byMethod.entries()].map(([method, amount]) => ({ method, amount })),
    discountAmount: typeof s.discountAmount === 'number' && Number.isFinite(s.discountAmount)
      ? Math.max(0, Math.round(s.discountAmount))
      : 0,
    manualEntry: s.manualEntry ?? false,
    isDebt: s.isDebt ?? false,
    discountException: s.discountException === true,
    discountPercent: typeof s.discountPercent === 'number' && Number.isFinite(s.discountPercent)
      ? Math.min(100, Math.max(0, Math.round(s.discountPercent)))
      : 0,
    surchargeAmount: typeof s.surchargeAmount === 'number' && Number.isFinite(s.surchargeAmount)
      ? Math.max(0, Math.round(s.surchargeAmount))
      : 0,
    surchargePercent: normalizeSurchargePercent(s.surchargePercent),
    customerName: null,
    notes: typeof s.notes === 'string' ? s.notes : null,
    items: (s.items ?? []).map(i => ({
      productName: i.productName ?? '(producto)',
      quantity: i.quantity,
      unit: 'kg' as const,
      unitPrice: i.unitPrice,
      subtotal: i.subtotal,
      listPrice: typeof i.listPrice === 'number' && Number.isFinite(i.listPrice) ? i.listPrice : null,
      priceFlag: fsPriceFlag(i.priceFlag),
      priceOrigin: fsPriceOrigin(i.priceOrigin),
      scaleSource: fsScaleSource(i.scaleSource),
      ticketNo: typeof i.ticketNo === 'number' && Number.isInteger(i.ticketNo) ? i.ticketNo : null,
    })),
    tickets: parseSaleTickets(s.tickets),
  }
}

function fsScaleSource(value: unknown): SaleLineSource | null {
  return value === 'kretz' || value === 'systel' || value === 'typed' || value === 'bag_button' || value === 'order'
    ? value
    : null
}

/**
 * Lista turnos desde Firestore recortados por fecha (default 7 días) y local.
 * Una lectura por ficha. Ventas, gastos, señas y fiados se piden al abrir el turno.
 */
export async function fetchHistoryShiftsFromFirestore(
  filter: HistoryShiftsFilter,
): Promise<HistoryShiftRow[]> {
  if (!isFirebaseAvailable()) return []

  const config = getBusinessConfig()
  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const tenant = config.tenant_id
  const fromDay = filter.fromDate ?? defaultHistoryFromDate()
  const toDay = filter.toDate ?? argentinaCivilDay(new Date())
  const from = argentinaMidnightIso(fromDay) ?? `${fromDay}T03:00:00.000Z`
  const toEnd = argentinaEndOfDayIso(toDay) ?? `${toDay}T02:59:59.999-03:00`

  const shiftsCol = collection(firestore, 'licenses', tenant, 'shifts')
  const shiftConstraints = [
    where('startedAt', '>=', from),
    where('startedAt', '<=', toEnd),
    orderBy('startedAt', 'desc'),
  ]
  if (filter.effectiveStoreId) {
    shiftConstraints.unshift(where('storeId', '==', filter.effectiveStoreId))
  }
  const shiftsSnap = await getDocs(query(shiftsCol, ...shiftConstraints))

  const rows: HistoryShiftRow[] = []
  for (const d of shiftsSnap.docs) {
    const s = d.data() as FsShift
    if (s.shiftType !== 'morning' && s.shiftType !== 'evening') continue
    if (!s.startedAt) continue
    rows.push(historyListRowFromFicha({
      id: s.id ?? d.id,
      shiftType: s.shiftType,
      startedAt: s.startedAt,
      closedAt: s.closedAt ?? null,
      cashierName: s.cashierName ?? s.userId,
      closedByOther: closedByOther(s),
      storeId: s.storeId,
      openingCash: Number(s.openingCash ?? 0),
      source: s.source,
      soldTotal: s.soldTotal ?? null,
      cashTotal: s.cashTotal ?? null,
      cardWalletTotal: s.cardWalletTotal ?? null,
      debtTotal: s.debtTotal ?? null,
      expenseTotal: s.expenseTotal ?? null,
      contributionTotal: s.contributionTotal ?? null,
      walletCashTotal: s.walletCashTotal ?? null,
      moneySnapshottedAt: s.moneySnapshottedAt ?? null,
      cashLeft: s.cashLeft ?? null,
      closingCash: s.closingCash ?? null,
      deliveredAmount: s.deliveredAmount ?? null,
      cashMargin: s.cashMargin ?? null,
    }))
    const talonSummary = parseTalonSummary(s.talonControl)
    if (talonSummary) rows[rows.length - 1].talonSummary = talonSummary
  }
  return rows
}

/** Preferir la ficha sellada y, si ambas lo están, la de más vendido. Empate → local. */
export function mergeHistoryShiftRows(
  local: HistoryShiftRow[],
  remote: HistoryShiftRow[],
): HistoryShiftRow[] {
  const byId = new Map<string, HistoryShiftRow>()
  for (const r of remote) byId.set(r.id, r)
  for (const l of local) {
    const existing = byId.get(l.id)
    if (!existing || historyShiftRowScore(l) >= historyShiftRowScore(existing)) {
      const talonSummary = l.talonSummary ?? existing?.talonSummary
      byId.set(l.id, talonSummary ? { ...l, talonSummary } : l)
    }
  }
  return Array.from(byId.values())
}

export function historyShiftRowScore(row: HistoryShiftRow): number {
  const sealed = row.totalsSealed ? 1_000_000_000 : 0
  return sealed + (row.totalRevenue ?? 0) + (row.totalExpenses ?? 0) + (row.totalDeposits ?? 0)
}

/** Abiertos primero, después los más recientes. Aplicar antes de paginar. */
export function sortHistoryShiftRowsNewestFirst(rows: HistoryShiftRow[]): HistoryShiftRow[] {
  return [...rows].sort((a, b) => {
    const aOpen = a.closedAt ? 0 : 1
    const bOpen = b.closedAt ? 0 : 1
    if (aOpen !== bOpen) return bOpen - aOpen
    return b.startedAt.localeCompare(a.startedAt)
  })
}

export function historyShiftDetailIsEmpty(detail: HistoryShiftDetail): boolean {
  return (
    detail.sales.length === 0
    && detail.expenses.length === 0
    && detail.deposits.length === 0
    && detail.debts.length === 0
    && detail.vales.length === 0
  )
}

function unionUnpaidArrivals(
  remote: HistoryShiftDetail['unpaidArrivals'],
  local: HistoryShiftDetail['unpaidArrivals'],
): NonNullable<HistoryShiftDetail['unpaidArrivals']> {
  const byId = new Map<string, NonNullable<HistoryShiftDetail['unpaidArrivals']>[number]>()
  for (const row of remote ?? []) byId.set(row.intakeId, row)
  for (const row of local ?? []) byId.set(row.intakeId, row)
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

function unionById<T extends { id: string; createdAt: string }>(remote: T[], local: T[]): T[] {
  const byId = new Map<string, T>()
  for (const row of remote) byId.set(row.id, row)
  for (const row of local) byId.set(row.id, row)
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/**
 * La PC del admin no tiene el SQLite del local. Si acá hay un fiado o el cierre
 * y en la nube están las ventas y los gastos, se muestran los dos lados.
 * El mismo id no se duplica: gana el de esta PC.
 */
export function mergeHistoryShiftDetails(
  local: HistoryShiftDetail,
  remote: HistoryShiftDetail,
): HistoryShiftDetail {
  const sales = unionById(remote.sales, local.sales)
  const expenses = unionById(remote.expenses, local.expenses)
  const debts = unionById(remote.debts, local.debts)
  const deposits = unionById(remote.deposits, local.deposits)
  const vales = unionById(remote.vales, local.vales)
  const chosen = local.shift.closedAt
    ? local.shift
    : remote.shift.closedAt
      ? remote.shift
      : local.shift
  const shift = {
    ...chosen,
    sobreAparteTotal: chosen.sobreAparteTotal ?? local.shift.sobreAparteTotal ?? remote.shift.sobreAparteTotal ?? null,
    providerAccountTotal: chosen.providerAccountTotal ?? local.shift.providerAccountTotal ?? remote.shift.providerAccountTotal ?? null,
    cashMargin: chosen.cashMargin ?? local.shift.cashMargin ?? remote.shift.cashMargin ?? null,
    // La PC que abrió el turno tiene la lista; si esta no, vale la de la nube.
    partialDeliveries: local.shift.partialDeliveries?.length
      ? local.shift.partialDeliveries
      : remote.shift.partialDeliveries ?? [],
  }

  const confirmed = sales.filter(s => s.status === 'confirmed')
  const totalRevenue = confirmed.reduce((a, s) => a + s.total, 0)
  const totalCashSales = confirmed.reduce((a, s) => a + s.cashAmount, 0)
  const totalDebitSales = confirmed.reduce((a, s) => a + (s.paymentMethods.includes('debit') ? s.digitalAmount : 0), 0)
  const totalWalletSales = confirmed.reduce((a, s) => a + (s.paymentMethods.includes('wallet') ? s.digitalAmount : 0), 0)
  const totalCreditSales = confirmed.reduce((a, s) => a + (s.paymentMethods.includes('credit') ? s.digitalAmount : 0), 0)
  const totalExpenses = expenses.filter(e => e.kind !== 'inject' && !e.voidedAt).reduce((a, e) => a + e.amount, 0)
  const totalCashInjects = expenses
    .filter(e => e.kind === 'inject' && !isSobreAparte(e.injectReason) && !e.voidedAt)
    .reduce((a, e) => a + e.amount, 0)
  const liveDeposits = deposits.filter(d => !d.refundedAt)
  const cashDeposits = liveDeposits.reduce((a, d) => a + cashAmountFromDeposit({
    depositAmount: d.depositAmount,
    depositMethod: d.depositMethod,
    depositPayments: depositPaymentsToJson(d.depositPayments),
  }), 0)
  const digitalDeposits = liveDeposits.reduce((a, d) => a + digitalAmountFromDeposit({
    depositAmount: d.depositAmount,
    depositMethod: d.depositMethod,
    depositPayments: depositPaymentsToJson(d.depositPayments),
  }), 0)
  // Solo efectivo (antes sumaba también tarjeta y billetera); un cobro anulado resta.
  const cashDebtPayments = cashDebtCollected(debts)

  return {
    shift,
    // El turno anterior puede ser de otra PC: si acá no se sabe lo que dejó, vale lo de la nube.
    cashHandover: local.cashHandover?.expected && local.cashHandover.expected.total == null
      && remote.cashHandover?.expected?.total != null
      ? remote.cashHandover
      : local.cashHandover ?? remote.cashHandover,
    talonSummary: local.talonSummary ?? remote.talonSummary ?? null,
    sales,
    expenses,
    debts,
    deposits,
    vales,
    unpaidArrivals: unionUnpaidArrivals(remote.unpaidArrivals, local.unpaidArrivals),
    summary: {
      salesCount: confirmed.length,
      totalRevenue,
      totalCashSales,
      totalDebitSales,
      totalWalletSales,
      totalCreditSales,
      totalExpenses,
      totalCashInjects,
      cashDeposits,
      digitalDeposits,
      cashInHand: shift.openingCash + totalCashSales + cashDeposits + cashDebtPayments + totalCashInjects - totalExpenses,
      ...shiftDebtSummary(debts, sales),
    },
  }
}

/**
 * Detalle de un turno desde Firestore. null si no existe.
 */
/**
 * «Quedó en la caja» del turno anterior, para la entrega del cambio cuando
 * esa cajera no contó billetes. Una lectura, solo en ese caso.
 */
async function handoverPreviousCashLeft(
  firestore: ReturnType<typeof getFirestore>,
  tenantId: string,
  shift: FsShift,
): Promise<number | null> {
  const previousId = shift.handoverFromShiftId
  if (!previousId || parseBillLines(shift.handoverExpectedBills).length > 0) return null
  try {
    const snap = await getDoc(doc(firestore, 'licenses', tenantId, 'shifts', previousId))
    const value = snap.exists() ? (snap.data() as FsShift).cashLeft : null
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  } catch (err) {
    log.warn('[history-firestore] No se pudo leer el turno anterior para la entrega del cambio', err)
    return null
  }
}

export async function fetchHistoryShiftDetailFromFirestore(
  shiftId: string,
  hideMediaResPrice = false,
): Promise<HistoryShiftDetail | null> {
  if (!isFirebaseAvailable()) return null

  const config = getBusinessConfig()
  const app = getFirebaseApp()
  const firestore = getFirestore(app)

  try {
    const shiftRef = doc(firestore, 'licenses', config.tenant_id, 'shifts', shiftId)
    const shiftSnap = await getDoc(shiftRef)
    if (!shiftSnap.exists()) return null

    const shift = { ...(shiftSnap.data() as FsShift), id: shiftId }
    const previousCashLeft = await handoverPreviousCashLeft(firestore, config.tenant_id, shift)

    const tenant = config.tenant_id
    const salesCol = collection(firestore, 'licenses', tenant, 'sales')
    const expensesCol = collection(firestore, 'licenses', tenant, 'expenses')
    const ordersCol = collection(firestore, 'licenses', tenant, 'orders')
    const debtsCol = collection(firestore, 'licenses', tenant, 'customerDebtEvents')
    const valesCol = collection(firestore, 'licenses', tenant, 'employeeVales')

    // Queries por shiftId: no bajan la colección entera (a diferencia de la lista).
    const [salesSnap, expensesSnap, ordersSnap, refundedSnap, debtsSnap, valesSnap] = await Promise.all([
      getDocs(query(salesCol, where('shiftId', '==', shiftId))),
      getDocs(query(expensesCol, where('shiftId', '==', shiftId))),
      getDocs(query(ordersCol, where('depositShiftId', '==', shiftId))),
      getDocs(query(ordersCol, where('depositRefundedShiftId', '==', shiftId))),
      getDocs(query(debtsCol, where('shiftId', '==', shiftId))),
      getDocs(query(valesCol, where('shiftId', '==', shiftId))),
    ])

    const historySales: HistorySaleRow[] = []
    let totalDebitSales = 0
    let totalWalletSales = 0
    let totalCreditSales = 0
    for (const d of salesSnap.docs) {
      const s = { ...(d.data() as FsSale), id: (d.data() as FsSale).id ?? d.id }
      historySales.push(saleToHistoryRow(s))
      if (s.status === 'confirmed') {
        for (const p of s.payments ?? []) {
          if (p.paymentMethod === 'debit') totalDebitSales += p.amount
          else if (p.paymentMethod === 'wallet') totalWalletSales += p.amount
          else if (p.paymentMethod === 'credit') totalCreditSales += p.amount
        }
      }
    }
    historySales.sort((a, b) => a.createdAt.localeCompare(b.createdAt))

    const historyExpenses: HistoryExpenseRow[] = []
    for (const d of expensesSnap.docs) {
      const e = d.data() as FsExpense
      // Un gasto anulado también viaja con `deleted` (por el celu): acá se muestra tachado.
      if (e.deleted === true && !e.voidedAt) continue
      historyExpenses.push({
        id: e.id ?? d.id,
        createdAt: e.createdAt,
        concept: e.concept ?? undefined,
        provider: e.providerName ?? undefined,
        amount: e.amount,
        notes: e.notes ?? null,
        createdBy: e.createdBy,
        kind: e.kind === 'inject' ? 'inject' : 'expense',
        injectReason: e.kind === 'inject' ? coerceInjectReason(e.injectReason) : undefined,
        ...(typeof e.surchargeAmount === 'number' && Number.isFinite(e.surchargeAmount)
          ? { surchargePercent: Number(e.surchargePercent) || 0, surchargeAmount: e.surchargeAmount }
          : {}),
        voidedAt: e.voidedAt ?? null,
        voidedByName: e.voidedByName ?? null,
        voidedReason: e.voidedReason ?? null,
      })
    }
    historyExpenses.sort((a, b) => a.createdAt.localeCompare(b.createdAt))

    const intakesSnap = await getDocs(query(
      collection(firestore, 'licenses', tenant, 'merchandiseIntakes'),
      where('shiftId', '==', shiftId),
    ))
    const unpaidArrivals: NonNullable<HistoryShiftDetail['unpaidArrivals']> = []
    for (const intakeDoc of intakesSnap.docs) {
      const data = intakeDoc.data() as Record<string, unknown>
      if (data['deleted'] === true || data['status'] === 'draft') continue
      const lines = parseMerchLinesFromUnknown(data['lines'], {
        intakeId: intakeDoc.id,
        category: data['category'],
        unit: data['unit'],
        quantity: data['quantity'],
      })
      const intakeId = typeof data['id'] === 'string' ? data['id'] : intakeDoc.id
      const createdAt = typeof data['createdAt'] === 'string' ? data['createdAt'] : ''
      if (data['paymentKind'] === 'none') {
        const arrival = unpaidArrivalFromIntake({
          intakeId,
          createdAt,
          providerName: typeof data['providerName'] === 'string' ? data['providerName'] : null,
          paymentKind: 'none',
          status: typeof data['status'] === 'string' ? data['status'] : 'confirmed',
          lines,
        })
        if (arrival) unpaidArrivals.push(arrival)
        continue
      }
      const expenseId = typeof data['expenseId'] === 'string' ? data['expenseId'] : ''
      const expense = historyExpenses.find(row => row.id === expenseId)
      if (!expense) continue
      const visitLines = historyVisitLinesFromSnapshots(lines, hideMediaResPrice)
      if (visitLines.length === 0) continue
      expense.lineNames = visitLines.map(line => line.name)
      expense.visitLines = visitLines
      expense.intakeId = intakeId
      expense.intakeCreatedAt = createdAt || expense.createdAt
    }

    const saleIds = [...new Set(historySales.filter(s => s.isDebt).map(s => s.id))]
    const extraDebtSnaps = await Promise.all(
      chunkIds(saleIds).map(chunk => getDocs(query(debtsCol, where('saleId', 'in', chunk)))),
    )
    const debtsById = new Map<string, FsDebtEvent & { id: string }>()
    for (const snap of [debtsSnap, ...extraDebtSnaps]) {
      for (const d of snap.docs) {
        const e = d.data() as FsDebtEvent
        if (e.deleted === true) continue
        const id = e.id ?? d.id
        if (debtsById.has(id)) continue
        const fromShift = e.shiftId === shiftId
        const type = e.eventType === 'debt' ? 'created' : e.eventType
        const fromSale = type === 'created' && Boolean(e.saleId && saleIds.includes(e.saleId))
        if (!fromShift && !fromSale) continue
        debtsById.set(id, { ...e, id })
      }
    }

    const historyDeposits: HistoryOrderRow[] = []
    for (const d of [...ordersSnap.docs, ...refundedSnap.docs]) {
      const o = d.data() as FsOrder
      if (o.deleted === true) continue
      const depositAmount = o.depositAmount ?? 0
      if (depositAmount <= 0) continue
      const paymentsJson = depositPaymentsToJson(o.depositPayments)
      let parsedPayments: HistoryOrderRow['depositPayments'] = null
      if (paymentsJson) {
        try {
          parsedPayments = JSON.parse(paymentsJson) as HistoryOrderRow['depositPayments']
        } catch { /* ignore */ }
      }
      const status = o.status
      historyDeposits.push({
        id: o.id ?? d.id,
        customerName: o.customerName ?? '(cliente)',
        phone: o.phone ?? null,
        items: o.items ?? '',
        depositAmount,
        depositPayments: parsedPayments,
        depositMethod: (o.depositMethod ?? null) as HistoryOrderRow['depositMethod'],
        createdAt: o.createdAt ?? '',
        status: status === 'pending' || status === 'ready' || status === 'delivered' || status === 'cancelled'
          ? status
          : undefined,
        refundedAt: o.depositRefundedAt ?? null,
        refundedByName: o.depositRefundedByName ?? null,
      })
    }
    historyDeposits.sort((a, b) => a.createdAt.localeCompare(b.createdAt))

    const rawDebts = [...debtsById.values()]
    const customerIds: string[] = []
    for (const e of rawDebts) {
      if (e.customerId) customerIds.push(e.customerId)
    }

    const uniqueCustomerIds = [...new Set(customerIds)]
    const nameById = new Map<string, string>()
    await Promise.all(uniqueCustomerIds.map(async cid => {
      const snap = await getDoc(doc(firestore, 'licenses', tenant, 'customers', cid))
      if (!snap.exists()) return
      const name = (snap.data() as { name?: string }).name
      nameById.set(cid, name?.trim() || '(cliente)')
    }))

    const historyDebts: HistoryDebtRow[] = rawDebts
      .map(e => {
        const rawType = e.eventType === 'debt' ? 'created' : e.eventType
        const eventType: HistoryDebtRow['eventType'] =
          rawType === 'partial_payment'
          || rawType === 'paid'
          || rawType === 'cancelled'
          || rawType === 'reopened'
            ? rawType
            : 'created'
        return {
          id: e.id,
          createdAt: e.createdAt ?? '',
          customerName: nameById.get(e.customerId ?? '') ?? '(cliente)',
          amount: e.amount ?? 0,
          eventType,
          notes: e.notes ?? null,
          paymentMethod: debtPaymentMethod(e.paymentMethod),
          saleId: e.saleId ?? null,
          voidsEventId: e.voidsEventId ?? null,
          createdByName: e.createdByName ?? null,
        }
      })
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))

    const historyVales: HistoryValeRow[] = []
    for (const d of valesSnap.docs) {
      const v = d.data() as {
        id?: string
        employeeName?: string | null
        employeeId?: string
        amount?: number
        description?: string | null
        items?: HistoryValeRow['items']
        cancelledAt?: string | null
        createdAt?: string
        deleted?: boolean
      }
      if (v.deleted === true) continue
      historyVales.push({
        id: v.id ?? d.id,
        employeeName: v.employeeName?.trim() || v.employeeId || '(empleado)',
        amount: v.amount ?? 0,
        description: v.description ?? null,
        items: v.items ?? null,
        cancelledAt: v.cancelledAt ?? null,
        createdAt: v.createdAt ?? '',
      })
    }
    historyVales.sort((a, b) => a.createdAt.localeCompare(b.createdAt))

    const confirmedSales = historySales.filter(s => s.status === 'confirmed')
    const totalRevenue = confirmedSales.reduce((a, s) => a + s.total, 0)
    const totalCashSales = confirmedSales.reduce((a, s) => a + s.cashAmount, 0)
    const totalExpenses = historyExpenses
      .filter(e => e.kind !== 'inject' && !e.voidedAt)
      .reduce((a, e) => a + e.amount, 0)
    const totalCashInjects = historyExpenses
      .filter(e => e.kind === 'inject' && !isSobreAparte(e.injectReason) && !e.voidedAt)
      .reduce((a, e) => a + e.amount, 0)
    const liveDeposits = historyDeposits.filter(d => !d.refundedAt)
    const cashDeposits = liveDeposits.reduce((a, d) => a + cashAmountFromDeposit({
      depositAmount: d.depositAmount,
      depositMethod: d.depositMethod,
      depositPayments: depositPaymentsToJson(d.depositPayments),
    }), 0)
    const digitalDeposits = liveDeposits.reduce((a, d) => a + digitalAmountFromDeposit({
      depositAmount: d.depositAmount,
      depositMethod: d.depositMethod,
      depositPayments: depositPaymentsToJson(d.depositPayments),
    }), 0)
    // Un cobro anulado resta lo que había sumado.
    const cashDebtPayments = cashDebtCollected(rawDebts)

    return {
      talonSummary: parseTalonSummary(shift.talonControl),
      shift: {
        id: shift.id,
        shiftType: shift.shiftType,
        startedAt: shift.startedAt,
        closedAt: shift.closedAt ?? null,
        cashierName: shift.cashierName ?? shift.userId,
        closedByOther: closedByOther(shift),
        openingCash: shift.openingCash,
        closingCash: shift.closingCash,
        cashLeft: shift.cashLeft ?? null,
        deliveredAmount: shift.deliveredAmount,
        deliveredTo: shift.deliveredTo,
        sobreAparteTotal: sobreAparteShown(shift.sobreAparteTotal, historyExpenses),
        providerAccountTotal: shift.providerAccountTotal ?? null,
        cashMargin: typeof shift.cashMargin === 'number' ? shift.cashMargin : null,
        partialDeliveries: parsePartialDeliveries(shift.partialDeliveries),
        notes: shift.notes,
        source: shift.source === 'mobile' ? 'mobile' : 'desktop',
      },
      cashHandover: buildCashHandoverAudit({
        cashierName: shift.cashierName ?? shift.userId,
        startedAt: shift.startedAt,
        closedAt: shift.closedAt ?? null,
        openingBills: parseBillLines(shift.openingBills),
        closingBills: parseBillLines(shift.closingBills),
        openingCounted: shift.openingBillsCounted === true,
        closingCounted: shift.closingBillsCounted === true,
        openingCash: shift.openingCash,
        cashLeft: shift.cashLeft ?? null,
        handover: {
          fromShiftId: shift.handoverFromShiftId,
          fromCashierName: shift.handoverFromCashierName,
          fromClosedAt: shift.handoverFromClosedAt,
          expectedBills: parseBillLines(shift.handoverExpectedBills),
          cashLeft: previousCashLeft,
        },
      }),
      sales: historySales,
      expenses: historyExpenses,
      debts: historyDebts,
      deposits: historyDeposits,
      vales: historyVales,
      unpaidArrivals,
      summary: {
        salesCount: confirmedSales.length,
        totalRevenue,
        totalCashSales,
        totalDebitSales,
        totalWalletSales,
        totalCreditSales,
        totalExpenses,
        totalCashInjects,
        cashDeposits,
        digitalDeposits,
        cashInHand: shift.openingCash + totalCashSales + cashDeposits + cashDebtPayments + totalCashInjects - totalExpenses,
        ...shiftDebtSummary(historyDebts, historySales),
      },
    }
  } catch (err) {
    log.error('[historyFirestore] Error al leer detalle de turno', { shiftId, err })
    return null
  }
}

/**
 * Vales desde Firestore, filtrables por local.
 * Siempre hay un piso de fecha (default: últimos 7 días). Si viene un local,
 * la fecha entra en la misma consulta: no se bajan todos los vales de ese local.
 * Docs viejos sin `storeId` no entran al filtro por local.
 */
export async function fetchEmployeeValesFromFirestore(
  storeIdFilter: string | null,
  createdAtFrom?: string,
): Promise<RemoteEmployeeValeRow[]> {
  if (!isFirebaseAvailable()) return []

  try {
    const config = getBusinessConfig()
    const app = getFirebaseApp()
    const firestore = getFirestore(app)
    const valesCol = collection(firestore, 'licenses', config.tenant_id, 'employeeVales')
    const from = createdAtFrom ?? `${defaultHistoryFromDate()}T03:00:00.000Z`
    const constraints = [
      ...(storeIdFilter ? [where('storeId', '==', storeIdFilter)] : []),
      where('createdAt', '>=', from),
    ]
    const valesSnap = await getDocs(query(valesCol, ...constraints))

    const rows: RemoteEmployeeValeRow[] = []
    for (const d of valesSnap.docs) {
      const v = d.data() as {
        id?: string
        employeeId?: string
        employeeName?: string | null
        storeId?: string | null
        shiftId?: string | null
        amount?: number
        description?: string | null
        items?: Array<{
          productName?: string | null
          quantity?: number
          unitPrice?: number
          subtotal?: number
        }> | null
        paidAt?: string
        createdAt?: string
        cancelledAt?: string | null
        deleted?: boolean
      }
      if (v.deleted === true) continue

      const storeId = v.storeId ?? null

      if (storeIdFilter && storeId !== storeIdFilter) continue

      const employeeId = v.employeeId ?? ''
      rows.push({
        id: v.id ?? d.id,
        employeeId,
        employeeName: v.employeeName?.trim() || employeeId || '(sin nombre)',
        storeId,
        shiftId: v.shiftId ?? null,
        amount: v.amount ?? 0,
        description: v.description ?? null,
        items: (v.items ?? []).map(i => ({
          productName: i.productName ?? '(producto)',
          quantity: i.quantity ?? 0,
          unitPrice: i.unitPrice ?? 0,
          subtotal: i.subtotal ?? 0,
        })),
        paidAt: v.paidAt ?? v.createdAt ?? '',
        createdAt: v.createdAt ?? '',
        cancelledAt: v.cancelledAt ?? null,
      })
    }

    rows.sort((a, b) => b.paidAt.localeCompare(a.paidAt))
    return rows
  } catch (err) {
    log.error('[historyFirestore] Error al leer vales remotos', err)
    return []
  }
}
