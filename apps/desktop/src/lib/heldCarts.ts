/**
 * Carritos en espera: la cajera aparta una venta a medio armar, atiende a otra
 * persona y la retoma. Quedan guardados en esta PC, por local, hasta que se
 * retoman o se descartan (sobreviven a cerrar la app y al cambio de turno).
 */
import type { CartTicketTotal } from './cartTickets'
import type { SaleItemDraft } from '../types/hw-api'

export const MAX_HELD_CARTS = 2

const KEY_PREFIX = 'held-carts:'

export type HeldCartLine = SaleItemDraft & {
  localId: string
  /** Orden en que entró: separa lo escaneado antes y después de cada total. */
  seq?: number
}

export interface HeldCart {
  id: string
  /** Instante en que se puso en espera (ISO). */
  heldAt: string
  items: HeldCartLine[]
  ticketTotals: CartTicketTotal[]
}

function isHeldCart(value: unknown): value is HeldCart {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Partial<HeldCart>
  return typeof v.id === 'string'
    && typeof v.heldAt === 'string'
    && Array.isArray(v.ticketTotals)
    && Array.isArray(v.items)
    && v.items.length > 0
    && v.items.every(i => typeof i?.localId === 'string' && typeof i.subtotal === 'number')
}

export function loadHeldCarts(storeId: string): HeldCart[] {
  const raw = localStorage.getItem(`${KEY_PREFIX}${storeId}`)
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isHeldCart).slice(0, MAX_HELD_CARTS) : []
  } catch {
    // Un guardado ilegible no se puede recuperar: la caja arranca sin esperas.
    console.warn('No se pudieron leer los carritos en espera')
    return []
  }
}

export function saveHeldCarts(storeId: string, carts: HeldCart[]): void {
  const key = `${KEY_PREFIX}${storeId}`
  if (carts.length === 0) localStorage.removeItem(key)
  else localStorage.setItem(key, JSON.stringify(carts))
}

export function heldCartTotal(cart: HeldCart): number {
  return cart.items.reduce((sum, item) => sum + item.subtotal, 0)
}

/** «recién», «hace 5 min», «hace 2 h», «hace 3 días». */
export function heldSince(heldAt: string, now: number = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(heldAt)) / 60_000)
  if (!(minutes >= 1)) return 'recién'
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'hace 1 día' : `hace ${days} días`
}
