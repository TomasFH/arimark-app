import { describe, expect, it } from 'vitest'
import {
  argentinaCivilDay,
  argentinaEndOfDayIso,
  argentinaMidnightIso,
  civilDayFromStoredDue,
  dueIsOverdue,
  dueRelativeLabel,
  isChosenDueBeforeToday,
} from '../dueDay'

const DUE = '2026-11-29'

describe('vencimiento en America/Argentina/Buenos_Aires', () => {
  it('un T00:00:00.000Z viejo se lee por la fecha de adelante', () => {
    expect(civilDayFromStoredDue('2026-11-29T00:00:00.000Z')).toBe(DUE)
  })

  it('la medianoche de Argentina también es ese día', () => {
    expect(argentinaMidnightIso(DUE)).toBe('2026-11-29T03:00:00.000Z')
    expect(civilDayFromStoredDue('2026-11-29T03:00:00.000Z')).toBe(DUE)
    expect(civilDayFromStoredDue(DUE)).toBe(DUE)
  })

  it('el 28 a las 23:30 todavía es mañana', () => {
    const now = new Date('2026-11-29T02:30:00.000Z')
    expect(argentinaCivilDay(now)).toBe('2026-11-28')
    expect(dueRelativeLabel(DUE, now)).toBe('mañana')
    expect(dueIsOverdue(DUE, now)).toBe(false)
  })

  it('desde las 00:00 y hasta las 23:59 del 29 dice vence hoy y no está vencida', () => {
    const start = new Date('2026-11-29T03:00:00.000Z')
    const end = new Date('2026-11-30T02:59:00.000Z')
    expect(dueRelativeLabel(DUE, start)).toBe('hoy')
    expect(dueIsOverdue(DUE, start)).toBe(false)
    expect(dueRelativeLabel(DUE, end)).toBe('hoy')
    expect(dueIsOverdue(DUE, end)).toBe(false)
  })

  it('a las 00:00 del 30 ya venció', () => {
    const now = new Date('2026-11-30T03:00:00.000Z')
    expect(argentinaCivilDay(now)).toBe('2026-11-30')
    expect(dueRelativeLabel(DUE, now)).toBe('ayer')
    expect(dueIsOverdue(DUE, now)).toBe(true)
  })

  it('después de las 21:00 el formulario sigue aceptando el día de Argentina', () => {
    const now = new Date('2026-11-30T00:30:00.000Z')
    expect(argentinaCivilDay(now)).toBe('2026-11-29')
    expect(isChosenDueBeforeToday(DUE, now)).toBe(false)
    expect(isChosenDueBeforeToday('2026-11-28', now)).toBe(true)
  })

  it('el hasta de un día llega a las 23:59 de Argentina', () => {
    expect(argentinaEndOfDayIso(DUE)).toBe('2026-11-30T02:59:59.999Z')
  })
})
