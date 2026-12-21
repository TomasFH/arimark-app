import { describe, it, expect, beforeEach } from 'vitest'
import { heldCartTotal, heldSince, loadHeldCarts, saveHeldCarts, type HeldCart } from '../heldCarts'

const cart = (id: string): HeldCart => ({
  id,
  heldAt: '2026-12-21T12:00:00.000Z',
  ticketTotals: [],
  items: [{
    localId: `tmp-${id}`, pluNumber: 5, productId: 'p-5', productName: 'Vacío', unit: 'kg',
    weightKg: 1, unitPrice: 21000, subtotal: 21000, manualEntry: false,
  }],
})

describe('heldCarts', () => {
  beforeEach(() => localStorage.clear())

  it('guarda por local y se vuelve a leer', () => {
    saveHeldCarts('s1', [cart('a'), cart('b')])
    expect(loadHeldCarts('s1').map(c => c.id)).toEqual(['a', 'b'])
    expect(loadHeldCarts('s2')).toEqual([])
    expect(heldCartTotal(loadHeldCarts('s1')[0])).toBe(21000)
  })

  it('nunca devuelve más de dos ni guardados rotos', () => {
    localStorage.setItem('held-carts:s1', JSON.stringify([{ id: 'x' }, cart('a'), cart('b'), cart('c')]))
    expect(loadHeldCarts('s1').map(c => c.id)).toEqual(['a', 'b'])
    localStorage.setItem('held-carts:s1', '{no es json')
    expect(loadHeldCarts('s1')).toEqual([])
  })

  it('dice hace cuánto', () => {
    const at = '2026-12-21T12:00:00.000Z'
    const after = (min: number) => heldSince(at, Date.parse(at) + min * 60_000)
    expect(after(0)).toBe('recién')
    expect(after(5)).toBe('hace 5 min')
    expect(after(125)).toBe('hace 2 h')
    expect(after(60 * 24)).toBe('hace 1 día')
  })
})
