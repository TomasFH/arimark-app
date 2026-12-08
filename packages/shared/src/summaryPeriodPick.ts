/**
 * Período del Resumen elegido con «Día / Semana / Mes» y las flechas.
 * `offset` 0 es el actual (hoy, esta semana, este mes); -1 el anterior.
 * Nunca hay offsets positivos: el futuro no tiene datos.
 *
 * Día y semana piden a la nube la semana entera (lun–dom) y el día se filtra
 * después, como el «Hoy» de antes. El mes es el del Resumen: las semanas
 * cuyo lunes cae en ese mes.
 */
import { DISPLAY_TIMEZONE, civilYmd } from './pickupHours'
import {
  addDaysYmd,
  mondayWeekRange,
  monthOfWeekMonday,
  summaryMonthSpan,
  weekStartMondayYmd,
  type SummaryMonthSpan,
} from './weekRange'

export type SummaryPeriodKind = 'day' | 'week' | 'month'

export interface SummaryPeriodPick {
  kind: SummaryPeriodKind
  offset: number
}

/** Hasta dónde se puede ir para atrás: unos dos años. */
export const SUMMARY_PICK_MIN_OFFSET: Readonly<Record<SummaryPeriodKind, number>> = {
  day: -730,
  week: -104,
  month: -24,
}

const WEEKDAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'] as const

function monthIndex(year: number, month: number): number {
  return year * 12 + (month - 1)
}

function fromMonthIndex(idx: number): { year: number; month: number } {
  return { year: Math.floor(idx / 12), month: ((idx % 12) + 12) % 12 + 1 }
}

function daysBetween(fromYmd: string, toYmd: string): number {
  const from = Date.parse(`${fromYmd}T12:00:00.000Z`)
  const to = Date.parse(`${toYmd}T12:00:00.000Z`)
  return Math.round((to - from) / 86_400_000)
}

function dayMonth(ymd: string): string {
  const parts = ymd.split('-')
  return `${parts[2] ?? ''}/${parts[1] ?? ''}`
}

function clampOffset(kind: SummaryPeriodKind, offset: number): number {
  if (!Number.isFinite(offset)) return 0
  return Math.min(0, Math.max(SUMMARY_PICK_MIN_OFFSET[kind], Math.trunc(offset)))
}

export function samePick(a: SummaryPeriodPick, b: SummaryPeriodPick): boolean {
  return a.kind === b.kind && a.offset === b.offset
}

/** Mes del Resumen que corresponde a la semana en curso, corrido `offset` meses. */
export function summaryPickMonth(
  offset: number,
  now: Date = new Date(),
  timeZone = DISPLAY_TIMEZONE,
): SummaryMonthSpan {
  const current = monthOfWeekMonday(mondayWeekRange(0, now, timeZone).startYmd)
  const target = fromMonthIndex(monthIndex(current.year, current.month) + offset)
  return summaryMonthSpan(target.year, target.month)
}

/** Fechas civiles que se muestran, inclusive. */
export function summaryPickDates(
  pick: SummaryPeriodPick,
  now: Date = new Date(),
  timeZone = DISPLAY_TIMEZONE,
): { startYmd: string; endYmd: string } {
  if (pick.kind === 'day') {
    const ymd = addDaysYmd(civilYmd(now, timeZone), pick.offset)
    return { startYmd: ymd, endYmd: ymd }
  }
  if (pick.kind === 'week') {
    const week = mondayWeekRange(pick.offset, now, timeZone)
    return { startYmd: week.startYmd, endYmd: week.endInclusiveYmd }
  }
  const month = summaryPickMonth(pick.offset, now, timeZone)
  return { startYmd: month.startYmd, endYmd: month.endInclusiveYmd }
}

