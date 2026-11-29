/**
 * Motivo al cancelar una deuda de fiado. Lo valida el proceso principal
 * (zod) y el modal no deja confirmar con menos.
 */
export const DEBT_CANCEL_REASON_MIN = 3
export const DEBT_CANCEL_REASON_MAX = 500

/** El motivo escrito alcanza para cancelar. */
export function isDebtCancelReasonValid(reason: string): boolean {
  const trimmed = reason.trim()
  return trimmed.length >= DEBT_CANCEL_REASON_MIN && trimmed.length <= DEBT_CANCEL_REASON_MAX
}
