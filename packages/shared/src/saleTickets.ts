/**
 * Los tickets de una venta ya guardada, vistos como los vería el talón.
 * Lo usan el buscador por monto (parte 1) y el control de talones (parte 3)
 * de `docs/CONTROL_DE_TALONES.md`.
 *
 * Siempre se compara con la suma de los productos (sin las bolsas del botón),
 * nunca con lo cobrado: lo cobrado ya tiene el descuento por efectivo y el
 * talón no.
 */
import type { SaleLineSource, SaleTicketRecord, ScaleBrand } from './ticketTotal'

export interface TicketSaleLine {
  subtotal: number
  /** Sin dato: venta de antes de guardar el origen. */
  scaleSource?: SaleLineSource | null
  ticketNo?: number | null
}

export interface TicketSale {
  id: string
  createdAt: string
  status: string
  /** Lo cobrado (con el descuento, si hubo). */
  total: number
  manualEntry: boolean
  items: readonly TicketSaleLine[]
  /** Totales escaneados al cobrar. Vacío en una venta vieja o sin escanear. */
  tickets?: readonly SaleTicketRecord[] | null
}

/** Un ticket de una venta, como lo compararía el talón. */
export interface SaleTicketView {
  saleId: string
  /** Único dentro del turno: `venta#1`, `venta#2`, `venta#sin-total`. */
  key: string
  /** Número del ticket en la venta. Null = lo que no tiene total escaneado. */
  ticketNo: number | null
  /** Lo que diría el talón: el total escaneado, o la suma de los productos. */
  amount: number
  /** Tiene el código del total guardado: el talón coincide exacto con ese código. */
  code: string | null
  /** De qué balanza son. Null = se compara con cualquiera (venta vieja o solo lo escrito). */
  brand: ScaleBrand | null
  /** Artículos: los del código Systel, o los productos de ese ticket. */
  articles: number | null
  lineCount: number
  linesSum: number
  /** Importe de cada producto de ese ticket: para ver si un talón es una parte. */
  lineAmounts: number[]
  /** Hora de la venta. */
  createdAt: string
  /** Cargada a mano: donde se ve un error de dedo. */
  manual: boolean
}

/** Las bolsas del botón no tienen talón: no cuentan para nada de esto. */
function countsForTalon(line: TicketSaleLine): boolean {
  return line.scaleSource !== 'bag_button'
}

function brandOfLines(lines: readonly TicketSaleLine[]): ScaleBrand | null {
  const brands = new Set<ScaleBrand>()
  for (const line of lines) {
    if (line.scaleSource == null) return null
    if (line.scaleSource === 'kretz' || line.scaleSource === 'systel') brands.add(line.scaleSource)
  }
  return brands.size === 1 ? [...brands][0]! : null
}

function sumLines(lines: readonly TicketSaleLine[]): number {
  return lines.reduce((sum, line) => sum + Math.round(line.subtotal), 0)
}

/**
 * Los tickets que se esperan de una venta. Con totales escaneados, uno por
 * cada uno; lo que quedó sin total, aparte. Sin totales, la venta entera.
 * Una venta que es solo bolsas del botón no espera ningún talón.
 */
export function saleTicketViews(sale: TicketSale): SaleTicketView[] {
  const lines = sale.items.filter(countsForTalon)
  const tickets = sale.tickets ?? []
  const views: SaleTicketView[] = []
  const scannedNos = new Set(tickets.map(t => t.ticketNo))
  for (const ticket of tickets) {
    const own = lines.filter(line => line.ticketNo === ticket.ticketNo)
    views.push({
      saleId: sale.id,
      key: `${sale.id}#${ticket.ticketNo}`,
      ticketNo: ticket.ticketNo,
      amount: ticket.amount,
      code: ticket.code,
      brand: ticket.brand,
      articles: ticket.articles ?? own.length,
      lineCount: own.length,
      linesSum: sumLines(own),
      lineAmounts: own.map(line => Math.round(line.subtotal)),
      createdAt: sale.createdAt,
      manual: sale.manualEntry,
    })
  }
  const loose = lines.filter(line => line.ticketNo == null || !scannedNos.has(line.ticketNo))
  const looseSum = sumLines(loose)
  if (loose.length > 0 && looseSum > 0) {
    views.push({
      saleId: sale.id,
      key: `${sale.id}#sin-total`,
      ticketNo: null,
      amount: looseSum,
      code: null,
      brand: brandOfLines(loose),
      articles: loose.length,
      lineCount: loose.length,
      linesSum: looseSum,
      lineAmounts: loose.map(line => Math.round(line.subtotal)),
      createdAt: sale.createdAt,
      manual: sale.manualEntry,
    })
  }
  return views
}

/** Monto de los productos (sin las bolsas del botón): lo que diría un solo ticket. */
export function saleTicketAmount(sale: TicketSale): number {
  return sumLines(sale.items.filter(countsForTalon))
}

// ---------------------------------------------------------------------------
// Parte 1 — Buscador por monto
// ---------------------------------------------------------------------------

/** Hasta cuánto de diferencia muestra el buscador después de las exactas. */
export const AMOUNT_SEARCH_TOLERANCE = 10

export interface SaleAmountHit<S extends TicketSale> {
  sale: S
  /** Pesos de diferencia con lo buscado (0 = exacta). */
  diff: number
  /** El ticket que coincidió, si la venta vino en varios. */
  ticket: SaleTicketView | null
  /** Coincidió con lo cobrado, no con el ticket (por ejemplo, con el descuento). */
  byCharged: boolean
}

/**
 * Ventas de un monto: primero las exactas y después las de hasta $10 de
 * diferencia. Compara con cada ticket, con la suma de los productos y con lo
 * cobrado. Las anuladas no salen.
 */
export function searchSalesByAmount<S extends TicketSale>(
  sales: readonly S[],
  amount: number,
  tolerance: number = AMOUNT_SEARCH_TOLERANCE,
): SaleAmountHit<S>[] {
  if (!Number.isFinite(amount) || amount <= 0) return []
  const hits: SaleAmountHit<S>[] = []
  for (const sale of sales) {
    if (sale.status !== 'confirmed') continue
    const views = saleTicketViews(sale)
    const candidates: Array<{ value: number; ticket: SaleTicketView | null; byCharged: boolean }> = [
      ...views.map(view => ({ value: view.amount, ticket: views.length > 1 ? view : null, byCharged: false })),
      { value: saleTicketAmount(sale), ticket: null, byCharged: false },
      { value: sale.total, ticket: null, byCharged: true },
    ]
    let best: SaleAmountHit<S> | null = null
    for (const candidate of candidates) {
      const diff = Math.abs(Math.round(candidate.value) - Math.round(amount))
      if (diff > tolerance) continue
      if (!best || diff < best.diff) best = { sale, diff, ticket: candidate.ticket, byCharged: candidate.byCharged }
    }
    if (best) hits.push(best)
  }
  return hits.sort((a, b) => a.diff - b.diff || a.sale.createdAt.localeCompare(b.sale.createdAt))
}
