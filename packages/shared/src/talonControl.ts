/**
 * Control de talones (parte 3 de `docs/CONTROL_DE_TALONES.md`).
 *
 * Cada talón escaneado se compara con los tickets del turno que todavía no
 * tienen talón:
 *   - **Verde:** coincide exacto (con el código del total guardado, o con la
 *     suma de los productos), o la cajera confirmó un amarillo («Es esta»).
 *   - **Amarillo:** parecido, a menos de $10: el redondeo de la Kretz, una
 *     parte de los productos de una venta (dos tickets cobrados juntos) o una
 *     diferencia chica. La cajera responde «Es esta» o «No es».
 *   - **Rojo:** no hay nada parecido.
 *
 * La comparación se rehace entera cada vez, en pasadas de la más segura a la
 * menos segura. Así una coincidencia exacta nunca queda tapada por un talón
 * parecido que se escaneó antes (el «reacomodo» del plan).
 */
import { ticketSumMatch, type ScaleBrand, type TicketTotalCode } from './ticketTotal'
import { saleTicketViews, type SaleTicketView, type TicketSale } from './saleTickets'

/** Hasta cuánto de diferencia un talón es «parecido». */
export const TALON_NEAR_TOLERANCE = 10

export interface TalonEntry {
  id: string
  scannedAt: string
  /** Los 13 dígitos. Null = el monto se escribió a mano (código roto o borroso). */
  code: string | null
  /** Null = escrito a mano: se compara con cualquier balanza. */
  brand: ScaleBrand | null
  amount: number
  /** Artículos del código Systel. */
  articles: number | null
  /** «Es esta»: el ticket que la cajera confirmó, y la nota que puso la app. */
  confirmedKey?: string | null
  confirmedNote?: string | null
  /** «No es»: tickets que la cajera descartó para este talón. No se vuelven a ofrecer. */
  rejectedKeys?: string[]
  /**
   * Talón sin venta que se explicó (por ejemplo, un ticket anulado que nadie tiró).
   * No se borra: queda aparte, con el motivo y quién lo explicó, y no se compara con las ventas.
   */
  explained?: TalonExplanation | null
}

export type TalonExplainReason = 'cancelled' | 'mistake' | 'other'

export const TALON_EXPLAIN_LABELS: Record<TalonExplainReason, string> = {
  cancelled: 'Ticket anulado',
  mistake: 'Escaneado por error',
  other: 'Otros',
}

export interface TalonExplanation {
  reason: TalonExplainReason
  note: string | null
  at: string
  /** Lo completa el proceso principal con el nombre de la sesión. */
  byName?: string | null
}

export type TalonYellowReason = 'rounding' | 'part' | 'near'

export type TalonResult =
  | { state: 'green'; viewKey: string; note: string | null }
  | { state: 'yellow'; viewKey: string; reason: TalonYellowReason; diff: number; note: string }
  | { state: 'red' }
  /** Talón explicado: queda aparte y no se compara. */
  | { state: 'explained' }

export interface TalonMatching {
  /** Resultado de cada talón, por id. */
  results: Record<string, TalonResult>
  /** Ventas (tickets) que quedaron sin talón, con lo que les falta. */
  withoutTalon: Array<{ view: SaleTicketView; amount: number }>
}

/**
 * Los tickets del turno que esperan talón: solo ventas confirmadas. Una venta
 * cargada a mano sin productos (la venta olvidada) cuenta como un ticket por
 * lo cobrado, así el talón que la originó queda verde.
 */
export function shiftTalonViews(sales: readonly TicketSale[]): SaleTicketView[] {
  const views: SaleTicketView[] = []
  for (const sale of sales) {
    if (sale.status !== 'confirmed') continue
    const own = saleTicketViews(sale)
    if (own.length === 0 && sale.manualEntry && sale.items.length === 0 && sale.total > 0) {
      const amount = Math.round(sale.total)
      views.push({
        saleId: sale.id,
        key: `${sale.id}#sin-total`,
        ticketNo: null,
        amount,
        code: null,
        brand: null,
        articles: null,
        lineCount: 0,
        linesSum: amount,
        lineAmounts: [amount],
        createdAt: sale.createdAt,
        manual: true,
      })
      continue
    }
    views.push(...own)
  }
  return views
}

/** Talón leído del código, listo para guardar. */
export function talonEntryFromCode(total: TicketTotalCode, id: string, scannedAt: string): TalonEntry {
  return { id, scannedAt, code: total.code, brand: total.brand, amount: total.amount, articles: total.articles }
}

