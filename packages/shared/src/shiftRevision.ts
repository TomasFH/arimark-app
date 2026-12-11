/**
 * Correcciones de un turno cerrado (tanda B3).
 *
 * La ficha sellada no se reescribe. Cada corrección queda anotada aparte:
 * qué se corrigió, quién, cuándo, por qué, y cómo estaba antes y cómo quedó.
 * Se puede corregir un turno de la semana en curso o de la anterior.
 */
import { mondayWeekRange } from './weekRange'

export const SHIFT_REVISION_KINDS = ['close', 'void_sale', 'add_sale', 'add_expense', 'void_expense', 'visit', 'sale_method'] as const
export type ShiftRevisionKind = (typeof SHIFT_REVISION_KINDS)[number]

export const SHIFT_REVISION_REASON_MIN = 3
export const SHIFT_REVISION_REASON_MAX = 500
/** Motivo al corregir o anular un ingreso del turno abierto: corto, para que la lista quede prolija. */
export const INJECT_FIX_REASON_MAX = 100

/** Cómo se lee cada corrección en el historial. */
export const SHIFT_REVISION_LABELS: Record<ShiftRevisionKind, string> = {
  close: 'Corrigió el cierre',
  void_sale: 'Anuló una venta',
  add_sale: 'Agregó una venta olvidada',
  add_expense: 'Agregó un gasto olvidado',
  void_expense: 'Anuló un gasto',
  visit: 'Corrigió una visita',
  sale_method: 'Cambió la forma de pago de una venta',
}

export function isShiftRevisionKind(value: unknown): value is ShiftRevisionKind {
  return typeof value === 'string' && (SHIFT_REVISION_KINDS as readonly string[]).includes(value)
}

/**
 * Un turno cerrado se corrige si empezó en la semana en curso o en la anterior
 * (lunes a domingo, hora de Argentina). Un turno abierto se corrige desde la caja.
 */
export function isShiftCorrectable(
  shift: { startedAt: string; closedAt: string | null },
  now: Date = new Date(),
): boolean {
  if (!shift.closedAt) return false
  const from = mondayWeekRange(-1, now).startIso
  return shift.startedAt >= from
}

/** El motivo escrito alcanza para guardar. */
export function isShiftRevisionReasonValid(reason: string): boolean {
  const trimmed = reason.trim()
  return trimmed.length >= SHIFT_REVISION_REASON_MIN && trimmed.length <= SHIFT_REVISION_REASON_MAX
}

/** Una corrección tal como se muestra. `before` y `after` son textos cortos ya armados. */
export interface ShiftRevisionView {
  id: string
  shiftId: string
  kind: ShiftRevisionKind
  reason: string
  before: string | null
  after: string | null
  createdByName: string | null
  createdAt: string
}
