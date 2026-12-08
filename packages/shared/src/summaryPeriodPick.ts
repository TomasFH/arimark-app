/**
 * Período del Resumen elegido en el calendario (Día / Semana / Mes) o con las flechas.
 * `offset` 0 es el actual (hoy, esta semana, este mes); -1 el anterior.
 * Nunca hay offsets positivos: el futuro no tiene datos.
 *
 * Día y semana piden a la nube la semana entera (lun–dom) y el día se filtra
 * después. El mes es el del calendario, del 1 al último día: las semanas de las
 * puntas se piden enteras y la PC se queda con lo que cae adentro del mes.
 * (El celu, hasta después de la 1.0, sigue con el mes de antes: las semanas
 * cuyo lunes cae en el mes, `summaryMonthStep`.)
 */
import { DISPLAY_TIMEZONE, civilYmd } from './pickupHours'
import {
  addDaysYmd,
  calendarMonthRange,
  mondayWeekRange,
  summaryMonthName,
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

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function monthIndex(year: number, month: number): number {
  return year * 12 + (month - 1)
}

function ymdMonth(ymd: string): { year: number; month: number } {
  return { year: Number(ymd.slice(0, 4)), month: Number(ymd.slice(5, 7)) }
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

/** Mes del calendario de hoy, corrido `offset` meses (del 1 al último día). */
export function summaryPickMonth(
  offset: number,
  now: Date = new Date(),
  timeZone = DISPLAY_TIMEZONE,
): SummaryMonthSpan {
  const range = calendarMonthRange(offset, now, timeZone)
  return {
    year: range.year,
    month: range.month,
    name: summaryMonthName(range.month),
    startYmd: range.startYmd,
    endInclusiveYmd: range.endInclusiveYmd,
    endYmdExclusive: range.endYmdExclusive,
    startIso: range.startIso,
    endIso: range.endIso,
  }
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

/** Un paso con las flechas. -1 = anterior; +1 = siguiente. Nunca pasa del actual. */
export function summaryPickStep(pick: SummaryPeriodPick, delta: -1 | 1): SummaryPeriodPick {
  return { kind: pick.kind, offset: clampOffset(pick.kind, pick.offset + delta) }
}

export function summaryPickCanStep(pick: SummaryPeriodPick, delta: -1 | 1): boolean {
  return clampOffset(pick.kind, pick.offset + delta) !== pick.offset
}

// ── Calendario ───────────────────────────────────────────────────────────────

/** Días que abarca el período de `kind` que contiene `ymd`, inclusive. */
export function summaryPeriodSpanOf(kind: SummaryPeriodKind, ymd: string): { startYmd: string; endYmd: string } {
  if (kind === 'day') return { startYmd: ymd, endYmd: ymd }
  if (kind === 'week') {
    const monday = weekStartMondayYmd(ymd)
    return { startYmd: monday, endYmd: addDaysYmd(monday, 6) }
  }
  const { year, month } = ymdMonth(ymd)
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${pad2(month + 1)}-01`
  return { startYmd: `${year}-${pad2(month)}-01`, endYmd: addDaysYmd(next, -1) }
}

/**
 * El período de `kind` que contiene el día tocado en el calendario.
 * null si ese día todavía no pasó o queda antes del límite (unos dos años).
 */
export function summaryPickFromYmd(
  kind: SummaryPeriodKind,
  ymd: string,
  now: Date = new Date(),
  timeZone = DISPLAY_TIMEZONE,
): SummaryPeriodPick | null {
  const todayYmd = civilYmd(now, timeZone)
  if (ymd > todayYmd) return null
  let offset: number
  if (kind === 'day') {
    offset = daysBetween(todayYmd, ymd)
  } else if (kind === 'week') {
    offset = Math.round(daysBetween(weekStartMondayYmd(todayYmd), weekStartMondayYmd(ymd)) / 7)
  } else {
    const today = ymdMonth(todayYmd)
    const target = ymdMonth(ymd)
    offset = monthIndex(target.year, target.month) - monthIndex(today.year, today.month)
  }
  if (offset < SUMMARY_PICK_MIN_OFFSET[kind]) return null
  return { kind, offset }
}

/**
 * Mes en que abre el calendario: el del último día ya pasado del período.
 * «Semana pasada» (30/11 al 06/12) abre en diciembre.
 */
export function summaryPickCalendarMonth(
  pick: SummaryPeriodPick,
  now: Date = new Date(),
  timeZone = DISPLAY_TIMEZONE,
): { year: number; month: number } {
  const todayYmd = civilYmd(now, timeZone)
  const { endYmd } = summaryPickDates(pick, now, timeZone)
  return ymdMonth(endYmd < todayYmd ? endYmd : todayYmd)
}

/** Las 42 casillas del calendario (6 filas de lunes a domingo) que muestran ese mes. */
export function summaryCalendarDays(year: number, month: number): string[] {
  const start = weekStartMondayYmd(`${year}-${pad2(month)}-01`)
  return Array.from({ length: 42 }, (_, index) => addDaysYmd(start, index))
}
