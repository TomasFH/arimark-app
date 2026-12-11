/**
 * El código del total de un ticket de balanza y cómo se juntan los productos
 * de una venta en sus tickets. Plan: `docs/CONTROL_DE_TALONES.md`, parte 2.
 *
 * Códigos del total (EAN-13, con dígito de control):
 *   - Kretz:  `20` + `999` + importe de 7 + control. No dice cuántos artículos.
 *   - Systel: `22` + artículos de 2 + importe de 8 + control.
 *
 * Redondeo:
 *   - Kretz: cada producto viaja truncado y el total se trunca una sola vez.
 *     El total da igual o más que la suma, y la diferencia es menor que la
 *     cantidad de productos.
 *   - Systel: el total es la suma de lo redondeado. Da exacto siempre.
 */

import { KRETZ_BARCODE_LENGTH, KRETZ_BARCODE_PREFIX, KRETZ_SUM_PLU, verifyEan13CheckDigit } from './kretzBarcode'
import { SYSTEL_SUM_PREFIX, SYSTEL_UNIT_PREFIX, SYSTEL_WEIGHED_PREFIX } from './systelBarcode'

export type ScaleBrand = 'kretz' | 'systel'

/**
 * De dónde vino una línea de la venta.
 * `typed` = escrita a mano (Manual u «Otros»). `bag_button` = «Añadir bolsas (F7)»:
 * nunca está en un ticket. `order` = vino de un pedido.
 */
export type SaleLineSource = ScaleBrand | 'typed' | 'bag_button' | 'order'

export interface TicketTotalCode {
  brand: ScaleBrand
  /** Importe del ticket en pesos enteros. */
  amount: number
  /** Cantidad de artículos. Solo la Systel lo trae; en la Kretz es null. */
  articles: number | null
  /** Los 13 dígitos tal como se leyeron. */
  code: string
}

export type ScaleCodeKind =
  | { kind: 'total'; total: TicketTotalCode }
  | { kind: 'product'; brand: ScaleBrand }
  | { kind: 'unknown' }

/**
 * Lee un código de balanza y dice si es el total de un ticket, un producto o
 * ninguna de las dos cosas (otra longitud, otro prefijo o mal dígito de control).
 */
export function readScaleCode(rawInput: string): ScaleCodeKind {
  const digits = rawInput.replace(/\D/g, '')
  if (digits.length !== KRETZ_BARCODE_LENGTH || !verifyEan13CheckDigit(digits)) return { kind: 'unknown' }
  const prefix = digits.slice(0, 2)
  if (prefix === KRETZ_BARCODE_PREFIX) {
    if (digits.slice(2, 5) === KRETZ_SUM_PLU) {
      return {
        kind: 'total',
        total: { brand: 'kretz', amount: parseInt(digits.slice(5, 12), 10), articles: null, code: digits },
      }
    }
    return { kind: 'product', brand: 'kretz' }
  }
  if (prefix === SYSTEL_SUM_PREFIX) {
    return {
      kind: 'total',
      total: {
        brand: 'systel',
        amount: parseInt(digits.slice(4, 12), 10),
        articles: parseInt(digits.slice(2, 4), 10),
        code: digits,
      },
    }
  }
  if (prefix === SYSTEL_WEIGHED_PREFIX || prefix === SYSTEL_UNIT_PREFIX) return { kind: 'product', brand: 'systel' }
  return { kind: 'unknown' }
}

/** Solo el total: null si el código es un producto o no se lee. */
export function parseTicketTotalCode(rawInput: string): TicketTotalCode | null {
  const read = readScaleCode(rawInput)
  return read.kind === 'total' ? read.total : null
}

/**
 * ¿La suma de los productos cierra con el total impreso?
 * `exact`: igual. `rounding`: la diferencia de la Kretz (total mayor, por menos
 * que la cantidad de productos). `null`: no cierra.
 */
export function ticketSumMatch(
  brand: ScaleBrand | null,
  total: number,
  linesSum: number,
  lineCount: number,
): 'exact' | 'rounding' | null {
  const diff = Math.round(total) - Math.round(linesSum)
  if (diff === 0) return 'exact'
  if (brand === 'kretz' && diff > 0 && diff < lineCount) return 'rounding'
  return null
}

