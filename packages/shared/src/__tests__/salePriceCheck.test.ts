import { describe, expect, it } from 'vitest'
import { chargedUnitPrice, countPriceChangedSales, salePriceFlag } from '../salePriceCheck'

describe('salePriceFlag', () => {
  it('a precio de lista no marca nada, aunque el ticket tenga centavos', () => {
    expect(salePriceFlag(10000, 1.5, 15000)).toBeNull()
    expect(salePriceFlag(9990, 1.0537, 10526)).toBeNull()
    expect(salePriceFlag(500, 3, 1500)).toBeNull()
  })

  it('un precio distinto a la lista se marca', () => {
    expect(salePriceFlag(10000, 1.5, 13500)).toBe('changed')
    expect(salePriceFlag(500, 3, 1200)).toBe('changed')
  })

  it('sin precio de lista queda como precio libre', () => {
    expect(salePriceFlag(null, 1, 5000)).toBe('no_list')
    expect(salePriceFlag(0, 1, 5000)).toBe('no_list')
  })
})

describe('chargedUnitPrice y countPriceChangedSales', () => {
  it('saca el precio cobrado por unidad y cuenta ventas, no productos', () => {
    expect(chargedUnitPrice(1.5, 13500, 10000)).toBe(9000)
    expect(countPriceChangedSales([
      { items: [{ priceFlag: 'changed' }, { priceFlag: 'changed' }] },
      { items: [{ priceFlag: null }] },
      { items: [{ priceFlag: 'no_list' }] },
      { items: [{}] },
    ])).toBe(2)
  })
})
