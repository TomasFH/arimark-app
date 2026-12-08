/**
 * Subir o bajar precios de venta en tanda («Editar precios»).
 *
 * Todo en pesos enteros. El porcentaje se calcula con enteros (precio × (100 ± %))
 * y se redondea una sola vez, al final, al paso elegido: nunca quedan decimales sueltos.
 */

/** Precio más alto que acepta la balanza KRETZ (6 dígitos con un decimal implícito). */
export const KRETZ_MAX_PRICE = 99_999

export type PriceAdjustDirection = 'up' | 'down'
export type PriceAdjustMode = 'amount' | 'percent'
/** 1 = sin redondear (pesos enteros). */
export type PriceRoundStep = 1 | 100 | 500
export type PriceRoundDirection = 'up' | 'down' | 'nearest'

export interface PriceAdjustment {
  direction: PriceAdjustDirection
  mode: PriceAdjustMode
  /** Pesos o porcentaje, entero mayor que cero. */
  value: number
  roundTo: PriceRoundStep
  roundDir: PriceRoundDirection
}

/**
 * Por qué un producto queda afuera del ajuste.
 * - no_price: no tiene precio en el local.
 * - open_price: está en 0 (la balanza deja escribir el importe); no se toca.
 * - non_positive: el ajuste lo deja en 0 o menos (0 lo convertiría en precio abierto).
 * - over_max: pasa de lo que acepta la balanza.
 */
export type PriceAdjustSkipReason = 'no_price' | 'open_price' | 'non_positive' | 'over_max'

export type PriceAdjustResult =
  | { ok: true; price: number }
  | { ok: false; reason: PriceAdjustSkipReason }

export const PRICE_ADJUST_SKIP_LABELS: Record<PriceAdjustSkipReason, string> = {
  no_price: 'no tiene precio',
  open_price: 'tiene precio abierto ($0)',
  non_positive: 'quedaba en $0 o menos',
  over_max: 'pasaba de $99.999, lo máximo que acepta la balanza',
}

export function isValidPriceAdjustment(adj: PriceAdjustment): boolean {
  return Number.isSafeInteger(adj.value) && adj.value > 0
}

/** División entera de un numerador positivo, redondeada según la dirección. */
function divideRounded(numerator: number, denominator: number, dir: PriceRoundDirection): number {
  if (dir === 'down') return Math.floor(numerator / denominator)
  if (dir === 'up') return Math.floor((numerator + denominator - 1) / denominator)
  // Al más cercano; la mitad exacta sube.
  return Math.floor((numerator * 2 + denominator) / (denominator * 2))
}

/**
 * Precio nuevo de un producto. `price` es el precio guardado (no el borrador),
 * así aplicar dos veces el mismo ajuste no lo suma dos veces.
 */
export function adjustPrice(price: number | null, adj: PriceAdjustment): PriceAdjustResult {
  if (price === null) return { ok: false, reason: 'no_price' }
  if (price === 0) return { ok: false, reason: 'open_price' }
  if (!isValidPriceAdjustment(adj) || !Number.isSafeInteger(price) || price < 0) {
    throw new Error('Ajuste de precio inválido.')
  }

  const sign = adj.direction === 'up' ? 1 : -1
  // Numerador en centésimos de peso: así monto y porcentaje se redondean igual.
  const numerator = adj.mode === 'amount'
    ? (price + sign * adj.value) * 100
    : price * (100 + sign * adj.value)
  if (numerator <= 0) return { ok: false, reason: 'non_positive' }

  const steps = divideRounded(numerator, 100 * adj.roundTo, adj.roundDir)
  const next = steps * adj.roundTo
  if (next <= 0) return { ok: false, reason: 'non_positive' }
  if (next > KRETZ_MAX_PRICE) return { ok: false, reason: 'over_max' }
  return { ok: true, price: next }
}

export interface PriceAdjustRow {
  id: string
  name: string
  /** Precio guardado en el local (null = sin precio). */
  price: number | null
}

export interface PriceAdjustPlan {
  /** Productos con precio nuevo distinto del guardado. */
  changes: Array<{ id: string; name: string; from: number; to: number }>
  /** Productos donde el ajuste no cambia el precio (por ejemplo, el redondeo lo devuelve igual). */
  unchanged: Array<{ id: string; name: string }>
  skipped: Array<{ id: string; name: string; reason: PriceAdjustSkipReason }>
}

/** Aplica el ajuste a los productos tildados y separa lo que cambia de lo que queda afuera. */
export function planPriceAdjustment(rows: readonly PriceAdjustRow[], adj: PriceAdjustment): PriceAdjustPlan {
  const plan: PriceAdjustPlan = { changes: [], unchanged: [], skipped: [] }
  for (const row of rows) {
    const result = adjustPrice(row.price, adj)
    if (!result.ok) {
      plan.skipped.push({ id: row.id, name: row.name, reason: result.reason })
    } else if (row.price === null || result.price === row.price) {
      plan.unchanged.push({ id: row.id, name: row.name })
    } else {
      plan.changes.push({ id: row.id, name: row.name, from: row.price, to: result.price })
    }
  }
  return plan
}

/**
 * Kilos de una oferta por varios kilos según su nombre («Picada x3kg» → 3).
 * El precio de esas ofertas es por kilo: al redondear el kilo, el total del pack
 * puede dejar de ser redondo. Devuelve null si no es un pack de más de un kilo.
 */
export function multiKgPackSize(name: string): number | null {
  const match = /\bx\s*(\d+(?:[.,]\d+)?)\s*kg\b/i.exec(name)
  if (!match?.[1]) return null
  const kg = Number(match[1].replace(',', '.'))
  return Number.isFinite(kg) && kg > 1 ? kg : null
}
