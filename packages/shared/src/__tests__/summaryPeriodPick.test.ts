import { describe, expect, it } from 'vitest'
import {
  SUMMARY_PICK_MIN_OFFSET,
  summaryCalendarDays,
  summaryPeriodSpanOf,
  summaryPickCalendarMonth,
  summaryPickCanStep,
  summaryPickDates,
  summaryPickFromYmd,
  summaryPickLabel,
  summaryPickMonth,
  summaryPickQuery,
  summaryPickStep,
} from '../summaryPeriodPick'
import { calendarMonthRange, mondayWeekRange } from '../weekRange'

// Martes 8 de diciembre de 2026, a la tarde en Argentina.
const now = new Date('2026-12-08T15:00:00.000-03:00')

describe('summaryPickDates', () => {
  it('día: hoy, ayer y un lunes de antes', () => {
    expect(summaryPickDates({ kind: 'day', offset: 0 }, now)).toEqual({ startYmd: '2026-12-08', endYmd: '2026-12-08' })
    expect(summaryPickDates({ kind: 'day', offset: -1 }, now)).toEqual({ startYmd: '2026-12-07', endYmd: '2026-12-07' })
    expect(summaryPickDates({ kind: 'day', offset: -8 }, now)).toEqual({ startYmd: '2026-11-30', endYmd: '2026-11-30' })
  })

  it('semana: de lunes a domingo', () => {
    expect(summaryPickDates({ kind: 'week', offset: 0 }, now)).toEqual({ startYmd: '2026-12-07', endYmd: '2026-12-13' })
    expect(summaryPickDates({ kind: 'week', offset: -2 }, now)).toEqual({ startYmd: '2026-11-23', endYmd: '2026-11-29' })
  })

  it('mes: del 1 al último día, aunque la semana de la punta sea de otro mes', () => {
    expect(summaryPickDates({ kind: 'month', offset: 0 }, now)).toEqual({ startYmd: '2026-12-01', endYmd: '2026-12-31' })
    expect(summaryPickDates({ kind: 'month', offset: -1 }, now)).toEqual({ startYmd: '2026-11-01', endYmd: '2026-11-30' })
    expect(summaryPickDates({ kind: 'month', offset: -10 }, now)).toEqual({ startYmd: '2026-02-01', endYmd: '2026-02-28' })
  })

  it('el domingo 1 de noviembre ya es noviembre', () => {
    const sunday = new Date('2026-11-01T15:00:00.000-03:00')
    expect(summaryPickMonth(0, sunday).name).toBe('Noviembre')
    expect(summaryPickMonth(-1, sunday).name).toBe('Octubre')
    expect(summaryPickMonth(-12, now)).toMatchObject({ year: 2025, month: 12, startYmd: '2025-12-01', endInclusiveYmd: '2025-12-31' })
  })
})

describe('summaryPickQuery', () => {
  it('un día pide su semana entera', () => {
    const week = mondayWeekRange(-1, now)
    expect(summaryPickQuery({ kind: 'day', offset: -8 }, now)).toEqual({ startIso: week.startIso, endIso: week.endIso })
    const current = mondayWeekRange(0, now)
    expect(summaryPickQuery({ kind: 'day', offset: 0 }, now)).toEqual({ startIso: current.startIso, endIso: current.endIso })
  })

  it('semana y mes piden su propio rango', () => {
    const week = mondayWeekRange(-3, now)
    expect(summaryPickQuery({ kind: 'week', offset: -3 }, now)).toEqual({ startIso: week.startIso, endIso: week.endIso })
    const november = calendarMonthRange(-1, now)
    expect(summaryPickQuery({ kind: 'month', offset: -1 }, now)).toEqual({ startIso: november.startIso, endIso: november.endIso })
    expect(november.startIso).toBe('2026-11-01T03:00:00.000Z')
    expect(november.endIso).toBe('2026-12-01T03:00:00.000Z')
  })
})

describe('summaryPickLabel', () => {
  it('nombres simples', () => {
    expect(summaryPickLabel({ kind: 'day', offset: 0 }, now)).toBe('Hoy')
    expect(summaryPickLabel({ kind: 'day', offset: -1 }, now)).toBe('Ayer')
    expect(summaryPickLabel({ kind: 'day', offset: -8 }, now)).toBe('Lunes 30/11')
    expect(summaryPickLabel({ kind: 'week', offset: 0 }, now)).toBe('Esta semana')
    expect(summaryPickLabel({ kind: 'week', offset: -1 }, now)).toBe('Semana pasada')
    expect(summaryPickLabel({ kind: 'week', offset: -2 }, now)).toBe('Semana del 23/11')
    expect(summaryPickLabel({ kind: 'month', offset: 0 }, now)).toBe('Diciembre')
    expect(summaryPickLabel({ kind: 'month', offset: -1 }, now)).toBe('Noviembre')
  })

  it('suma el año cuando no es el actual', () => {
    expect(summaryPickLabel({ kind: 'month', offset: -12 }, now)).toBe('Diciembre 2025')
    expect(summaryPickLabel({ kind: 'day', offset: -365 }, now)).toBe('Lunes 08/12/2025')
  })
})

