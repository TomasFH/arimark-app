export const INJECT_REASONS = ['aporte', 'wallet_cash', 'sobre_aparte'] as const

export type InjectReason = (typeof INJECT_REASONS)[number]

/**
 * Concepto que se guarda con cada ingreso. No cambiar: los movimientos viejos
 * sin motivo se reconocen por este texto (por ejemplo, el efectivo por digital
 * viejo que entraba a la caja). Para mostrar, usar INJECT_REASON_DISPLAY.
 */
export const INJECT_REASON_LABELS: Record<InjectReason, string> = {
  aporte: 'Aporte',
  wallet_cash: 'Efectivo por digital',
  sobre_aparte: 'Sobre aparte',
}

/**
 * Cómo se lee cada motivo en pantalla. Desde el 1/12, «Efectivo por digital» es
 * lo que va en el sobre (no entra en la caja). El viejo, que entraba a la caja,
 * lleva «(a la caja)» para no confundirlos.
 */
export const INJECT_REASON_DISPLAY: Record<InjectReason, string> = {
  aporte: 'Aporte',
  wallet_cash: 'Efectivo por digital (a la caja)',
  sobre_aparte: 'Efectivo por digital',
}

export function coerceInjectReason(value: unknown): InjectReason {
  if (value === 'wallet_cash' || value === 'sobre_aparte') return value
  return 'aporte'
}

export function isSobreAparte(reason: unknown): boolean {
  return reason === 'sobre_aparte'
}

export function injectConceptForReason(reason: InjectReason): string {
  return INJECT_REASON_LABELS[reason]
}

/** Etiqueta de historial: columna nueva, o concept legado. */
export function injectHistoryLabel(
  reason: unknown,
  concept?: string | null,
): string {
  if (isSobreAparte(reason) || concept === INJECT_REASON_LABELS.sobre_aparte) {
    return INJECT_REASON_DISPLAY.sobre_aparte
  }
  if (reason === 'wallet_cash' || concept === INJECT_REASON_LABELS.wallet_cash) {
    return INJECT_REASON_DISPLAY.wallet_cash
  }
  return INJECT_REASON_DISPLAY.aporte
}

/**
 * Número de la ficha, si ya se escribió. Si no, la suma de los sobres
 * de este turno. Sin ninguna de las dos cosas, null: no es un cero.
 */
export function sobreAparteShown(
  sealed: number | null | undefined,
  rows: Array<{ kind?: string | null; injectReason?: unknown; amount: number; voidedAt?: string | null }>,
): number | null {
  const sobres = rows.filter(row => row.kind === 'inject' && isSobreAparte(row.injectReason))
  // Si se anuló o corrigió un sobre después de sellar, manda lo que quedó vigente.
  const corrected = sobres.some(row => row.voidedAt)
  if (!corrected && typeof sealed === 'number' && Number.isFinite(sealed)) return sealed
  if (sobres.length === 0) return null
  return sobres.filter(row => !row.voidedAt).reduce((sum, row) => sum + (Number(row.amount) || 0), 0)
}
