import { describe, expect, it } from 'vitest'
import {
  coerceInjectReason,
  injectConceptForReason,
  injectHistoryLabel,
  INJECT_REASON_LABELS,
  sobreAparteShown,
} from '../injectReason'

describe('injectReason', () => {
  it('coacciona wallet_cash y el resto a aporte', () => {
    expect(coerceInjectReason('wallet_cash')).toBe('wallet_cash')
    expect(coerceInjectReason('sobre_aparte')).toBe('sobre_aparte')
    expect(coerceInjectReason('aporte')).toBe('aporte')
    expect(coerceInjectReason(null)).toBe('aporte')
    expect(coerceInjectReason('otro')).toBe('aporte')
  })

  it('arma el concept persistido', () => {
    expect(injectConceptForReason('aporte')).toBe(INJECT_REASON_LABELS.aporte)
    expect(injectConceptForReason('wallet_cash')).toBe(INJECT_REASON_LABELS.wallet_cash)
  })

  it('etiqueta historial por reason o concept legado', () => {
    expect(injectHistoryLabel('wallet_cash')).toBe('Efectivo por digital (a la caja)')
    expect(injectHistoryLabel('aporte', 'Aporte')).toBe('Aporte')
    expect(injectHistoryLabel(undefined, 'Efectivo por digital')).toBe('Efectivo por digital (a la caja)')
    expect(injectHistoryLabel(undefined, 'Aporte')).toBe('Aporte')
    expect(injectHistoryLabel('sobre_aparte')).toBe('Efectivo por digital')
    // Lo que se guarda no cambia: así se siguen reconociendo los movimientos viejos.
    expect(injectConceptForReason('sobre_aparte')).toBe('Sobre aparte')
  })

  it('sin número sellado y sin sobres no inventa un cero', () => {
    expect(sobreAparteShown(null, [])).toBeNull()
    expect(sobreAparteShown(0, [])).toBe(0)
    expect(sobreAparteShown(null, [
      { kind: 'inject', injectReason: 'sobre_aparte', amount: 80 },
      { kind: 'inject', injectReason: 'aporte', amount: 20 },
    ])).toBe(80)
  })

  it('un sobre corregido después de sellar manda lo vigente', () => {
    const rows = [
      { kind: 'inject', injectReason: 'sobre_aparte', amount: 570_000, voidedAt: '2026-12-03T15:00:00.000Z' },
      { kind: 'inject', injectReason: 'sobre_aparte', amount: 100_000, voidedAt: null },
    ]
    expect(sobreAparteShown(570_000, rows)).toBe(100_000)
    expect(sobreAparteShown(570_000, [{ ...rows[0]! }])).toBe(0)
    expect(sobreAparteShown(570_000, [{ ...rows[0]!, voidedAt: null }])).toBe(570_000)
  })
})
