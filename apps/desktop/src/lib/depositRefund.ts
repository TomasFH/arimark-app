import type { OrderRow } from '../types/hw-api'

/**
 * ¿Devolver la seña la anula? Solo si entró entera en efectivo en este mismo turno:
 * los billetes vuelven y es como si no hubiera entrado. Si entró en otro turno, o por
 * tarjeta o billetera, esa plata sí ingresó: la devolución se anota como un gasto.
 */
export function depositRefundVoids(
  order: Pick<OrderRow, 'depositAmount' | 'depositPayments' | 'depositMethod' | 'depositShiftId'>,
  shiftId: string | null | undefined,
): boolean {
  if (!shiftId || order.depositShiftId !== shiftId || order.depositAmount <= 0) return false
  if (order.depositPayments && order.depositPayments.length > 0) {
    return order.depositPayments.every(payment => payment.method === 'cash')
  }
  return order.depositMethod === 'cash'
}
