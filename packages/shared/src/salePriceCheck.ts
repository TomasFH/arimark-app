/**
 * ¿El producto se cobró al precio de la lista?
 *
 * Se compara lo cobrado (subtotal) con cantidad × precio de lista de ese
 * momento. Menos de $1 de diferencia es redondeo del ticket, no un cambio.
 *
 * - null: se cobró a precio de lista.
 * - 'changed': se cobró distinto a la lista (precio escrito, pedido con
 *   precio viejo, ticket de balanza que no cierra).
 * - 'no_list': el producto no tenía precio de lista (precio libre).
 */
export type SalePriceFlag = 'changed' | 'no_list'

/** De dónde salió el precio cobrado. Lo informa la caja. */
export type SalePriceOrigin = 'typed' | 'order' | 'ticket'

export const SALE_PRICE_ORIGINS: readonly SalePriceOrigin[] = ['typed', 'order', 'ticket']

export function salePriceFlag(
  listPrice: number | null | undefined,
  quantity: number,
  subtotal: number,
): SalePriceFlag | null {
  if (listPrice == null || !Number.isFinite(listPrice) || listPrice <= 0) return 'no_list'
  const expected = quantity * listPrice
  return Math.abs(subtotal - expected) < 1 ? null : 'changed'
}

/** Precio por kilo o por unidad que se cobró de verdad (subtotal ÷ cantidad). */
export function chargedUnitPrice(quantity: number, subtotal: number, fallback: number): number {
  return quantity > 0 ? Math.round(subtotal / quantity) : fallback
}

/** Ventas con al menos un producto fuera de la lista. */
export function countPriceChangedSales<T extends { items: readonly { priceFlag?: SalePriceFlag | null }[] }>(
  sales: readonly T[],
): number {
  return sales.filter(s => s.items.some(i => i.priceFlag != null)).length
}
