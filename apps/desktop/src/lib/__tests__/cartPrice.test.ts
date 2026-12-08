import { describe, expect, it } from 'vitest'
import { cartItemPriceCheck, cartItemPriceOrigin } from '../cartPrice'

const products = [{ id: 'vacio', price: 10000 }, { id: 'varios', price: 0 }, { id: 'huevo', price: 500 }]

describe('cartItemPriceCheck', () => {
  it('a precio de lista no marca', () => {
    expect(cartItemPriceCheck({ productId: 'vacio', unit: 'kg', weightKg: 1.5, subtotal: 15000, unitPrice: 10000 }, products)).toBeNull()
  })

  it('un kilo escrito a mano se marca con lista y cobrado', () => {
    expect(cartItemPriceCheck({ productId: 'vacio', unit: 'kg', weightKg: 1.5, subtotal: 13500, unitPrice: 9000 }, products))
      .toEqual({ flag: 'changed', listPrice: 10000, charged: 9000 })
  })

  it('un producto sin precio de lista queda como precio libre', () => {
    expect(cartItemPriceCheck({ productId: 'varios', unit: 'kg', weightKg: 1, subtotal: 7000, unitPrice: 7000 }, products))
      .toMatchObject({ flag: 'no_list', listPrice: null })
  })

  it('un ticket por unidad que no cierra se marca', () => {
    expect(cartItemPriceCheck({ productId: 'huevo', unit: 'unit', weightKg: 3, subtotal: 1200, unitPrice: 500 }, products))
      .toMatchObject({ flag: 'changed', charged: 400 })
  })
})

describe('cartItemPriceOrigin', () => {
  it('pedido, escrito o ticket', () => {
    expect(cartItemPriceOrigin({ localId: 'order-1', manualEntry: true })).toBe('order')
    expect(cartItemPriceOrigin({ localId: 'tmp-1', manualEntry: true })).toBe('typed')
    expect(cartItemPriceOrigin({ localId: 'tmp-1', manualEntry: false, typedPrice: true })).toBe('typed')
    expect(cartItemPriceOrigin({ localId: 'tmp-1', manualEntry: false })).toBe('ticket')
  })
})
