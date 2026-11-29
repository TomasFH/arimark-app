import { civilYmd, DISPLAY_TIMEZONE } from './pickupHours'

const CIVIL_DAY = /^(\d{4}-\d{2}-\d{2})$/
/** Lo guardado con `new Date('YYYY-MM-DD')`: el día elegido está adelante, la hora es medianoche UTC. */
const LEGACY_UTC_MIDNIGHT = /^(\d{4}-\d{2}-\d{2})T00:00:00\.000Z$/

/**
 * Día civil del vencimiento. Un `...T00:00:00.000Z` viejo se lee por la fecha
 * de adelante. Cualquier otro instante, en America/Argentina/Buenos_Aires.
 */
export function civilDayFromStoredDue(stored: string | null | undefined): string | null {
  if (!stored) return null
  const legacy = LEGACY_UTC_MIDNIGHT.exec(stored)
  if (legacy?.[1]) return legacy[1]
  const plain = CIVIL_DAY.exec(stored)
  if (plain?.[1]) return plain[1]
  const instant = new Date(stored)
  if (Number.isNaN(instant.getTime())) return null
  return civilYmd(instant, DISPLAY_TIMEZONE)
}

export function argentinaCivilDay(now: Date): string {
  return civilYmd(now, DISPLAY_TIMEZONE)
}

function dayNumber(ymd: string): number {
  const match = CIVIL_DAY.exec(ymd)
  if (!match) return Number.NaN
  const [year, month, day] = ymd.split('-').map(Number)
  return Math.floor(Date.UTC(year!, month! - 1, day!) / 86_400_000)
}

/** Días de `dueDay` menos `today`. Positivo: todavía no llega. */
export function civilDayDiff(dueDay: string, today: string): number {
  return dayNumber(dueDay) - dayNumber(today)
}

/** Vencida solo si el día civil de Argentina ya terminó. Durante ese día, no. */
export function dueIsOverdue(dueDay: string, now: Date): boolean {
  return dueDay < argentinaCivilDay(now)
}

export function dueRelativeLabel(dueDay: string, now: Date): string {
  const diff = civilDayDiff(dueDay, argentinaCivilDay(now))
  if (diff === 0) return 'hoy'
  if (diff === 1) return 'mañana'
  if (diff === -1) return 'ayer'
  if (diff > 1) return `en ${diff} días`
  return `hace ${Math.abs(diff)} días`
}

/** El formulario rechaza un día anterior a hoy en Argentina, no en UTC. */
export function isChosenDueBeforeToday(chosenYmd: string, now: Date): boolean {
  return CIVIL_DAY.test(chosenYmd) && chosenYmd < argentinaCivilDay(now)
}

/** Medianoche civil de Argentina, en ISO UTC. */
export function argentinaMidnightIso(ymd: string): string | null {
  if (!CIVIL_DAY.test(ymd)) return null
  const iso = new Date(`${ymd}T00:00:00.000-03:00`).toISOString()
  if (civilYmd(new Date(iso), DISPLAY_TIMEZONE) !== ymd) return null
  return iso
}

/** 23:59:59.999 de Argentina, en ISO UTC. */
export function argentinaEndOfDayIso(ymd: string): string | null {
  if (!CIVIL_DAY.test(ymd)) return null
  return new Date(`${ymd}T23:59:59.999-03:00`).toISOString()
}
