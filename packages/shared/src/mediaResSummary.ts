/**
 * Medias reses y delanteros del resumen. Cada uno tiene su balde.
 * Entra el rubro de fábrica, el renglón custom de la visita,
 * o un producto cuyo nombre es ese rubro y que se mide en piezas.
 * Un corte por kilo no entra. Una media res vieja no se reclasifica sola.
 */
import { linePurchaseCost, merchNameKey } from './merchIntake'
import { civilYmd, DISPLAY_TIMEZONE } from './pickupHours'
import { WEEKDAY_SHORT_LABELS, WEEKDAY_UI_ORDER, weekdayFromYmd } from './storeHours'
import type { Weekday } from './storeHours'

export const MEDIA_RES_RUBRO_ID = 'rubro_media_res'
/** Lo que escribe hoy la visita de media res. No es el rubro de fábrica. */
export const MEDIA_RES_CUSTOM_RUBRO_ID = 'custom:media res'
export const DELANTERO_RUBRO_ID = 'rubro_delantero'
/** Lo que escribe la visita cuando el renglón se llama Delantero. */
export const DELANTERO_CUSTOM_RUBRO_ID = 'custom:delantero'

export interface MediaResLineInput {
  /** Sin id, el precio se ve pero no se puede cargar desde el Resumen. */
  id?: string
  rubroId: string
  count: number
  netKg: number | null
  weightsKg: number[]
  rubroName?: string | null
  nameKey?: string | null
  /** pieces_weight cuenta como piezas. weight, packs y count no. */
  template?: string | null
  costTotal?: number | null
  moneyRole?: 'payable' | 'informed' | 'none' | null
}

export interface MediaResIntakeInput {
  id: string
  createdAt: string
  providerName: string | null
  receivedByName: string
  lines: MediaResLineInput[]
}

export interface MediaResPiece {
  kg: number
}

/** Un renglón al que los jefes le ponen precio. `cost` null = todavía no lo tiene. */
export interface PiecePriceLine {
  lineId: string
  count: number
  kg: number
  cost: number | null
}

export interface MediaResVisit {
  id: string
  createdAt: string
  ymd: string
  providerName: string
  receivedByName: string
  pieces: MediaResPiece[]
  count: number
  kg: number
  /** Null o ausente = este ingreso no tiene precio. No es un costo en cero. */
  cost?: number | null
  /** Los renglones que suman en `cost`. Una visita puede traer más de uno. */
  prices?: PiecePriceLine[]
}

export interface MediaResDay {
  ymd: string
  count: number
  kg: number
  visits: MediaResVisit[]
}

export interface MediaResWeekdayBar {
  weekday: Weekday
  label: string
  count: number
  kg: number
}

function roundKg(value: number): number {
  return Math.round(value * 1000) / 1000
}

function lineNameKey(line: MediaResLineInput): string {
  const stored = line.nameKey?.trim()
  if (stored) return merchNameKey(stored)
  return merchNameKey(line.rubroName ?? '')
}

function mentionsMediaRes(key: string): boolean {
  return key === 'media res' || key.includes('media res')
}

function positiveWeights(line: MediaResLineInput): number[] {
  return line.weightsKg.filter(weight => Number.isFinite(weight) && weight > 0)
}

/** Varias piezas, o el formato de pesar cada pieza. Un corte de un solo kilo no. */
function measuredInPieces(line: MediaResLineInput): boolean {
  if (line.template === 'pieces_weight') return true
  if (line.template === 'weight' || line.template === 'packs' || line.template === 'count') return false
  if (positiveWeights(line).length > 1) return true
  return Number.isFinite(line.count) && line.count > 1
}

export function isDelanteroLine(line: MediaResLineInput): boolean {
  if (line.rubroId === DELANTERO_RUBRO_ID || line.rubroId === DELANTERO_CUSTOM_RUBRO_ID) return true
  if (line.rubroId === MEDIA_RES_RUBRO_ID || line.rubroId === MEDIA_RES_CUSTOM_RUBRO_ID) return false
  const key = lineNameKey(line)
  return (key === 'delantero' || key === 'delanteros') && measuredInPieces(line)
}

/** Media res o delantero: el admin anota el precio; la cajera no lo ve. */
export function isAdminPricedPieceLine(line: MediaResLineInput): boolean {
  return isMediaResLine(line) || isDelanteroLine(line)
}

export function isMediaResLine(line: MediaResLineInput): boolean {
  if (isDelanteroLine(line)) return false
  if (line.rubroId === MEDIA_RES_RUBRO_ID || line.rubroId === MEDIA_RES_CUSTOM_RUBRO_ID) return true
  return mentionsMediaRes(lineNameKey(line)) && measuredInPieces(line)
}

function linePieces(line: MediaResLineInput): { pieces: MediaResPiece[]; count: number; kg: number } {
  const weights = positiveWeights(line)
  if (weights.length > 0) {
    const pieces = weights.map(kg => ({ kg: roundKg(kg) }))
    const kg = roundKg(pieces.reduce((sum, piece) => sum + piece.kg, 0))
    return { pieces, count: pieces.length, kg }
  }
  const count = Number.isFinite(line.count) && line.count > 0 ? Math.round(line.count) : 0
  const kg = line.netKg != null && Number.isFinite(line.netKg) && line.netKg > 0 ? roundKg(line.netKg) : 0
  if (count === 0 && kg === 0) return { pieces: [], count: 0, kg: 0 }
  const pieces = kg > 0 && count <= 1 ? [{ kg }] : []
  return { pieces, count: count > 0 ? count : pieces.length, kg }
}

