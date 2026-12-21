import { describe, expect, it } from 'vitest'
import { digitalCashCreditedText, digitalCashSurcharge } from '../digitalCashSurcharge'

const money = (v: number) => `$${v}`

describe('digitalCashSurcharge', () => {
  it('deja $100.000 con 5%: acredita $95.000 y el recargo es $5.000', () => {
    expect(digitalCashSurcharge(100_000, 5)).toEqual({ percent: 5, surcharge: 5_000, credited: 95_000 })
  })

  it('redondea el recargo a pesos enteros y lo acreditado completa el efectivo', () => {
    const r = digitalCashSurcharge(33_333, 5)
    expect(r.surcharge).toBe(1_667)
    expect(r.credited).toBe(31_666)
    expect(r.credited + r.surcharge).toBe(33_333)
  })

  it('sin % o con 0% se acredita todo', () => {
    expect(digitalCashSurcharge(50_000, 0)).toEqual({ percent: 0, surcharge: 0, credited: 50_000 })
    expect(digitalCashSurcharge(50_000, undefined)).toEqual({ percent: 0, surcharge: 0, credited: 50_000 })
  })

  it('el % se limita a 0–100 y se redondea a entero', () => {
    expect(digitalCashSurcharge(1_000, 150).percent).toBe(100)
    expect(digitalCashSurcharge(1_000, -3).percent).toBe(0)
    expect(digitalCashSurcharge(1_000, 4.6).surcharge).toBe(50)
  })
})

describe('digitalCashCreditedText', () => {
  it('muestra lo acreditado y el recargo', () => {
    expect(digitalCashCreditedText(100_000, 5_000, 5, money)).toBe('acreditado $95000 · recargo $5000 (5%)')
  })

  it('ingresos viejos o sin recargo no agregan nada', () => {
    expect(digitalCashCreditedText(100_000, null, null, money)).toBeNull()
    expect(digitalCashCreditedText(100_000, 0, 0, money)).toBeNull()
  })
})
