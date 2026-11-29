export const INJECT_REASONS = ['aporte', 'wallet_cash', 'sobre_aparte'] as const

export type InjectReason = (typeof INJECT_REASONS)[number]

export const INJECT_REASON_LABELS: Record<InjectReason, string> = {
  aporte: 'Aporte',
  wallet_cash: 'Efectivo por digital',
  sobre_aparte: 'Sobre aparte',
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
    return INJECT_REASON_LABELS.sobre_aparte
  }
  if (reason === 'wallet_cash' || concept === INJECT_REASON_LABELS.wallet_cash) {
    return INJECT_REASON_LABELS.wallet_cash
  }
  return INJECT_REASON_LABELS.aporte
}

/**
 * Número de la ficha, si ya se escribió. Si no, la suma de los sobres
 * de este turno. Sin ninguna de las dos cosas, null: no es un cero.
 */
export function sobreAparteShown(
  sealed: number | null | undefined,
  rows: Array<{ kind?: string | null; injectReason?: unknown; amount: number }>,
): number | null {
  if (typeof sealed === 'number' && Number.isFinite(sealed)) return sealed
  let sum = 0
  let found = false
  for (const row of rows) {
    if (row.kind === 'inject' && isSobreAparte(row.injectReason)) {
      found = true
      sum += Number(row.amount) || 0
    }
  }
  return found ? sum : null
}
