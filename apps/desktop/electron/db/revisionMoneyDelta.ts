/**
 * Completa cuánto movió una corrección hecha antes de que se guardara ese dato
 * (versiones hasta la 0.7.14). Se arma con la venta o el gasto al que apunta,
 * con la misma cuenta que sella la ficha (`tallyShiftMoney`).
 *
 * Solo en la PC que tiene esa venta o ese gasto. Lo que no se puede rearmar
 * (una visita corregida) queda sin número y el Resumen avisa que no entró.
 * Lo pagado a proveedores no se rearma: en estas correcciones queda en 0.
 */
import { and, eq, isNull } from 'drizzle-orm'
import log from 'electron-log'
import {
  addShiftMoneyDelta,
  emptyShiftMoneyDelta,
  shiftMoneyDeltaJson,
  tallyShiftMoney,
  type ShiftMoneyDelta,
  type ShiftRevisionKind,
} from '@carniceria/shared'
import { getDb } from './client'
import { debtEvents, expenses, salePayments, sales, shiftRevisions } from './schema'

type AppDb = ReturnType<typeof getDb>

/** Cómo se lee cada medio en el texto de una corrección vieja («$X en débito»). */
const METHOD_BY_TEXT: Record<string, string> = {
  'sin saber el medio': 'unknown',
  'en efectivo': 'cash',
  'en débito': 'debit',
  'en billetera': 'wallet',
  'en crédito': 'credit',
}

function tallyDelta(input: Parameters<typeof tallyShiftMoney>[0], unknownTotal: number): ShiftMoneyDelta {
  const t = tallyShiftMoney(input)
  return {
    soldTotal: t.soldTotal,
    cashTotal: t.cashTotal,
    cardWalletTotal: t.cardWalletTotal,
    debtTotal: t.debtTotal,
    expenseTotal: t.expenseTotal,
    contributionTotal: t.contributionTotal,
    walletCashTotal: t.walletCashTotal,
    sobreAparteTotal: t.sobreAparteTotal,
    providerAccountTotal: t.providerAccountTotal,
    providerExpenseTotal: 0,
    unknownTotal,
    debit: t.paymentSplit.debit,
    wallet: t.paymentSplit.wallet,
    credit: t.paymentSplit.credit,
  }
}

function negate(delta: ShiftMoneyDelta): ShiftMoneyDelta {
  const out = emptyShiftMoneyDelta()
  for (const key of Object.keys(out) as (keyof ShiftMoneyDelta)[]) out[key] = -delta[key]
  return out
}

/** Lo que suma una venta como si estuviera confirmada. Null si no está en esta PC. */
function saleEffect(db: AppDb, saleId: string): ShiftMoneyDelta | null {
  const sale = db.select({ total: sales.total }).from(sales).where(eq(sales.id, saleId)).get()
  if (!sale) return null
  const payments = db.select({ method: salePayments.paymentMethod, amount: salePayments.amount })
    .from(salePayments).where(eq(salePayments.saleId, saleId)).all()
  const created = db.select({ amount: debtEvents.amount })
    .from(debtEvents).where(and(eq(debtEvents.saleId, saleId), eq(debtEvents.eventType, 'created'))).all()
  const unknownTotal = payments
    .filter(p => p.method === 'unknown')
    .reduce((acc, p) => acc + Number(p.amount ?? 0), 0)
  return tallyDelta({
    sales: [{ status: 'confirmed', total: Number(sale.total ?? 0), payments: payments.map(p => ({ method: p.method, amount: Number(p.amount ?? 0) })) }],
    debtEvents: created.map(row => ({ eventType: 'created', amount: Number(row.amount ?? 0), paymentMethod: null })),
    movements: [],
  }, unknownTotal)
}

type ExpenseRow = typeof expenses.$inferSelect