interface ViewState {
  view: SaleTicketView
  remaining: number[]
  /** Ya se usó una parte de sus productos para otro talón. */
  parts: number
  done: boolean
}

function brandsFit(a: ScaleBrand | null, b: ScaleBrand | null): boolean {
  return a == null || b == null || a === b
}

function sum(values: readonly number[]): number {
  return values.reduce((acc, value) => acc + value, 0)
}

/** Busca qué productos que quedan suman el talón (una parte, no todos). Prefiere exacto. */
function findPart(remaining: readonly number[], amount: number, brand: ScaleBrand | null): number[] | null {
  if (remaining.length < 2 || sum(remaining) <= amount) return null
  const indexes = remaining.map((_, index) => index)
  let best: number[] | null = null
  let bestExact = false
  // Una venta con más de 12 productos no se parte: serían miles de combinaciones por talón.
  const limit = Math.min(remaining.length, 12)
  const pool = indexes.slice(0, limit)
  const total = 1 << pool.length
  for (let mask = 1; mask < total - 1; mask++) {
    const picked: number[] = []
    for (let bit = 0; bit < pool.length; bit++) if (mask & (1 << bit)) picked.push(pool[bit]!)
    const partSum = sum(picked.map(index => remaining[index]!))
    const kind = ticketSumMatch(brand ?? 'kretz', amount, partSum, picked.length)
    if (!kind) continue
    if (kind === 'exact' && !bestExact) {
      best = picked
      bestExact = true
    } else if (!best) {
      best = picked
    }
    if (bestExact) break
  }
  return best
}

function noteFor(reason: TalonYellowReason, diff: number): string {
  if (reason === 'rounding') return `Diferencia de $${Math.abs(diff)} por el redondeo de la balanza.`
  if (reason === 'part') return 'Coincide con una parte de los productos de esa venta: dos tickets cobrados juntos.'
  return `Diferencia de $${Math.abs(diff)}.`
}

/**
 * Compara todos los talones con los tickets del turno.
 * Un talón, una venta: cada ticket se usa una sola vez (o en partes, si dos
 * tickets se cobraron juntos).
 */
