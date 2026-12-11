/**
 * Los tickets de la venta en la caja: qué productos van con cada total
 * escaneado, en qué orden se muestran y qué se guarda con la venta.
 * La cuenta está en `groupLinesIntoTickets` (shared); esto la aplica al carrito.
 */
import {
  groupLinesIntoTickets,
  type SaleLineSource,
  type SaleTicketRecord,
  type TicketGroup,
  type TicketGrouping,
  type TicketTotalCode,
} from '@carniceria/shared'

/** Un total escaneado en la venta en curso. */
export interface CartTicketTotal extends TicketTotalCode {
  id: string
  /** Orden de escaneo, comparable con el `seq` de las líneas del carrito. */
  seq: number
}

export interface CartTicketLine {
  localId: string
  subtotal: number
  /** Orden en que entró. Sin dato (bolsas del botón): 0. */
  seq?: number
  scaleSource?: SaleLineSource
}

export function cartTicketGrouping(
  cart: readonly CartTicketLine[],
  totals: readonly CartTicketTotal[],
): TicketGrouping {
  return groupLinesIntoTickets(
    cart.map(item => ({
      id: item.localId,
      seq: item.seq ?? 0,
      subtotal: item.subtotal,
      source: item.scaleSource ?? null,
    })),
    totals.map(total => ({
      id: total.id,
      seq: total.seq,
      brand: total.brand,
      amount: total.amount,
      articles: total.articles,
    })),
  )
}

/** Número de ticket de cada línea. Las que no quedaron en ninguno no están. */
export function ticketNoByLine(grouping: TicketGrouping): Map<string, number> {
  const map = new Map<string, number>()
  for (const ticket of grouping.tickets) {
    for (const id of ticket.lineIds) map.set(id, ticket.ticketNo)
  }
  return map
}

/** Lo que se guarda con la venta: un registro por total escaneado. */
export function saleTicketRecords(
  totals: readonly CartTicketTotal[],
  grouping: TicketGrouping,
): SaleTicketRecord[] {
  const byId = new Map(totals.map(total => [total.id, total]))
  const records: SaleTicketRecord[] = []
  for (const ticket of grouping.tickets) {
    const total = byId.get(ticket.totalId)
    if (!total) continue
    records.push({
      ticketNo: ticket.ticketNo,
      brand: total.brand,
      code: total.code,
      amount: total.amount,
      articles: total.articles,
      linesSum: ticket.linesSum,
      status: ticket.status,
      splitByApp: ticket.splitByApp,
    })
  }
  return records
}

export type CartSection<T> =
  | { kind: 'ticket'; ticket: TicketGroup; total: CartTicketTotal; lines: T[] }
  | { kind: 'loose'; lines: T[] }
  | { kind: 'bags'; lines: T[] }

/**
 * Cómo se muestra el carrito. Sin totales escaneados: una sola lista, como
 * siempre. Con totales: cada ticket con sus productos, después lo que todavía
 * no tiene total, y al final las bolsas del botón.
 */
export function cartSections<T extends CartTicketLine>(
  cart: readonly T[],
  totals: readonly CartTicketTotal[],
  grouping: TicketGrouping,
): CartSection<T>[] {
  if (totals.length === 0) return cart.length > 0 ? [{ kind: 'loose', lines: [...cart] }] : []
  const byId = new Map(cart.map(item => [item.localId, item]))
  const totalById = new Map(totals.map(total => [total.id, total]))
  const sections: CartSection<T>[] = []
  for (const ticket of grouping.tickets) {
    const total = totalById.get(ticket.totalId)
    if (!total) continue
    const lines = ticket.lineIds.map(id => byId.get(id)).filter((line): line is T => line != null)
    sections.push({ kind: 'ticket', ticket, total, lines })
  }
  const loose = grouping.looseLineIds.map(id => byId.get(id)).filter((line): line is T => line != null)
  if (loose.length > 0) sections.push({ kind: 'loose', lines: loose })
  const bags = cart.filter(item => item.scaleSource === 'bag_button')
  if (bags.length > 0) sections.push({ kind: 'bags', lines: bags })
  return sections
}

/** Las líneas en el orden en que se ven: así las flechas y Supr siguen lo que se ve. */
export function linesInDisplayOrder<T extends CartTicketLine>(sections: readonly CartSection<T>[]): T[] {
  return sections.flatMap(section => section.lines)
}
