import {
  effectiveListSlot,
  formatOrderQty,
  formatOrderQtyHint,
  hoursForDate,
  type StoreHoursSource,
} from '@carniceria/shared'
import { addDaysYmd } from './datetime'
import type { BudgetCartLine, OrderRow } from '../types/hw-api'

/**
 * Interruptor interno: mostrar el estado «Listo / Pendiente» en Pedidos
 * (etiquetas, agrupación por estado y botón «Listo»).
 * Apagado hasta que los carniceros marquen pedidos listos desde el celular.
 * Para prenderlo, cambiar a `true` (no hay pantalla de ajustes para esto).
 */
export const ORDER_READY_STATE_ENABLED = false

const DAY_NAMES = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'] as const
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const

export interface OrderDayGroup {
  /** `late` para los vencidos; si no, la fecha `YYYY-MM-DD`. */
  key: string
  title: string
  /** Fecha corta al lado del título (vacío si el título ya es la fecha). */
  date: string
  late: boolean
  items: OrderRow[]
}

/** «mié 9 dic» a partir de `YYYY-MM-DD` (sin pasar por UTC). */
export function shortDateLabel(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number)
  const date = new Date(y!, m! - 1, d!)
  return `${DAY_NAMES[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Un pedido por retirar con fecha anterior a hoy. */
export function isOrderOverdue(order: OrderRow, todayYmd: string): boolean {
  return (order.status === 'pending' || order.status === 'ready') && order.pickupDate < todayYmd
}

/**
 * Agrupa por día de retiro conservando el orden recibido:
 * Vencidos, Hoy, Mañana y un grupo por cada fecha después.
 */
export function groupOrdersByDay(orders: OrderRow[], todayYmd: string): OrderDayGroup[] {
  const tomorrow = addDaysYmd(todayYmd, 1)
  const groups: OrderDayGroup[] = []
  for (const order of orders) {
    let key: string
    let title: string
    let date: string
    if (isOrderOverdue(order, todayYmd)) {
      key = 'late'
      title = 'Vencidos'
      date = ''
    } else if (order.pickupDate === todayYmd) {
      key = order.pickupDate
      title = 'Hoy'
      date = shortDateLabel(order.pickupDate)
    } else if (order.pickupDate === tomorrow) {
      key = order.pickupDate
      title = 'Mañana'
      date = shortDateLabel(order.pickupDate)
    } else {
      key = order.pickupDate
      title = capitalize(shortDateLabel(order.pickupDate))
      date = ''
    }
    let group = groups.find(g => g.key === key)
    if (!group) {
      group = { key, title, date, late: key === 'late', items: [] }
      groups.push(group)
    }
    group.items.push(order)
  }
  return groups
}

/** Cuántos productos quedan sin mostrar en el renglón («+2 más»). */
export function extraProductCount(order: OrderRow): number {
  const lines = order.budgetItems?.length ?? 0
  if (lines > 0) return lines - 1
  const segments = splitItemsText(order.items)
  return Math.max(0, segments.length - 1)
}

/** Texto viejo «Asado · 2 kg, Chorizo · 1 kg» → un renglón por producto. */
export function splitItemsText(items: string | null | undefined): string[] {
  return (items ?? '').split(', ').map(s => s.trim()).filter(Boolean)
}

/** Flechas arriba/abajo: el pedido vecino. Sin elegido, ↓ va al primero y ↑ al último. */
export function neighborOrderId(ids: readonly string[], currentId: string | null, direction: 1 | -1): string | null {
  if (ids.length === 0) return null
  const index = currentId == null ? -1 : ids.indexOf(currentId)
  if (index < 0) return direction === 1 ? ids[0]! : ids[ids.length - 1]!
  return ids[Math.max(0, Math.min(ids.length - 1, index + direction))]!
}

export type PickupTurn = 'Turno mañana' | 'Turno tarde'

/** «Turno mañana» o «Turno tarde» según lo pedido o, si hay hora, según el horario del local. */
export function pickupTurnLabel(order: OrderRow, hours?: StoreHoursSource | null): PickupTurn | null {
  const dayHours = hours ? hoursForDate(hours, order.pickupDate) : null
  const slot = effectiveListSlot(order, dayHours)
  if (slot === 'morning') return 'Turno mañana'
  if (slot === 'afternoon') return 'Turno tarde'
  return null
}

/** Qué se muestra en la primera columna del renglón: hora o turno, y una línea chica. */
export function pickupWhen(order: OrderRow, hours?: StoreHoursSource | null): { main: string; sub: string } {
  const turn = pickupTurnLabel(order, hours)
  if (order.pickupTime) return { main: order.pickupTime, sub: turn ? turn.toLowerCase() : '' }
  return { main: turn ?? 'Sin horario', sub: 'sin hora' }
}

/** «Asado 2 kg», con el nombre completo (nunca cortado). */
export function budgetLineText(line: BudgetCartLine): string {
  const hint = formatOrderQtyHint(line)
  const qty = hint ? `${formatOrderQty(line)} ${hint}` : formatOrderQty(line)
  return `${line.name} ${qty}`
}

/** El primer producto del pedido, completo. */
export function firstProductText(order: OrderRow): string {
  const first = order.budgetItems?.[0]
  if (first) return budgetLineText(first)
  return splitItemsText(order.items)[0] ?? ''
}

/** Todos los productos del pedido en un solo texto (para el tooltip). */
export function allProductsText(order: OrderRow): string {
  if (order.budgetItems && order.budgetItems.length > 0) return order.budgetItems.map(budgetLineText).join(' · ')
  return order.items
}
