import { describe, it, expect } from 'vitest'
import { buildInjectChains, voidReasonText } from '../injectChains'
import type { ShiftInjectRow } from '../../types/hw-api'

function row(over: Partial<ShiftInjectRow> & Pick<ShiftInjectRow, 'id' | 'amount' | 'createdAt'>): ShiftInjectRow {
  return { injectReason: 'sobre_aparte', notes: null, voidedAt: null, voidedByName: null, voidedReason: null, ...over }
}

describe('buildInjectChains', () => {
  it('une el original con su corrección y con la corrección de la corrección', () => {
    const chains = buildInjectChains([
      row({ id: 'c', amount: 150_000, createdAt: '2026-12-04T18:00:00.000Z' }),
      row({ id: 'a', amount: 300_000, createdAt: '2026-12-04T14:14:00.000Z', voidedAt: '2026-12-04T15:58:00.000Z', voidedReason: 'Corregido a $ 200.000: No se podía cargar más' }),
      row({ id: 'b', amount: 200_000, createdAt: '2026-12-04T15:58:00.000Z', voidedAt: '2026-12-04T18:00:00.000Z', voidedReason: 'Corregido a $ 150.000: Otra vez' }),
      row({ id: 'z', amount: 30_000, createdAt: '2026-12-04T15:58:00.000Z' }),
    ])
    expect(chains.map(c => c.entries.map(e => e.id))).toEqual([['a', 'b', 'c'], ['z']])
    expect(chains[0].current.id).toBe('c')
  })

  it('una anulación común no se une con otro ingreso de la misma hora', () => {
    const chains = buildInjectChains([
      row({ id: 'a', amount: 5_000, createdAt: '2026-12-04T12:00:00.000Z', voidedAt: '2026-12-04T13:00:00.000Z', voidedReason: 'Lo cargué dos veces' }),
      row({ id: 'b', amount: 7_000, createdAt: '2026-12-04T13:00:00.000Z' }),
    ])
    expect(chains).toHaveLength(2)
  })

  it('no une ingresos de distinto tipo', () => {
    const chains = buildInjectChains([
      row({ id: 'a', amount: 5_000, createdAt: '2026-12-04T12:00:00.000Z', voidedAt: '2026-12-04T13:00:00.000Z', voidedReason: 'Corregido a $ 4.000: x' }),
      row({ id: 'b', amount: 4_000, createdAt: '2026-12-04T13:00:00.000Z', injectReason: 'aporte' }),
    ])
    expect(chains).toHaveLength(2)
  })
})

describe('voidReasonText', () => {
  it('saca el «Corregido a $…:» que agrega la app', () => {
    expect(voidReasonText(row({ id: 'a', amount: 1, createdAt: 'x', voidedAt: 'y', voidedReason: 'Corregido a $ 200.000: No se podía cargar más' })))
      .toBe('No se podía cargar más')
    expect(voidReasonText(row({ id: 'a', amount: 1, createdAt: 'x', voidedAt: 'y', voidedReason: 'Lo cargué dos veces' })))
      .toBe('Lo cargué dos veces')
  })
})
