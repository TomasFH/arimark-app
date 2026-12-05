import type { HistoryDebtRow, HistorySaleRow } from '../../src/types/hw-api'

/**
 * Línea «Fiados» del resumen de un turno: cuánto se vendió fiado.
 *
 * Igual que el cierre de caja: solo cuentan los fiados creados por ventas del
 * turno que siguen confirmadas. Los cobros, cancelaciones y reaperturas no son
 * ventas fiadas y no entran (antes se sumaban todos, con los cobros en negativo).
 *
 * Un fiado creado sin venta conocida (dato viejo) cuenta, para no perderlo.
 */
export function shiftDebtSummary(
  debts: readonly Pick<HistoryDebtRow, 'eventType' | 'amount' | 'saleId'>[],
  sales: readonly Pick<HistorySaleRow, 'id' | 'status'>[],
): { debtsCount: number; totalDebts: number } {
  const statusById = new Map(sales.map(s => [s.id, s.status]))
  const created = debts.filter(d => {
    if (d.eventType !== 'created') return false
    if (!d.saleId) return true
    const status = statusById.get(d.saleId)
    return status === undefined || status === 'confirmed'
  })
  return {
    debtsCount: created.length,
    totalDebts: Math.round(created.reduce((acc, d) => acc + Math.abs(d.amount), 0) * 100) / 100,
  }
}
