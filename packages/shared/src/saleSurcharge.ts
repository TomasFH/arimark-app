/**
 * Recargo de una venta: el descuento al revés. La cajera lo tilda en el cobro
 * y elige el %. Sin mínimo ni regla del local. Sirve en cualquier medio, en el
 * fiado y a cuenta de proveedor. Nunca va junto con un descuento.
 *
 * Se calcula sobre lo que falta pagar (mercadería − seña) y queda sumado en
 * `sale.total`, así la caja, el Historial y el Resumen lo cuentan solos.
 */

/** % entero entre 0 y 100. Cualquier otra cosa es 0. */
export function normalizeSurchargePercent(percent: unknown): number {
  return typeof percent === 'number' && Number.isFinite(percent)
    ? Math.min(100, Math.max(0, Math.round(percent)))
    : 0
}

/** Pesos enteros de recargo. 0 si no hay % o no queda nada por pagar. */
export function saleSurchargeAmount(input: {
  itemTotal: number
  depositAmount?: number
  percent: number
}): number {
  const percent = normalizeSurchargePercent(input.percent)
  const base = Math.max(0, Math.round(input.itemTotal) - Math.max(0, Math.round(input.depositAmount ?? 0)))
  if (percent <= 0 || base <= 0) return 0
  return Math.round((base * percent) / 100)
}

/** Marca corta para listas: «recargo 10%». */
export function surchargeLabel(percent: number): string {
  return `recargo ${normalizeSurchargePercent(percent)}%`
}
