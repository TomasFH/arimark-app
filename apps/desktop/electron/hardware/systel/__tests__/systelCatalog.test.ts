import { describe, it, expect } from 'vitest'
import { planSystelCatalog, type SystelCatalogItem } from '../systelCatalog'

const item = (pluNumber: number, name: string, price: number | null, unit: 'kg' | 'unit' = 'kg'): SystelCatalogItem =>
  ({ pluNumber, name, price, unit })

describe('planSystelCatalog', () => {
  it('arma cada PLU con nombre a 18, precio en pesos y P o U', () => {
    const plan = planSystelCatalog([
      item(1, 'Asado de novillo', 18_000),
      item(50, 'Hamburguesas caseras x4', 2_500, 'unit'),
      item(999, 'Otros', 0),
    ])
    expect(plan.sendable.map(s => s.plu)).toEqual([
      { pluNumber: 1, name: 'ASADO DE NOVILLO', price: 18_000, pluCode: 1, saleType: 'weighed' },
      { pluNumber: 50, name: 'HAMBURGUESAS CASER', price: 2_500, pluCode: 50, saleType: 'unit' },
      // $0 se manda, como en la Kretz: el importe se escribe a mano.
      { pluNumber: 999, name: 'OTROS', price: 0, pluCode: 999, saleType: 'weighed' },
    ])
    expect(plan.sendable[1]!.catalogName).toBe('Hamburguesas caseras x4')
    expect(plan.skipped).toEqual([])
    expect(plan.collisions).toEqual([])
  })

  it('omite los que no tienen precio, los que no entran y los nombres sin letras', () => {
    const plan = planSystelCatalog([
      item(2, 'Sin precio', null),
      item(3, 'Carísimo', 1_000_000),
      item(4, '¿?¡!', 100),
      item(5, 'Tope', 999_999),
    ])
    expect(plan.skipped).toEqual([
      { pluNumber: 2, name: 'Sin precio', reason: 'no_price' },
      { pluNumber: 3, name: 'Carísimo', reason: 'price_too_high' },
      { pluNumber: 4, name: '¿?¡!', reason: 'bad_name' },
    ])
    expect(plan.sendable.map(s => s.plu.pluNumber)).toEqual([5])
  })

  it('omite un PLU fuera de rango', () => {
    expect(planSystelCatalog([item(0, 'Cero', 10), item(100_000, 'Enorme', 10)]).skipped.map(s => s.reason))
      .toEqual(['bad_plu', 'bad_plu'])
  })

  it('avisa qué productos quedan con el mismo nombre en la balanza', () => {
    const plan = planSystelCatalog([
      item(10, 'Matambre de cerdo especial', 9_000),
      item(11, 'Matambre de cerdo común', 8_000),
      item(12, 'Vacío', 15_000),
      // Sin precio no se manda: no cuenta como repetido.
      item(13, 'Matambre de cerdo xx', null),
    ])
    expect(plan.collisions).toEqual([
      {
        systelName: 'MATAMBRE DE CERDO',
        products: [
          { pluNumber: 10, name: 'Matambre de cerdo especial' },
          { pluNumber: 11, name: 'Matambre de cerdo común' },
        ],
      },
    ])
  })
})
