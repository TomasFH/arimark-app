import { describe, expect, it } from 'vitest'
import { isShiftCorrectable, isShiftRevisionKind, isShiftRevisionReasonValid } from '../shiftRevision'

describe('isShiftCorrectable', () => {
  // Domingo 29/11/2026 a la noche en Argentina. La semana anterior empieza el lunes 16/11.
  const now = new Date('2026-11-29T23:00:00.000-03:00')

  it('un turno cerrado de esta semana o de la anterior se corrige', () => {
    expect(isShiftCorrectable({ startedAt: '2026-11-28T12:00:00.000Z', closedAt: '2026-11-28T20:00:00.000Z' }, now)).toBe(true)
    expect(isShiftCorrectable({ startedAt: '2026-11-16T12:00:00.000Z', closedAt: '2026-11-16T20:00:00.000Z' }, now)).toBe(true)
  })

  it('uno de hace tres semanas, no', () => {
    expect(isShiftCorrectable({ startedAt: '2026-11-15T12:00:00.000Z', closedAt: '2026-11-15T20:00:00.000Z' }, now)).toBe(false)
  })

  it('un turno abierto no se corrige desde acá', () => {
    expect(isShiftCorrectable({ startedAt: '2026-11-29T12:00:00.000Z', closedAt: null }, now)).toBe(false)
  })
})

describe('motivo y tipo', () => {
  it('pide al menos 3 letras', () => {
    expect(isShiftRevisionReasonValid('  ab ')).toBe(false)
    expect(isShiftRevisionReasonValid('Error de carga')).toBe(true)
  })

  it('reconoce los tipos', () => {
    expect(isShiftRevisionKind('void_sale')).toBe(true)
    expect(isShiftRevisionKind('borrar')).toBe(false)
  })
})
