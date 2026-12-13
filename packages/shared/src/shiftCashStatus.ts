/**
 * ¿La caja dio bien o mal? «Dio bien» no es exacto: la diferencia queda dentro
 * del margen que ponen los jefes (el mismo para faltante y sobrante y para todos
 * los locales). Sobrar también es un error, por eso no hay «bien» de más.
 *
 * Usa la diferencia de `shiftCloseBox` (esperado − quedó − se retiró; positivo
 * = faltó). Sin los dos montos del cierre, o sin el esperado, no hay estado.
 */
import { displayedCashLeft, shiftCloseBox, type ShiftCloseBoxInput } from './shiftCloseBox'

/** Margen de fábrica, en pesos. */
export const DEFAULT_CASH_MARGIN = 1000

export type ShiftCashStatus =
  | { kind: 'ok'; difference: number }
  | { kind: 'short'; difference: number }
  | { kind: 'over'; difference: number }

/** Un margen guardado que no sirve (vacío, negativo) cae al de fábrica. */
export function normalizeCashMargin(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return DEFAULT_CASH_MARGIN
  return Math.round(value)
}

export function shiftCashStatus(input: ShiftCloseBoxInput, margin: number): ShiftCashStatus | null {
  const box = shiftCloseBox(input)
  if (box.kind === 'matched') return { kind: 'ok', difference: 0 }
  if (box.kind !== 'difference') return null
  const { difference } = box
  if (Math.abs(difference) <= normalizeCashMargin(margin)) return { kind: 'ok', difference }
  return difference > 0 ? { kind: 'short', difference } : { kind: 'over', difference }
}

/**
 * Texto corto con el número al lado: «Dio bien», «Dio bien · faltaron $320»,
 * «Faltó $12.481», «Sobró $5.439».
 */
export function shiftCashStatusText(status: ShiftCashStatus, formatMoney: (amount: number) => string): string {
  const amount = formatMoney(Math.abs(status.difference))
  switch (status.kind) {
    case 'ok':
      if (status.difference === 0) return 'Dio bien'
      return status.difference > 0 ? `Dio bien · faltaron ${amount}` : `Dio bien · sobraron ${amount}`
    case 'short':
      return `Faltó ${amount}`
    case 'over':
      return `Sobró ${amount}`
  }
}

/**
 * «Quedó» y «se retiró» para la cuenta, como los guarda el turno.
 * Con el total contado (`closingCash`) alcanza: lo que se retiró es el total
 * menos lo que quedó (un cierre sin entrega guarda la entrega vacía). Sin el
 * total, valen los dos montos escritos.
 */
export function closeAmountsForStatus(shift: {
  cashLeft?: number | null
  closingCash?: number | null
  deliveredAmount?: number | null
}): { cashLeft: number | null; withdrawn: number | null } {
  const left = displayedCashLeft(shift)
  if (typeof shift.closingCash === 'number' && Number.isFinite(shift.closingCash) && left != null) {
    return { cashLeft: left, withdrawn: shift.closingCash - left }
  }
  return { cashLeft: left, withdrawn: shift.deliveredAmount ?? null }
}

/**
 * Efectivo esperado desde la ficha sellada (con las correcciones ya sumadas).
 * Es la cuenta de la pantalla de cierre: `cashTotal` trae ventas, señas y
 * cobros de fiado en efectivo; las entregas parciales están dentro de lo
 * entregado. Null si falta algún número.
 */
export function fichaExpectedCash(ficha: {
  openingCash: number | null | undefined
  cashTotal: number | null | undefined
  contributionTotal: number | null | undefined
  walletCashTotal: number | null | undefined
  expenseTotal: number | null | undefined
}): number | null {
  const parts = [ficha.openingCash, ficha.cashTotal, ficha.contributionTotal, ficha.walletCashTotal, ficha.expenseTotal]
  if (parts.some(part => typeof part !== 'number' || !Number.isFinite(part))) return null
  return ficha.openingCash! + ficha.cashTotal! + ficha.contributionTotal! + ficha.walletCashTotal! - ficha.expenseTotal!
}