// ---------------------------------------------------------------------------
// Juntar los productos de la venta en sus tickets
// ---------------------------------------------------------------------------

export interface TicketGroupLine {
  id: string
  /** Orden en que entró a la venta. */
  seq: number
  subtotal: number
  /** Sin dato (venta vieja o pedido): puede ir con cualquier total. */
  source?: SaleLineSource | null
}

export interface TicketGroupTotal {
  id: string
  /** Orden en que se escaneó. Se compara con el `seq` de las líneas. */
  seq: number
  brand: ScaleBrand
  amount: number
  articles: number | null
}

export interface TicketGroup {
  totalId: string
  /** 1, 2, 3… en el orden en que se escanearon los totales. */
  ticketNo: number
  lineIds: string[]
  linesSum: number
  /** `exact` o `rounding`: cierra. `mismatch`: no hay productos que sumen eso. */
  status: 'exact' | 'rounding' | 'mismatch'
  /** Había más de una manera de separar los productos: la app eligió una. */
  splitByApp: boolean
}

export interface TicketGrouping {
  tickets: TicketGroup[]
  /** Líneas que no quedaron en ningún ticket (sin contar las bolsas del botón). */
  looseLineIds: string[]
}

/** Las bolsas del botón nunca están en un ticket. Lo escrito y lo del pedido van con cualquiera. */
function lineFitsBrand(line: TicketGroupLine, brand: ScaleBrand): boolean {
  if (line.source === 'bag_button') return false
  if (line.source === 'kretz' || line.source === 'systel') return line.source === brand
  return true
}

/** Tope de combinaciones a probar: una caja nunca tiene tantas líneas, pero no se cuelga. */
const SUBSET_SEARCH_LIMIT = 200_000

interface SubsetSearch {
  best: TicketGroupLine[] | null
  bestKind: 'exact' | 'rounding' | null
  /** Cuántas maneras distintas con la mejor calidad encontró (corta en 2). */
  count: number
}

/**
 * Busca qué líneas suman el total. Prefiere la suma exacta; en la Systel, a
 * igual suma, la que tiene la misma cantidad de artículos.
 */
function findSubset(lines: TicketGroupLine[], total: TicketGroupTotal): SubsetSearch {
  const sorted = [...lines].sort((a, b) => b.subtotal - a.subtotal || a.seq - b.seq)
  const target = Math.round(total.amount)
  // En la Kretz el total puede ser hasta (n − 1) mayor: la suma va de target − n + 1 a target.
  const slack = total.brand === 'kretz' ? sorted.length : 0
  const result: SubsetSearch = { best: null, bestKind: null, count: 0 }
  let steps = 0
  const picked: TicketGroupLine[] = []
  const suffix: number[] = new Array(sorted.length + 1).fill(0)
  for (let i = sorted.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1]! + Math.round(sorted[i]!.subtotal)

  const score = (kind: 'exact' | 'rounding', size: number): number => {
    const articlesOk = total.articles != null && total.articles === size ? 1 : 0
    return (kind === 'exact' ? 10 : 0) + articlesOk
  }
  let bestScore = -1

  function visit(index: number, sum: number): void {
    if (++steps > SUBSET_SEARCH_LIMIT) return
    if (picked.length > 0) {
      const kind = ticketSumMatch(total.brand, target, sum, picked.length)
      if (kind) {
        const s = score(kind, picked.length)
        if (s > bestScore) {
          bestScore = s
          result.best = [...picked]
          result.bestKind = kind
          result.count = 1
        } else if (s === bestScore) {
          result.count = Math.min(2, result.count + 1)
        }
      }
    }
    if (index >= sorted.length) return
    if (sum >= target) return
    if (sum + suffix[index]! < target - slack) return
    const line = sorted[index]!
    picked.push(line)
    visit(index + 1, sum + Math.round(line.subtotal))
    picked.pop()
    // Dos líneas iguales seguidas: probar la segunda sin la primera da lo mismo.
    let next = index + 1
    while (next < sorted.length && Math.round(sorted[next]!.subtotal) === Math.round(line.subtotal)) next++
    visit(next, sum)
  }
  visit(0, 0)
  return result
}

