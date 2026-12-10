/**
 * Marca de precio de una línea del carrito: la misma cuenta que hace el
 * proceso principal al guardar la venta, para que la cajera vea en el
 * carrito lo que después ve el admin.
 */
import { chargedUnitPrice, salePriceFlag, type SalePriceFlag, type SalePriceOrigin } from '@carniceria/shared'
import type { ProductRow, SaleItemDraft } from '../types/hw-api'

/**
 * PLU de «Otros», la salida de emergencia de la caja: la cajera escribe solo el
 * importe, sin kilos ni cantidad. La línea se guarda como 1 × ese importe.
 */
export const OTHER_PLU = 999

/** Cantidad que se guarda en la venta: por unidad, entera. */
export function cartItemQuantity(item: Pick<SaleItemDraft, 'unit' | 'weightKg'>): number {
  return item.unit === 'unit' ? Math.round(item.weightKg) : item.weightKg
}

export interface CartPriceCheck {
  flag: SalePriceFlag
  /** Precio de lista. Null = el producto no tiene. */
  listPrice: number | null
  /** Lo cobrado por kilo o por unidad. */
  charged: number
}

/** Null = a precio de lista (o todavía sin producto asignado). */
export function cartItemPriceCheck(
  item: Pick<SaleItemDraft, 'productId' | 'unit' | 'weightKg' | 'subtotal' | 'unitPrice'>,
  products: readonly Pick<ProductRow, 'id' | 'price'>[],
): CartPriceCheck | null {
  if (!item.productId) return null
  const listPrice = products.find(p => p.id === item.productId)?.price ?? null
  const quantity = cartItemQuantity(item)
  const flag = salePriceFlag(listPrice, quantity, item.subtotal)
  if (!flag) return null
  return {
    flag,
    listPrice: listPrice != null && listPrice > 0 ? listPrice : null,
    charged: chargedUnitPrice(quantity, item.subtotal, item.unitPrice),
  }
}

/** De dónde salió el precio de la línea. */
export function cartItemPriceOrigin(item: { localId: string; manualEntry: boolean; typedPrice?: boolean }): SalePriceOrigin {
  if (item.localId.startsWith('order-')) return 'order'
  if (item.manualEntry || item.typedPrice) return 'typed'
  return 'ticket'
}
