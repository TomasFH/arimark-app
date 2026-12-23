/**
 * Arma los bloques de la pestaña Fiados de un turno a partir de los eventos
 * del libro.
 *
 * - Fiados creados: un renglón por fiado. Si su venta se anuló, queda anulado
 *   con el «cancelado» que generó (quién y cuándo) adentro.
 * - Cobros de fiado: un renglón por cobro. Un cobro repartido entre locales
 *   son varios eventos con la misma hora: se muestran juntos. Si tiene un
 *   'reopened' que lo apunta, queda anulado con su motivo.
 * - Otros: cancelaciones hechas desde Fiados y cualquier movimiento suelto.
 *
 * Las anulaciones no son renglones propios: van dentro de lo que anulan.
 */
import type { DebtPaymentMethod, HistoryDebtRow } from '../types/hw-api'

export interface DebtVoidInfo {
  at: string
  by: string | null
  reason: string | null
}

export interface DebtBlockRow {
  key: string
  /** Un evento del renglón (el primero): sirve para anular. */
  eventId: string
  saleId: string | null
  customerName: string
  createdAt: string
  amount: number
  notes: string | null
  eventType: HistoryDebtRow['eventType']
  paymentMethod: DebtPaymentMethod | null
  voided: DebtVoidInfo | null
}

export interface DebtBlocksModel {
  created: DebtBlockRow[]
  payments: DebtBlockRow[]
  others: DebtBlockRow[]
}

const isPayment = (d: HistoryDebtRow) => d.eventType === 'partial_payment' || d.eventType === 'paid'

function voidInfo(row: HistoryDebtRow): DebtVoidInfo {
  return { at: row.createdAt, by: row.createdByName ?? null, reason: row.notes }
}

export function buildDebtBlocks(
  debts: readonly HistoryDebtRow[],
  sales: readonly { id: string; status: string }[] = [],
): DebtBlocksModel {
  const saleStatus = new Map(sales.map(s => [s.id, s.status]))
  const voidOf = new Map<string, HistoryDebtRow>()
  for (const d of debts) {
    if (d.eventType === 'reopened' && d.voidsEventId) voidOf.set(d.voidsEventId, d)
  }

  // Cancelado que deja la anulación de una venta fiada: va dentro de ese fiado.
  const createdSaleIds = new Set(debts.filter(d => d.eventType === 'created' && d.saleId).map(d => d.saleId!))
  const saleCancelOf = new Map<string, HistoryDebtRow>()
  for (const d of debts) {
    if (d.eventType === 'cancelled' && d.saleId && createdSaleIds.has(d.saleId)) saleCancelOf.set(d.saleId, d)
  }

  const created: DebtBlockRow[] = debts
    .filter(d => d.eventType === 'created')
    .map(d => {
      const cancel = d.saleId ? saleCancelOf.get(d.saleId) : undefined
      const saleCancelled = d.saleId ? saleStatus.get(d.saleId) === 'cancelled' : false
      return {
        key: d.id,
        eventId: d.id,
        saleId: d.saleId ?? null,
        customerName: d.customerName,
        createdAt: d.createdAt,
        amount: Math.abs(d.amount),
        notes: d.notes,
        eventType: d.eventType,
        paymentMethod: null,
        voided: cancel || saleCancelled
          ? { at: cancel?.createdAt ?? d.createdAt, by: cancel?.createdByName ?? null, reason: null }
          : null,
      }
    })

  const paymentGroups = new Map<string, HistoryDebtRow[]>()
  for (const d of debts) {
    if (!isPayment(d)) continue
    const key = `${d.createdAt}|${d.customerName}|${d.eventType}|${d.paymentMethod ?? ''}`
    const list = paymentGroups.get(key) ?? []
    list.push(d)
    paymentGroups.set(key, list)
  }
  const payments: DebtBlockRow[] = [...paymentGroups.entries()].map(([key, parts]) => {
    const first = parts[0]!
    const reversal = parts.map(p => voidOf.get(p.id)).find(Boolean)
    return {
      key,
      eventId: first.id,
      saleId: first.saleId ?? null,
      customerName: first.customerName,
      createdAt: first.createdAt,
      amount: Math.round(parts.reduce((acc, p) => acc + Math.abs(p.amount), 0) * 100) / 100,
      notes: first.notes,
      eventType: first.eventType,
      paymentMethod: first.paymentMethod ?? null,
      voided: reversal ? voidInfo(reversal) : null,
    }
  })

  const others: DebtBlockRow[] = debts
    .filter(d => {
      if (d.eventType === 'reopened') return !d.voidsEventId
      if (d.eventType === 'cancelled') return !(d.saleId && createdSaleIds.has(d.saleId))
      return false
    })
    .map(d => ({
      key: d.id,
      eventId: d.id,
      saleId: d.saleId ?? null,
      customerName: d.customerName,
      createdAt: d.createdAt,
      amount: Math.abs(d.amount),
      notes: d.notes,
      eventType: d.eventType,
      paymentMethod: null,
      voided: null,
    }))

  return { created, payments, others }
}

/** Cuántos valen: lo anulado se ve tachado, pero no cuenta. */
export function activeCount(rows: readonly DebtBlockRow[]): number {
  return rows.filter(r => !r.voided).length
}

/** El número entre paréntesis de la pestaña. */
export function debtBlocksCount(model: DebtBlocksModel): number {
  return activeCount(model.created) + activeCount(model.payments) + activeCount(model.others)
}

/** Lo que vale: lo anulado no suma. */
export function activeTotal(rows: readonly DebtBlockRow[]): number {
  return rows.reduce((acc, r) => (r.voided ? acc : acc + r.amount), 0)
}
