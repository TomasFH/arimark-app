import { describe, expect, it } from 'vitest'
import {
  adjustPrice,
  multiKgPackSize,
  planPriceAdjustment,
  type PriceAdjustment,
} from '../priceAdjust'

const up = (value: number, extra: Partial<PriceAdjustment> = {}): PriceAdjustment => ({
  direction: 'up',
  mode: 'amount',
  value,
  roundTo: 100,
  roundDir: 'up',
  ...extra,
})

describe('adjustPrice', () => {
  it('suma un monto fijo y lo deja redondo', () => {
    expect(adjustPrice(12_500, up(1_000))).toEqual({ ok: true, price: 13_500 })
  })

  it('resta un monto fijo', () => {
    expect(adjustPrice(12_500, up(500, { direction: 'down' }))).toEqual({ ok: true, price: 12_000 })
  })

  it('sube un porcentaje y redondea a $100 para arriba', () => {
    // 12.900 × 1,08 = 13.932 → 14.000
    expect(adjustPrice(12_900, up(8, { mode: 'percent' }))).toEqual({ ok: true, price: 14_000 })
  })

  it('redondea para abajo y al más cercano', () => {
    expect(adjustPrice(12_900, up(8, { mode: 'percent', roundDir: 'down' }))).toEqual({ ok: true, price: 13_900 })
    expect(adjustPrice(12_900, up(8, { mode: 'percent', roundDir: 'nearest' }))).toEqual({ ok: true, price: 13_900 })
    // 12.950 × 1,10 = 14.245 → al más cercano de 500 = 14.000
    expect(adjustPrice(12_950, up(10, { mode: 'percent', roundTo: 500, roundDir: 'nearest' }))).toEqual({ ok: true, price: 14_000 })
  })

  it('al más cercano, la mitad exacta sube', () => {
    // 1.000 + 50 = 1.050 → 1.100
    expect(adjustPrice(1_000, up(50, { roundDir: 'nearest' }))).toEqual({ ok: true, price: 1_100 })
  })

  it('sin redondear deja pesos enteros', () => {
    // 12.345 × 1,08 = 13.332,6
    expect(adjustPrice(12_345, up(8, { mode: 'percent', roundTo: 1 }))).toEqual({ ok: true, price: 13_333 })
    expect(adjustPrice(12_345, up(8, { mode: 'percent', roundTo: 1, roundDir: 'down' }))).toEqual({ ok: true, price: 13_332 })
  })

  it('no toca productos sin precio ni con precio abierto', () => {
    expect(adjustPrice(null, up(1_000))).toEqual({ ok: false, reason: 'no_price' })
    expect(adjustPrice(0, up(1_000))).toEqual({ ok: false, reason: 'open_price' })
  })

  it('nunca deja un precio en 0 o menos', () => {
    expect(adjustPrice(800, up(1_000, { direction: 'down' }))).toEqual({ ok: false, reason: 'non_positive' })
    expect(adjustPrice(800, up(100, { direction: 'down', mode: 'percent' }))).toEqual({ ok: false, reason: 'non_positive' })
    // 50 − 10 % = 45 → para abajo a $100 = 0
    expect(adjustPrice(50, up(10, { direction: 'down', mode: 'percent', roundDir: 'down' }))).toEqual({ ok: false, reason: 'non_positive' })
  })

  it('no pasa de lo que acepta la balanza', () => {
    expect(adjustPrice(99_500, up(1_000))).toEqual({ ok: false, reason: 'over_max' })
    expect(adjustPrice(99_900, up(99, { roundTo: 1 }))).toEqual({ ok: true, price: 99_999 })
  })

  it('rechaza un ajuste sin monto', () => {
    expect(() => adjustPrice(1_000, up(0))).toThrow()
    expect(() => adjustPrice(1_000, up(2.5))).toThrow()
  })
})

describe('planPriceAdjustment', () => {
  it('separa cambios, sin cambio y salteados', () => {
    const plan = planPriceAdjustment(
      [
        { id: 'a', name: 'Asado', price: 12_500 },
        { id: 'b', name: 'Pollo', price: null },
        { id: 'c', name: 'Precio abierto', price: 0 },
        { id: 'd', name: 'Bife', price: 99_500 },
        { id: 'e', name: 'Vacío', price: 1_000 },
      ],
      up(1, { mode: 'percent', roundDir: 'down' }),
    )
    expect(plan.changes).toEqual([{ id: 'a', name: 'Asado', from: 12_500, to: 12_600 }])
    expect(plan.unchanged).toEqual([{ id: 'e', name: 'Vacío' }])
    expect(plan.skipped.map(s => [s.id, s.reason])).toEqual([
      ['b', 'no_price'],
      ['c', 'open_price'],
      ['d', 'over_max'],
    ])
  })
})

describe('multiKgPackSize', () => {
  it('reconoce ofertas de varios kilos', () => {
    expect(multiKgPackSize('Picada x3kg')).toBe(3)
    expect(multiKgPackSize('Asado x2kg')).toBe(2)
    expect(multiKgPackSize('Supremas X 5 kg')).toBe(5)
  })

  it('ignora lo que no es un pack de más de un kilo', () => {
    expect(multiKgPackSize('Asado')).toBeNull()
    expect(multiKgPackSize('Bondiola c/3 u.')).toBeNull()
    expect(multiKgPackSize('Algo x1kg')).toBeNull()
  })
})