export function matchTalones(views: readonly SaleTicketView[], entries: readonly TalonEntry[]): TalonMatching {
  const states: ViewState[] = views.map(view => ({ view, remaining: [...view.lineAmounts], parts: 0, done: false }))
  const byKey = new Map(states.map(state => [state.view.key, state]))
  const results: Record<string, TalonResult> = {}
  for (const entry of entries) {
    if (entry.explained) results[entry.id] = { state: 'explained' }
  }
  const pending = () => entries.filter(entry => !results[entry.id])
  const fits = (entry: TalonEntry, state: ViewState) => (
    !state.done
    && brandsFit(entry.brand, state.view.brand)
    && !(entry.rejectedKeys ?? []).includes(state.view.key)
  )
  const remainingAmount = (state: ViewState) => (
    state.parts === 0 ? state.view.amount : sum(state.remaining)
  )
  const takeAll = (state: ViewState) => {
    state.done = true
    state.remaining = []
  }
  const takePart = (state: ViewState, picked: number[]) => {
    state.remaining = state.remaining.filter((_, index) => !picked.includes(index))
    state.parts += 1
    if (state.remaining.length === 0) state.done = true
  }

  // A — lo que la cajera confirmó con «Es esta».
  for (const entry of pending()) {
    if (!entry.confirmedKey) continue
    const state = byKey.get(entry.confirmedKey)
    if (!state || state.done) continue
    const whole = remainingAmount(state)
    const diff = entry.amount - whole
    if (Math.abs(diff) <= TALON_NEAR_TOLERANCE || state.remaining.length <= 1) {
      takeAll(state)
    } else {
      const part = findPart(state.remaining, entry.amount, entry.brand ?? state.view.brand)
      if (part) takePart(state, part)
      else takeAll(state)
    }
    results[entry.id] = { state: 'green', viewKey: state.view.key, note: entry.confirmedNote ?? null }
  }

  // B — el código del total guardado con la venta: el mismo papel.
  for (const entry of pending()) {
    if (!entry.code) continue
    const state = states.find(s => fits(entry, s) && s.parts === 0 && s.view.code === entry.code)
    if (!state) continue
    takeAll(state)
    results[entry.id] = { state: 'green', viewKey: state.view.key, note: null }
  }

  const exactPass = () => {
    for (const entry of pending()) {
      const candidates = states.filter(s => fits(entry, s) && remainingAmount(s) === entry.amount)
      if (candidates.length === 0) continue
      // En la Systel, los artículos del código ayudan a elegir entre dos del mismo monto.
      const state = candidates.find(s => entry.articles != null && s.view.articles === entry.articles && s.parts === 0)
        ?? candidates[0]!
      const wasSplit = state.parts > 0
      takeAll(state)
      results[entry.id] = wasSplit
        ? { state: 'yellow', viewKey: state.view.key, reason: 'part', diff: 0, note: noteFor('part', 0) }
        : { state: 'green', viewKey: state.view.key, note: null }
    }
  }
  const roundingPass = () => {
    for (const entry of pending()) {
      if (entry.brand === 'systel') continue
      const state = states.find(s => (
        fits(entry, s)
        && s.view.brand !== 'systel'
        && ticketSumMatch('kretz', entry.amount, remainingAmount(s), s.parts === 0 ? s.view.lineCount : s.remaining.length) === 'rounding'
      ))
      if (!state) continue
      const diff = entry.amount - remainingAmount(state)
      takeAll(state)
      results[entry.id] = { state: 'yellow', viewKey: state.view.key, reason: 'rounding', diff, note: noteFor('rounding', diff) }
    }
  }
  const partPass = () => {
    for (const entry of pending()) {
      for (const state of states) {
        if (!fits(entry, state)) continue
        const part = findPart(state.remaining, entry.amount, entry.brand ?? state.view.brand)
        if (!part) continue
        takePart(state, part)
        results[entry.id] = { state: 'yellow', viewKey: state.view.key, reason: 'part', diff: 0, note: noteFor('part', 0) }
        break
      }
    }
  }
  const nearPass = () => {
    for (const entry of pending()) {
      let best: ViewState | null = null
      let bestDiff = Infinity
      for (const state of states) {
        if (!fits(entry, state)) continue
        const diff = Math.abs(entry.amount - remainingAmount(state))
        if (diff <= TALON_NEAR_TOLERANCE && diff < bestDiff) {
          best = state
          bestDiff = diff
        }
      }
      if (!best) continue
      const diff = entry.amount - remainingAmount(best)
      takeAll(best)
      results[entry.id] = { state: 'yellow', viewKey: best.view.key, reason: 'near', diff, note: noteFor('near', diff) }
    }
  }

  // De lo más seguro a lo menos seguro. Después de una parte, lo que queda de
  // esa venta puede coincidir con otro talón: por eso se repiten.
  exactPass()
  roundingPass()
  partPass()
  exactPass()
  roundingPass()
  nearPass()

  for (const entry of pending()) results[entry.id] = { state: 'red' }

  const withoutTalon = states
    .filter(state => !state.done && (state.parts === 0 ? state.view.amount > 0 : sum(state.remaining) > 0))
    .map(state => ({ view: state.view, amount: remainingAmount(state) }))
  return { results, withoutTalon }
}

/**
 * ¿Es probable que este talón se haya escaneado dos veces? Sí, si ya hay
 * talones del mismo monto (y mismo código) para todas las ventas de ese monto.
 * Devuelve cuántas ventas de ese monto hay, o null si no hay que preguntar.
 */
export function doubleScanCheck(
  views: readonly SaleTicketView[],
  entries: readonly TalonEntry[],
  candidate: Pick<TalonEntry, 'amount' | 'code' | 'brand'>,
): { salesWithAmount: number } | null {
  const same = entries.filter(entry => (
    entry.amount === candidate.amount
    && (entry.code == null || candidate.code == null || entry.code === candidate.code)
  ))
  if (same.length === 0) return null
  const salesWithAmount = views.filter(view => (
    brandsFit(candidate.brand, view.brand)
    && (view.amount === candidate.amount || (candidate.code != null && view.code === candidate.code))
  )).length
  return same.length >= salesWithAmount ? { salesWithAmount } : null
}

// ---------------------------------------------------------------------------
// Resumen que se guarda en el turno
// ---------------------------------------------------------------------------

