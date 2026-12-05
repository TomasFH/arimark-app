/**
 * Plata en efectivo que entró a la caja por cobros de fiado.
 *
 * Un cobro (partial_payment / paid) suma. Su anulación ('reopened', con el
 * mismo medio de pago y el mismo turno) resta. Lo demás no es plata de la caja.
 * Los montos del libro tienen signo; acá se usa el valor absoluto.
 */
export interface DebtCashEvent {
  eventType?: string | null
  amount?: number | null
  paymentMethod?: string | null
}

export function cashDebtCollected(events: readonly DebtCashEvent[]): number {
  let total = 0
  for (const e of events) {
    if (e.paymentMethod !== 'cash') continue
    const amount = Math.abs(Number(e.amount ?? 0))
    if (e.eventType === 'partial_payment' || e.eventType === 'paid') total += amount
    else if (e.eventType === 'reopened') total -= amount
  }
  return Math.round(total * 100) / 100
}
