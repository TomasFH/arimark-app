import { describe, expect, it } from 'vitest'
import { normalizeSurchargePercent, saleSurchargeAmount, surchargeLabel } from '../saleSurcharge'

describe('normalizeSurchargePercent', () => {
  it('deja enteros entre 0 y 100', () => {
    expect(normalizeSurchargePercent(10)).toBe(10)
    expect(normalizeSurchargePercent(10.6)).toBe(11)
    expect(normalizeSurchargePercent(-5)).toBe(0)
    expect(normalizeSurchargePercent(150)).toBe(100)
  })

  it('lo que no es número es 0', () => {
    expect(normalizeSurchargePercent(undefined)).toBe(0)
    expect(normalizeSurchargePercent('10')).toBe(0)
    expect(normalizeSurchargePercent(Number.NaN)).toBe(0)
  })
})

describe('saleSurchargeAmount', () => {
  it('10% de 25.000 son 2.500', () => {
    expect(saleSurchargeAmount({ itemTotal: 25000, percent: 10 })).toBe(2500)
  })

  it('redondea a pesos enteros', () => {
    expect(saleSurchargeAmount({ itemTotal: 12345, percent: 15 })).toBe(1852)
  })

  it('con seña, solo sobre lo que falta pagar', () => {
    expect(saleSurchargeAmount({ itemTotal: 30000, depositAmount: 10000, percent: 10 })).toBe(2000)
  })

  it('sin % o sin saldo no hay recargo', () => {
    expect(saleSurchargeAmount({ itemTotal: 30000, percent: 0 })).toBe(0)
    expect(saleSurchargeAmount({ itemTotal: 10000, depositAmount: 10000, percent: 10 })).toBe(0)
  })
})

describe('surchargeLabel', () => {
  it('arma la marca corta', () => {
    expect(surchargeLabel(12)).toBe('recargo 12%')
  })
})