export function mediaResVisits(
  intakes: MediaResIntakeInput[],
  timeZone = DISPLAY_TIMEZONE,
): MediaResVisit[] {
  return pieceArrivalVisits(intakes, isMediaResLine, timeZone)
}

export function delanteroVisits(
  intakes: MediaResIntakeInput[],
  timeZone = DISPLAY_TIMEZONE,
): MediaResVisit[] {
  return pieceArrivalVisits(intakes, isDelanteroLine, timeZone)
}

function pieceArrivalVisits(
  intakes: MediaResIntakeInput[],
  match: (line: MediaResLineInput) => boolean,
  timeZone: string,
): MediaResVisit[] {
  const visits: MediaResVisit[] = []
  for (const intake of intakes) {
    const pieces: MediaResPiece[] = []
    let count = 0
    let kg = 0
    let cost = 0
    const prices: PiecePriceLine[] = []
    for (const line of intake.lines) {
      if (!match(line)) continue
      const part = linePieces(line)
      pieces.push(...part.pieces)
      count += part.count
      kg = roundKg(kg + part.kg)
      const lineCost = linePurchaseCost(line)
      cost += lineCost
      if (line.id) prices.push({ lineId: line.id, count: part.count, kg: part.kg, cost: lineCost > 0 ? lineCost : null })
    }
    if (count === 0 && kg === 0) continue
    visits.push({
      id: intake.id,
      createdAt: intake.createdAt,
      ymd: civilYmd(new Date(intake.createdAt), timeZone),
      providerName: intake.providerName?.trim() || 'Sin proveedor',
      receivedByName: intake.receivedByName.trim() || 'Sin nombre',
      pieces,
      count,
      kg,
      cost: cost > 0 ? cost : null,
      ...(prices.length > 0 ? { prices } : {}),
    })
  }
  visits.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
  return visits
}

/** Le falta el precio a algún renglón de la visita. */
export function visitMissingPrice(visit: MediaResVisit): boolean {
  if (visit.prices && visit.prices.length > 0) return visit.prices.some(line => line.cost == null)
  return visit.cost == null || visit.cost <= 0
}

/** La visita con el precio recién cargado, sin volver a pedir nada. */
export function withPiecePrice(visit: MediaResVisit, lineId: string, costTotal: number): MediaResVisit {
  if (!visit.prices?.some(line => line.lineId === lineId)) return visit
  const prices = visit.prices.map(line => (
    line.lineId === lineId ? { ...line, cost: costTotal > 0 ? costTotal : null } : line
  ))
  const cost = prices.reduce((sum, line) => sum + (line.cost ?? 0), 0)
  return { ...visit, prices, cost: cost > 0 ? cost : null }
}

export function filterMediaResProvider(visits: MediaResVisit[], provider: string | null): MediaResVisit[] {
  if (!provider) return visits
  return visits.filter(visit => visit.providerName === provider)
}

export function mediaResProviders(visits: MediaResVisit[]): string[] {
  return [...new Set(visits.map(visit => visit.providerName))].sort((a, b) => a.localeCompare(b, 'es'))
}

export function groupMediaResByDay(visits: MediaResVisit[]): MediaResDay[] {
  const byDay = new Map<string, MediaResDay>()
  for (const visit of visits) {
    const day = byDay.get(visit.ymd) ?? { ymd: visit.ymd, count: 0, kg: 0, visits: [] }
    day.visits.push(visit)
    day.count += visit.count
    day.kg = roundKg(day.kg + visit.kg)
    byDay.set(visit.ymd, day)
  }
  return [...byDay.values()].sort((a, b) => a.ymd.localeCompare(b.ymd))
}

/**
 * Kilos por pieza que tiene kilo (las que arma linePieces).
 * Si no hay ninguna, no hay promedio.
 */
export function mediaResAverageKg(visits: MediaResVisit[]): number | null {
  let pieces = 0
  let kg = 0
  for (const visit of visits) {
    for (const piece of visit.pieces) {
      pieces += 1
      kg += piece.kg
    }
  }
  if (pieces === 0) return null
  return roundKg(kg / pieces)
}

export function mediaResTotals(visits: MediaResVisit[]): { count: number; kg: number } {
  return visits.reduce(
    (acc, visit) => ({ count: acc.count + visit.count, kg: roundKg(acc.kg + visit.kg) }),
    { count: 0, kg: 0 },
  )
}

/** Siete barras, lunes a domingo. En el mes, los lunes se suman entre sí. */
export function mediaResWeekdayBars(visits: MediaResVisit[]): MediaResWeekdayBar[] {
  const buckets = new Map<Weekday, { count: number; kg: number }>()
  for (const weekday of WEEKDAY_UI_ORDER) buckets.set(weekday, { count: 0, kg: 0 })
  for (const visit of visits) {
    const weekday = weekdayFromYmd(visit.ymd)
    const bucket = buckets.get(weekday) ?? { count: 0, kg: 0 }
    bucket.count += visit.count
    bucket.kg = roundKg(bucket.kg + visit.kg)
    buckets.set(weekday, bucket)
  }
  return WEEKDAY_UI_ORDER.map(weekday => {
    const bucket = buckets.get(weekday) ?? { count: 0, kg: 0 }
    return { weekday, label: WEEKDAY_SHORT_LABELS[weekday], count: bucket.count, kg: bucket.kg }
  })
}

export function onCivilDay(iso: string, ymd: string, timeZone = DISPLAY_TIMEZONE): boolean {
  return civilYmd(new Date(iso), timeZone) === ymd
}
