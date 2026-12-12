/**
 * Cuánto mueve una corrección de un turno cerrado en cada número del Resumen.
 *
 * La ficha sellada no se reescribe. La PC que corrige calcula la plata del turno
 * antes y después del cambio, y guarda la diferencia en la corrección. El
 * Resumen suma esas diferencias encima de la ficha, solo las de correcciones
 * hechas después de sellarla (las anteriores ya están adentro).
 */
import type { SummaryShiftCard } from './summaryMoney'

export const SHIFT_MONEY_DELTA_KEYS = [
  'soldTotal',
  'cashTotal',
  'cardWalletTotal',
  'debtTotal',
  'expenseTotal',
  'contributionTotal',
  'walletCashTotal',
  'sobreAparteTotal',
  'providerAccountTotal',
  'providerExpenseTotal',
  /** «Sin saber el medio»: suma en lo vendido, no en efectivo ni en tarjeta. */
  'unknownTotal',
  'debit',
  'wallet',
  'credit',
] as const

export type ShiftMoneyDeltaKey = (typeof SHIFT_MONEY_DELTA_KEYS)[number]
export type ShiftMoneyDelta = Record<ShiftMoneyDeltaKey, number>

/** La plata de un turno tal como la calcula la PC (antes o después de corregir). */
export interface ShiftMoneyFigures {
  soldTotal: number
  cashTotal: number
  cardWalletTotal: number
  debtTotal: number
  expenseTotal: number
  contributionTotal: number
  walletCashTotal: number
  sobreAparteTotal: number
  providerAccountTotal: number
  /** Null si no se pudo calcular: esa parte de la diferencia queda en 0. */
  providerExpenseTotal: number | null
  unknownTotal: number
  paymentSplit: { debit: number; wallet: number; credit: number }
}

export function emptyShiftMoneyDelta(): ShiftMoneyDelta {
  const delta = {} as ShiftMoneyDelta
  for (const key of SHIFT_MONEY_DELTA_KEYS) delta[key] = 0
  return delta
}

function flatten(figures: ShiftMoneyFigures): Record<ShiftMoneyDeltaKey, number | null> {
  return {
    soldTotal: figures.soldTotal,
    cashTotal: figures.cashTotal,
    cardWalletTotal: figures.cardWalletTotal,
    debtTotal: figures.debtTotal,
    expenseTotal: figures.expenseTotal,
    contributionTotal: figures.contributionTotal,
    walletCashTotal: figures.walletCashTotal,
    sobreAparteTotal: figures.sobreAparteTotal,
    providerAccountTotal: figures.providerAccountTotal,
    providerExpenseTotal: figures.providerExpenseTotal,
    unknownTotal: figures.unknownTotal,
    debit: figures.paymentSplit.debit,
    wallet: figures.paymentSplit.wallet,
    credit: figures.paymentSplit.credit,
  }
}

/** Después menos antes. Un número que no se pudo calcular de un lado no mueve nada. */
export function shiftMoneyDeltaBetween(before: ShiftMoneyFigures, after: ShiftMoneyFigures): ShiftMoneyDelta {
  const a = flatten(before)
  const b = flatten(after)
  const delta = emptyShiftMoneyDelta()
  for (const key of SHIFT_MONEY_DELTA_KEYS) {
    const from = a[key]
    const to = b[key]
    delta[key] = from == null || to == null ? 0 : Math.round(to - from)
  }
  return delta
}

export function addShiftMoneyDelta(into: ShiftMoneyDelta, other: ShiftMoneyDelta): ShiftMoneyDelta {
  for (const key of SHIFT_MONEY_DELTA_KEYS) into[key] += other[key]
  return into
}

export function isEmptyShiftMoneyDelta(delta: ShiftMoneyDelta): boolean {
  return SHIFT_MONEY_DELTA_KEYS.every(key => delta[key] === 0)
}

/**
 * Lee la diferencia guardada (SQLite en texto, Firestore como mapa).
 * Null si no hay o no se entiende: esa corrección no entra en la cuenta.
 * Una clave que falta vale 0 (una versión anterior pudo no conocerla).
 */
export function parseShiftMoneyDelta(raw: unknown): ShiftMoneyDelta | null {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const source = value as Record<string, unknown>
  const delta = emptyShiftMoneyDelta()
  for (const key of SHIFT_MONEY_DELTA_KEYS) {
    const n = source[key]
    if (n === undefined) continue
    if (typeof n !== 'number' || !Number.isFinite(n)) return null
    delta[key] = n
  }
  return delta
}

export function shiftMoneyDeltaJson(delta: ShiftMoneyDelta): string {
  return JSON.stringify(delta)
}

function plus(value: number | null | undefined, add: number): number | null | undefined {
  return typeof value === 'number' ? value + add : value
}

/**
 * La ficha con las correcciones sumadas. Un número que la ficha no tiene sigue
 * sin dato (no se inventa a partir de una corrección sola).
 */
export function applyShiftMoneyDelta(card: SummaryShiftCard, delta: ShiftMoneyDelta): SummaryShiftCard {
  return {
    ...card,
    soldTotal: plus(card.soldTotal, delta.soldTotal) ?? null,
    cashTotal: plus(card.cashTotal, delta.cashTotal) ?? null,
    cardWalletTotal: plus(card.cardWalletTotal, delta.cardWalletTotal) ?? null,
    debtTotal: plus(card.debtTotal, delta.debtTotal) ?? null,
    expenseTotal: plus(card.expenseTotal, delta.expenseTotal) ?? null,
    contributionTotal: plus(card.contributionTotal, delta.contributionTotal) ?? null,
    walletCashTotal: plus(card.walletCashTotal, delta.walletCashTotal) ?? null,
    sobreAparteTotal: plus(card.sobreAparteTotal, delta.sobreAparteTotal),
    providerAccountTotal: plus(card.providerAccountTotal, delta.providerAccountTotal),
    providerExpenseTotal: plus(card.providerExpenseTotal, delta.providerExpenseTotal),
    unknownMethodTotal: (card.unknownMethodTotal ?? 0) + delta.unknownTotal,
    paymentSplit: card.paymentSplit
      ? {
        debit: card.paymentSplit.debit + delta.debit,
        wallet: card.paymentSplit.wallet + delta.wallet,
        credit: card.paymentSplit.credit + delta.credit,
      }
      : card.paymentSplit,
  }
}