export interface TalonProblem {
  kind: 'no_sale' | 'doubtful' | 'no_talon' | 'explained'
  amount: number
  /** Hora del escaneo (talón) o de la venta (venta sin talón). */
  at: string
  /** Venta sin talón cargada a mano: donde se ve un error de dedo. */
  manual?: boolean
  /** Talón explicado: por qué y quién. */
  reason?: TalonExplainReason
  note?: string | null
  byName?: string | null
}

export interface TalonControlSummary {
  doneBy: string
  doneByName: string
  doneAt: string
  talonCount: number
  green: number
  doubtful: number
  noSale: number
  salesWithoutTalon: number
  /** Talones sin venta que se explicaron. Falta en los resúmenes viejos (= 0). */
  explained?: number
  /** Solo lo que dio mal (y lo explicado). No se guarda cada talón verde. */
  problems: TalonProblem[]
  /**
   * Control empezado y sin «Terminar»: lo revisado hasta ahí.
   * Las «ventas sin talón» todavía no son un problema: faltan revisar.
   */
  inProgress?: boolean
}

/** Lo que va al turno al tocar «Terminar». */
export function buildTalonSummary(
  entries: readonly TalonEntry[],
  matching: TalonMatching,
  by: { userId: string; name: string },
  at: string,
): TalonControlSummary {
  const problems: TalonProblem[] = []
  let green = 0
  let doubtful = 0
  let noSale = 0
  let explained = 0
  for (const entry of entries) {
    const result = matching.results[entry.id]
    if (entry.explained) {
      explained += 1
      problems.push({
        kind: 'explained',
        amount: entry.amount,
        at: entry.scannedAt,
        reason: entry.explained.reason,
        note: entry.explained.note,
        byName: entry.explained.byName ?? null,
      })
    } else if (!result || result.state === 'red') {
      noSale += 1
      problems.push({ kind: 'no_sale', amount: entry.amount, at: entry.scannedAt })
    } else if (result.state === 'yellow') {
      doubtful += 1
      problems.push({ kind: 'doubtful', amount: entry.amount, at: entry.scannedAt })
    } else {
      green += 1
    }
  }
  for (const item of matching.withoutTalon) {
    problems.push({ kind: 'no_talon', amount: item.amount, at: item.view.createdAt, manual: item.view.manual })
  }
  return {
    doneBy: by.userId,
    doneByName: by.name,
    doneAt: at,
    talonCount: entries.length,
    green,
    doubtful,
    noSale,
    salesWithoutTalon: matching.withoutTalon.length,
    ...(explained > 0 ? { explained } : {}),
    problems,
  }
}

function isProblem(value: unknown): value is TalonProblem {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (v.kind === 'no_sale' || v.kind === 'doubtful' || v.kind === 'no_talon' || v.kind === 'explained')
    && typeof v.amount === 'number'
    && typeof v.at === 'string'
}

/** Lee el resumen guardado (texto en SQLite u objeto en la nube). Null si no hay o no se entiende. */
export function parseTalonSummary(raw: unknown): TalonControlSummary | null {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const numbers = ['talonCount', 'green', 'doubtful', 'noSale', 'salesWithoutTalon'] as const
  if (numbers.some(key => typeof v[key] !== 'number')) return null
  if (typeof v.doneBy !== 'string' || typeof v.doneByName !== 'string' || typeof v.doneAt !== 'string') return null
  return {
    doneBy: v.doneBy,
    doneByName: v.doneByName,
    doneAt: v.doneAt,
    talonCount: v.talonCount as number,
    green: v.green as number,
    doubtful: v.doubtful as number,
    noSale: v.noSale as number,
    salesWithoutTalon: v.salesWithoutTalon as number,
    ...(typeof v.explained === 'number' && v.explained > 0 ? { explained: v.explained } : {}),
    problems: Array.isArray(v.problems) ? v.problems.filter(isProblem) : [],
    ...(v.inProgress === true ? { inProgress: true } : {}),
  }
}

/** Lee el borrador guardado. Lo que no se entiende se descarta. */
export function parseTalonEntries(raw: unknown): TalonEntry[] {
  let value: unknown = raw
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (!Array.isArray(value)) return []
  return value.filter((item): item is TalonEntry => {
    if (!item || typeof item !== 'object') return false
    const v = item as Record<string, unknown>
    return typeof v.id === 'string'
      && typeof v.scannedAt === 'string'
      && typeof v.amount === 'number'
      && (v.code === null || typeof v.code === 'string')
      && (v.brand === null || v.brand === 'kretz' || v.brand === 'systel')
  })
}
