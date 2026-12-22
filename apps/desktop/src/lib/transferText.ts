import { formatKg3, type StoreTransferUnit } from '@carniceria/shared'

/** «4,5 kg», «2 cajones», «1 unidad». */
export function transferQuantityText(quantity: number, unit: StoreTransferUnit): string {
  if (unit === 'kg') return formatKg3(quantity)
  if (unit === 'u') return quantity === 1 ? '1 unidad' : `${quantity} unidades`
  return quantity === 1 ? '1 cajón' : `${quantity} cajones`
}
