/**
 * Borrador del contador de billetes: queda guardado mientras dure el turno,
 * para que una interrupción (o cerrar la ventana) no obligue a contar de nuevo.
 * Se guarda por turno; al abrir otro turno, el borrador del anterior se descarta.
 */
import type { BillRowState } from './billCountUi'

const KEY_PREFIX = 'bill-counter-draft:'

export interface BillCountDraft {
  /** Un renglón por billete, con lo escrito en cantidad y en monto. */
  rows: Array<Pick<BillRowState, 'denomination' | 'quantity' | 'total'>>
  /** Instante del último cambio (ISO). */
  savedAt: string
}

function keyOf(shiftId: string): string {
  return `${KEY_PREFIX}${shiftId}`
}

function isDraft(value: unknown): value is BillCountDraft {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Partial<BillCountDraft>
  return typeof v.savedAt === 'string'
    && Array.isArray(v.rows)
    && v.rows.every(r =>
      typeof r?.denomination === 'number'
      && typeof r.quantity === 'string'
      && typeof r.total === 'string')
}

/** Lee el borrador del turno y borra los de otros turnos. */
export function loadBillCountDraft(shiftId: string): BillCountDraft | null {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const key = localStorage.key(i)
    if (key?.startsWith(KEY_PREFIX) && key !== keyOf(shiftId)) localStorage.removeItem(key)
  }
  const raw = localStorage.getItem(keyOf(shiftId))
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return isDraft(parsed) ? parsed : null
  } catch {
    // Un borrador ilegible no vale nada: se descarta y se cuenta de nuevo.
    localStorage.removeItem(keyOf(shiftId))
    return null
  }
}

export function saveBillCountDraft(shiftId: string, draft: BillCountDraft): void {
  localStorage.setItem(keyOf(shiftId), JSON.stringify(draft))
}

export function clearBillCountDraft(shiftId: string): void {
  localStorage.removeItem(keyOf(shiftId))
}
