import { describe, expect, it } from 'vitest'
import {
  SUMMARY_PICK_MIN_OFFSET,
  summaryPickCanStep,
  summaryPickConvert,
  summaryPickDates,
  summaryPickLabel,
  summaryPickMonth,
  summaryPickQuery,
  summaryPickStep,
} from '../summaryPeriodPick'
import { mondayWeekRange, summaryMonthSpan, summaryMonthStep } from '../weekRange'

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

  it('mes: las semanas cuyo lunes cae en ese mes', () => {
    expect(summaryPickDates({ kind: 'month', offset: 0 }, now)).toEqual({ startYmd: '2026-12-07', endYmd: '2027-01-03' })
    expect(summaryPickDates({ kind: 'month', offset: -1 }, now)).toEqual({ startYmd: '2026-11-02', endYmd: '2026-12-06' })
  })

  it('el mes actual es el mismo que usaba el Resumen', () => {
    const sunday = new Date('2026-11-01T15:00:00.000-03:00')
    expect(summaryPickMonth(0, sunday)).toEqual(summaryMonthStep(0, sunday))
    expect(summaryPickMonth(-1, sunday)).toEqual(summaryMonthStep(1, sunday))
    expect(summaryPickMonth(-12, now)).toEqual(summaryMonthSpan(2025, 12))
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
    const november = summaryMonthSpan(2026, 11)
    expect(summaryPickQuery({ kind: 'month', offset: -1 }, now)).toEqual({ startIso: november.startIso, endIso: november.endIso })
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

describe('summaryPickConvert', () => {
  it('desde el actual va al actual', () => {
    expect(summaryPickConvert({ kind: 'week', offset: 0 }, 'month', now)).toEqual({ kind: 'month', offset: 0 })
    expect(summaryPickConvert({ kind: 'month', offset: 0 }, 'day', now)).toEqual({ kind: 'day', offset: 0 })
  })

  it('no pierde dónde estaba parado', () => {
    // Semana del 23/11 → noviembre.
    expect(summaryPickConvert({ kind: 'week', offset: -2 }, 'month', now)).toEqual({ kind: 'month', offset: -1 })
    // Noviembre arranca el lunes 2/11 → esa semana.
    expect(summaryPickConvert({ kind: 'month', offset: -1 }, 'week', now)).toEqual({ kind: 'week', offset: -5 })
    // Semana del 23/11 → el lunes 23/11.
    expect(summaryPickConvert({ kind: 'week', offset: -2 }, 'day', now)).toEqual({ kind: 'day', offset: -15 })
    // Domingo 29/11 → su semana.
    expect(summaryPickConvert({ kind: 'day', offset: -9 }, 'week', now)).toEqual({ kind: 'week', offset: -2 })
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