function expenseEffect(row: ExpenseRow): ShiftMoneyDelta {
  return tallyDelta({
    sales: [],
    debtEvents: [],
    movements: [{
      kind: row.kind === 'inject' ? 'inject' : 'expense',
      amount: Number(row.amount ?? 0),
      injectReason: row.injectReason,
      concept: row.concept,
    }],
  }, 0)
}

/** El ingreso que reemplazó a uno corregido: mismo turno y motivo, creado al anularse el original. */
function replacementOf(db: AppDb, original: ExpenseRow): ExpenseRow | null {
  if (original.kind !== 'inject' || !original.voidedAt || !original.shiftId) return null
  return db.select().from(expenses).where(and(
    eq(expenses.shiftId, original.shiftId),
    eq(expenses.kind, 'inject'),
    eq(expenses.createdAt, original.voidedAt),
  )).all().find(row => row.id !== original.id && row.injectReason === original.injectReason) ?? null
}

/** Null = no se puede rearmar en esta PC. */
export function rebuildRevisionDelta(
  db: AppDb,
  revision: { kind: ShiftRevisionKind; refId: string | null; beforeText: string | null; afterText: string | null },
): ShiftMoneyDelta | null {
  const { kind, refId } = revision
  if (kind === 'close') return emptyShiftMoneyDelta()
  if (!refId) return null
  if (kind === 'add_sale') return saleEffect(db, refId)
  if (kind === 'void_sale') {
    const effect = saleEffect(db, refId)
    return effect ? negate(effect) : null
  }
  if (kind === 'add_expense' || kind === 'void_expense') {
    const row = db.select().from(expenses).where(eq(expenses.id, refId)).get()
    if (!row) return null
    if (kind === 'add_expense') return expenseEffect(row)
    const removed = negate(expenseEffect(row))
    if (!revision.afterText?.startsWith('Corregido a')) return removed
    const replacement = replacementOf(db, row)
    return replacement ? addShiftMoneyDelta(removed, expenseEffect(replacement)) : null
  }
  if (kind === 'sale_method') {
    const payment = db.select({ method: salePayments.paymentMethod, amount: salePayments.amount })
      .from(salePayments).where(eq(salePayments.saleId, refId)).all()
    if (payment.length !== 1) return null
    const before = Object.entries(METHOD_BY_TEXT).find(([text]) => revision.beforeText?.endsWith(text))?.[1]
    if (!before) return null
    const amount = Number(payment[0]!.amount ?? 0)
    const now = saleMethodDelta(payment[0]!.method, amount)
    return addShiftMoneyDelta(now, negate(saleMethodDelta(before, amount)))
  }
  return null
}

function saleMethodDelta(method: string, amount: number): ShiftMoneyDelta {
  return tallyDelta({
    sales: [{ status: 'confirmed', total: 0, payments: [{ method, amount }] }],
    debtEvents: [],
    movements: [],
  }, method === 'unknown' ? amount : 0)
}

/**
 * Completa las correcciones de esta PC que no tienen el dato. Si ya habían
 * subido, se marcan para volver a subir (la nube deja agregar solo ese dato).
 * Devuelve cuántas completó.
 */
export function fillMissingRevisionDeltas(db: AppDb, shiftIds?: string[]): number {
  const rows = db.select().from(shiftRevisions).where(isNull(shiftRevisions.moneyDeltaJson)).all()
    .filter(row => !shiftIds || shiftIds.includes(row.shiftId))
  let filled = 0
  for (const row of rows) {
    let delta: ShiftMoneyDelta | null
    try {
      delta = rebuildRevisionDelta(db, row)
    } catch (err) {
      log.warn('[revisionMoneyDelta] No se pudo rearmar una corrección', { id: row.id, err })
      continue
    }
    if (!delta) continue
    db.update(shiftRevisions)
      .set({ moneyDeltaJson: shiftMoneyDeltaJson(delta), syncedAt: null })
      .where(and(eq(shiftRevisions.id, row.id), isNull(shiftRevisions.moneyDeltaJson)))
      .run()
    filled += 1
  }
  return filled
}