/** Rango que se pide. Un día pide su semana entera, para reusar lo ya bajado. */
export function summaryPickQuery(
  pick: SummaryPeriodPick,
  now: Date = new Date(),
  timeZone = DISPLAY_TIMEZONE,
): { startIso: string; endIso: string } {
  if (pick.kind === 'month') {
    const month = summaryPickMonth(pick.offset, now, timeZone)
    return { startIso: month.startIso, endIso: month.endIso }
  }
  if (pick.kind === 'day') {
    const ymd = addDaysYmd(civilYmd(now, timeZone), pick.offset)
    const weekOffset = Math.round(daysBetween(
      weekStartMondayYmd(civilYmd(now, timeZone)),
      weekStartMondayYmd(ymd),
    ) / 7)
    const week = mondayWeekRange(weekOffset, now, timeZone)
    return { startIso: week.startIso, endIso: week.endIso }
  }
  const week = mondayWeekRange(pick.offset, now, timeZone)
  return { startIso: week.startIso, endIso: week.endIso }
}

/** Nombre corto del período: «Hoy», «Semana pasada», «Noviembre». */
export function summaryPickLabel(
  pick: SummaryPeriodPick,
  now: Date = new Date(),
  timeZone = DISPLAY_TIMEZONE,
): string {
  const todayYmd = civilYmd(now, timeZone)
  const thisYear = Number(todayYmd.slice(0, 4))
  if (pick.kind === 'day') {
    if (pick.offset === 0) return 'Hoy'
    if (pick.offset === -1) return 'Ayer'
    const ymd = addDaysYmd(todayYmd, pick.offset)
    const weekday = WEEKDAY_NAMES[new Date(`${ymd}T12:00:00.000Z`).getUTCDay()] ?? ''
    const year = Number(ymd.slice(0, 4))
    return `${weekday} ${dayMonth(ymd)}${year === thisYear ? '' : `/${year}`}`
  }
  if (pick.kind === 'week') {
    if (pick.offset === 0) return 'Esta semana'
    if (pick.offset === -1) return 'Semana pasada'
    const week = mondayWeekRange(pick.offset, now, timeZone)
    const year = Number(week.startYmd.slice(0, 4))
    return `Semana del ${dayMonth(week.startYmd)}${year === thisYear ? '' : `/${year}`}`
  }
  const month = summaryPickMonth(pick.offset, now, timeZone)
  return month.year === thisYear ? month.name : `${month.name} ${month.year}`
}

/** Texto del atajo para volver al período actual. */
export function summaryPickBackLabel(kind: SummaryPeriodKind): string {
  if (kind === 'day') return 'Ir a hoy'
  if (kind === 'week') return 'Ir a esta semana'
  return 'Ir a este mes'
}

/**
 * Cambiar de «Día / Semana / Mes» sin perder dónde estaba parado.
 * Desde el actual se va al actual. Si no, al período que contiene el primer día
 * de lo que se estaba viendo (un mes del Resumen arranca en su primer lunes).
 */
export function summaryPickConvert(
  pick: SummaryPeriodPick,
  kind: SummaryPeriodKind,
  now: Date = new Date(),
  timeZone = DISPLAY_TIMEZONE,
): SummaryPeriodPick {
  if (pick.kind === kind) return { kind, offset: clampOffset(kind, pick.offset) }
  if (pick.offset === 0) return { kind, offset: 0 }
  const anchor = summaryPickDates(pick, now, timeZone).startYmd
  const todayYmd = civilYmd(now, timeZone)
  if (kind === 'day') return { kind, offset: clampOffset(kind, daysBetween(todayYmd, anchor)) }
  const currentMonday = weekStartMondayYmd(todayYmd)
  const anchorMonday = weekStartMondayYmd(anchor)
  if (kind === 'week') {
    return { kind, offset: clampOffset(kind, Math.round(daysBetween(currentMonday, anchorMonday) / 7)) }
  }
  const current = monthOfWeekMonday(currentMonday)
  const target = monthOfWeekMonday(anchorMonday)
  return {
    kind,
    offset: clampOffset(kind, monthIndex(target.year, target.month) - monthIndex(current.year, current.month)),
  }
}

/** Un paso con las flechas. -1 = anterior; +1 = siguiente. Nunca pasa del actual. */
export function summaryPickStep(pick: SummaryPeriodPick, delta: -1 | 1): SummaryPeriodPick {
  return { kind: pick.kind, offset: clampOffset(pick.kind, pick.offset + delta) }
}

export function summaryPickCanStep(pick: SummaryPeriodPick, delta: -1 | 1): boolean {
  return clampOffset(pick.kind, pick.offset + delta) !== pick.offset
}