/**
 * Junta las líneas de la venta en los tickets cuyos totales se escanearon.
 *
 * - **Orden normal:** lo escaneado entre un total y el anterior es de ese ticket.
 *   Si esa suma cierra, no hace falta ninguna cuenta.
 * - **Si no cierra** (por ejemplo, se escanearon todos los productos y después
 *   los totales), busca qué líneas sin ticket suman el total, prefiriendo la
 *   suma exacta. Si hay más de una manera, elige una y lo marca.
 * - **Si nada suma,** el ticket queda `mismatch` y las líneas siguen sueltas.
 */
export function groupLinesIntoTickets(
  lines: readonly TicketGroupLine[],
  totals: readonly TicketGroupTotal[],
): TicketGrouping {
  const assigned = new Set<string>()
  const tickets: TicketGroup[] = []
  const orderedTotals = [...totals].sort((a, b) => a.seq - b.seq)
  const orderedLines = [...lines].sort((a, b) => a.seq - b.seq)

  orderedTotals.forEach((total, index) => {
    const free = orderedLines.filter(line => !assigned.has(line.id) && lineFitsBrand(line, total.brand))
    const window = free.filter(line => line.seq < total.seq)
    const windowSum = window.reduce((sum, line) => sum + Math.round(line.subtotal), 0)
    const windowKind = window.length > 0 ? ticketSumMatch(total.brand, total.amount, windowSum, window.length) : null

    let chosen: TicketGroupLine[] = []
    let status: TicketGroup['status'] = 'mismatch'
    let splitByApp = false
    if (windowKind) {
      chosen = window
      status = windowKind
    } else {
      const search = findSubset(free, total)
      if (search.best && search.bestKind) {
        chosen = search.best
        status = search.bestKind
        // Otra línea suelta del mismo importe también podía ir: la elección es de la app.
        const chosenIds = new Set(chosen.map(line => line.id))
        const sameAmountLeft = chosen.some(line => free.some(other => (
          !chosenIds.has(other.id) && Math.round(other.subtotal) === Math.round(line.subtotal)
        )))
        splitByApp = search.count > 1 || sameAmountLeft
      }
    }
    for (const line of chosen) assigned.add(line.id)
    tickets.push({
      totalId: total.id,
      ticketNo: index + 1,
      lineIds: [...chosen].sort((a, b) => a.seq - b.seq).map(line => line.id),
      linesSum: status === 'mismatch' ? windowSum : chosen.reduce((sum, line) => sum + Math.round(line.subtotal), 0),
      status,
      splitByApp,
    })
  })

  const looseLineIds = orderedLines
    .filter(line => !assigned.has(line.id) && line.source !== 'bag_button')
    .map(line => line.id)
  return { tickets, looseLineIds }
}

/** Lo que se guarda con la venta por cada total escaneado. */
export interface SaleTicketRecord {
  ticketNo: number
  brand: ScaleBrand
  /** Los 13 dígitos del código del total. El talón trae el mismo. */
  code: string
  amount: number
  articles: number | null
  /** Suma de los productos que quedaron en ese ticket. */
  linesSum: number
  status: TicketGroup['status']
  splitByApp: boolean
}

function isTicketRecord(value: unknown): value is SaleTicketRecord {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return typeof v.ticketNo === 'number'
    && (v.brand === 'kretz' || v.brand === 'systel')
    && typeof v.code === 'string'
    && typeof v.amount === 'number'
    && (v.articles === null || typeof v.articles === 'number')
    && typeof v.linesSum === 'number'
    && (v.status === 'exact' || v.status === 'rounding' || v.status === 'mismatch')
    && typeof v.splitByApp === 'boolean'
}

/**
 * Los tickets guardados con la venta: texto JSON (SQLite) o arreglo (nube).
 * Lo que no se entiende se descarta: una venta vieja queda sin tickets.
 */
export function parseSaleTickets(raw: unknown): SaleTicketRecord[] {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (!Array.isArray(value)) return []
  return value.filter(isTicketRecord)
}