describe('summaryPickStep', () => {
  it('no pasa del actual ni del límite', () => {
    expect(summaryPickStep({ kind: 'week', offset: 0 }, 1)).toEqual({ kind: 'week', offset: 0 })
    expect(summaryPickCanStep({ kind: 'week', offset: 0 }, 1)).toBe(false)
    expect(summaryPickCanStep({ kind: 'week', offset: 0 }, -1)).toBe(true)
    expect(summaryPickStep({ kind: 'month', offset: -1 }, 1)).toEqual({ kind: 'month', offset: 0 })
    const floor = { kind: 'month' as const, offset: SUMMARY_PICK_MIN_OFFSET.month }
    expect(summaryPickCanStep(floor, -1)).toBe(false)
    expect(summaryPickStep(floor, -1)).toEqual(floor)
  })
})

describe('calendario', () => {
  it('lo que se pinta al pasar el mouse por un día', () => {
    expect(summaryPeriodSpanOf('day', '2026-12-03')).toEqual({ startYmd: '2026-12-03', endYmd: '2026-12-03' })
    // El 9/12 pinta del lunes 7 al domingo 13; el 3/12, del 30/11 al 6/12.
    expect(summaryPeriodSpanOf('week', '2026-12-09')).toEqual({ startYmd: '2026-12-07', endYmd: '2026-12-13' })
    expect(summaryPeriodSpanOf('week', '2026-12-03')).toEqual({ startYmd: '2026-11-30', endYmd: '2026-12-06' })
    expect(summaryPeriodSpanOf('month', '2026-12-08')).toEqual({ startYmd: '2026-12-01', endYmd: '2026-12-31' })
    expect(summaryPeriodSpanOf('month', '2028-02-10')).toEqual({ startYmd: '2028-02-01', endYmd: '2028-02-29' })
  })

  it('tocar un día elige su período', () => {
    expect(summaryPickFromYmd('day', '2026-12-08', now)).toEqual({ kind: 'day', offset: 0 })
    expect(summaryPickFromYmd('day', '2026-11-30', now)).toEqual({ kind: 'day', offset: -8 })
    expect(summaryPickFromYmd('week', '2026-12-03', now)).toEqual({ kind: 'week', offset: -1 })
    expect(summaryPickFromYmd('week', '2026-12-07', now)).toEqual({ kind: 'week', offset: 0 })
    expect(summaryPickFromYmd('month', '2026-11-30', now)).toEqual({ kind: 'month', offset: -1 })
    expect(summaryPickFromYmd('month', '2025-12-31', now)).toEqual({ kind: 'month', offset: -12 })
  })

  it('los días que no pasaron y los de antes del límite no se eligen', () => {
    expect(summaryPickFromYmd('week', '2026-12-09', now)).toBeNull()
    expect(summaryPickFromYmd('month', '2027-01-01', now)).toBeNull()
    expect(summaryPickFromYmd('month', '2024-11-30', now)).toBeNull()
    expect(summaryPickFromYmd('month', '2024-12-01', now)).toEqual({ kind: 'month', offset: -24 })
  })

  it('abre en el mes del último día ya pasado', () => {
    expect(summaryPickCalendarMonth({ kind: 'week', offset: 0 }, now)).toEqual({ year: 2026, month: 12 })
    expect(summaryPickCalendarMonth({ kind: 'week', offset: -1 }, now)).toEqual({ year: 2026, month: 12 })
    expect(summaryPickCalendarMonth({ kind: 'week', offset: -2 }, now)).toEqual({ year: 2026, month: 11 })
    expect(summaryPickCalendarMonth({ kind: 'month', offset: -1 }, now)).toEqual({ year: 2026, month: 11 })
  })

  it('seis filas de lunes a domingo', () => {
    const december = summaryCalendarDays(2026, 12)
    expect(december).toHaveLength(42)
    expect(december[0]).toBe('2026-11-30')
    expect(december[41]).toBe('2027-01-10')
    // Noviembre 2026 empieza en domingo: la primera fila es casi toda de octubre.
    expect(summaryCalendarDays(2026, 11)[0]).toBe('2026-10-26')
  })
})
