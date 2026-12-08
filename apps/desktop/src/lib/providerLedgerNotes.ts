/** Nota del movimiento de deuda de una venta a cuenta de proveedor. */
export const PROVIDER_ACCOUNT_SALE_NOTE = 'Venta a cuenta de proveedor'
/** Nota del movimiento que devuelve la deuda al anular esa venta. */
export const PROVIDER_ACCOUNT_VOID_NOTE = 'Venta a cuenta anulada en la caja: vuelve la deuda'

/** Cómo se lee en el historial del proveedor, o null si no es una venta a cuenta. */
export function providerAccountSaleLabel(notes: string | null | undefined): string | null {
  if (notes === PROVIDER_ACCOUNT_SALE_NOTE) return 'Venta a cuenta'
  if (notes === PROVIDER_ACCOUNT_VOID_NOTE) return 'Venta a cuenta anulada'
  return null
}

/** Prefijo de los movimientos de emergencia que deja un admin. */
export const ADMIN_ADJUST_NOTE_PREFIX = 'Ajuste de admin'

export function isAdminAdjustNote(notes: string | null | undefined): boolean {
  return typeof notes === 'string' && notes.startsWith(ADMIN_ADJUST_NOTE_PREFIX)
}

/**
 * Cómo se lee en pantalla. La nota guardada conserva el prefijo de siempre:
 * la PC y el celu lo usan para reconocer el ajuste.
 */
export function adminAdjustNoteText(notes: string): string {
  if (!isAdminAdjustNote(notes)) return notes
  return `Ajuste de un jefe${notes.slice(ADMIN_ADJUST_NOTE_PREFIX.length)}`
}

function authorSuffix(adminName?: string): string {
  const name = adminName?.trim()
  return name ? ` (${name})` : ''
}

/** Texto que queda en el historial (PC y celu) cuando un admin fija el saldo. */
export function formatAdminAdjustNote(targetBalance: number, adminName?: string): string {
  const rounded = Math.round(targetBalance)
  const abs = Math.abs(rounded).toLocaleString('es-AR')
  const who = authorSuffix(adminName)
  if (rounded > 0) return `${ADMIN_ADJUST_NOTE_PREFIX}${who}: dejó la deuda en $ ${abs}`
  if (rounded < 0) return `${ADMIN_ADJUST_NOTE_PREFIX}${who}: dejó saldo a favor $ ${abs}`
  return `${ADMIN_ADJUST_NOTE_PREFIX}${who}: dejó el saldo en $ 0`
}

/** Inserta el nombre del admin si la nota es un ajuste y todavía no lo tiene. */
export function stampAdminAdjustAuthor(notes: string | null | undefined, adminName: string): string | null {
  if (!notes) return notes ?? null
  if (!isAdminAdjustNote(notes)) return notes
  const name = adminName.trim()
  if (!name) return notes
  if (notes.startsWith(`${ADMIN_ADJUST_NOTE_PREFIX} (`)) return notes
  return notes.replace(ADMIN_ADJUST_NOTE_PREFIX, `${ADMIN_ADJUST_NOTE_PREFIX} (${name})`)
}
