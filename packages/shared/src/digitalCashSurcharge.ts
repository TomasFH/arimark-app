/**
 * Recargo del «Efectivo por digital»: el cliente deja efectivo y se le acredita
 * menos. El efectivo entero va al sobre; la diferencia queda para el local.
 *
 * El importe del ingreso sigue siendo el efectivo que deja el cliente. El
 * recargo se guarda aparte, en pesos enteros, y lo acreditado sale de restar:
 * así efectivo = acreditado + recargo, siempre.
 */
import { normalizeSurchargePercent } from './saleSurcharge'

export interface DigitalCashSurcharge {
  /** % entero 0–100 que se usó. */
  percent: number
  /** Pesos enteros que se queda el local. */
  surcharge: number
  /** Pesos que se le acreditan al cliente. */
  credited: number
}

export function digitalCashSurcharge(cash: number, percent: unknown): DigitalCashSurcharge {
  const amount = typeof cash === 'number' && Number.isFinite(cash) ? Math.max(0, cash) : 0
  const p = normalizeSurchargePercent(percent)
  const surcharge = p > 0 && amount > 0 ? Math.round((amount * p) / 100) : 0
  return { percent: p, surcharge, credited: amount - surcharge }
}

/**
 * Texto para listas: «acreditado $95.000 · recargo 5%». Null si no hubo recargo
 * (ingresos viejos o con 0%): ahí no se agrega nada.
 */
export function digitalCashCreditedText(
  cash: number,
  surchargeAmount: number | null | undefined,
  surchargePercent: number | null | undefined,
  formatMoney: (value: number) => string,
): string | null {
  const surcharge = typeof surchargeAmount === 'number' && Number.isFinite(surchargeAmount) ? surchargeAmount : 0
  if (surcharge <= 0) return null
  const percent = normalizeSurchargePercent(surchargePercent)
  const percentText = percent > 0 ? ` (${percent}%)` : ''
  return `acreditado ${formatMoney(cash - surcharge)} · recargo ${formatMoney(surcharge)}${percentText}`
}
