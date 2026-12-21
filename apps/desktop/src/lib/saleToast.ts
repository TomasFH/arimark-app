import type { SalePaymentPayload } from '../types/hw-api'
import { formatARS } from './datetime'

/**
 * Texto corto del cartel de venta: «Venta confirmada ($12.500)». Si se pagó parte en
 * efectivo y parte por digital, separa los dos importes.
 */
export function saleConfirmedMessage(payments: SalePaymentPayload[]): string {
  const base = 'Venta confirmada'
  const sum = (list: SalePaymentPayload[]) => list.reduce((total, p) => total + p.amount, 0)
  const total = sum(payments)
  if (total <= 0) return base

  const cash = sum(payments.filter(p => p.paymentMethod === 'cash'))
  const digital = sum(payments.filter(p => p.paymentMethod === 'debit' || p.paymentMethod === 'credit' || p.paymentMethod === 'wallet'))
  if (cash > 0 && digital > 0 && cash + digital === total) {
    // Con los dos importes va «Venta» a secas, para que entre en un renglón.
    return `Venta (${formatARS(cash)} ef. + ${formatARS(digital)} dig.)`
  }
  return `${base} (${formatARS(total)})`
}
