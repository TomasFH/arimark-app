/**
 * Tests de buildItemFromBarcode (módulo barcodeItem.ts).
 */

import { describe, it, expect } from 'vitest'
import { ean13CheckDigit } from '@carniceria/shared'
import { buildItemFromBarcode, applySpecialUnitPrice, assignCatalogProduct, linkSaleCut, readScaleTicket, resolveScannedItem, valeLineFromBarcode, valeLineFromTypedPrice } from '../barcodeItem'
import type { ProductRow } from '../../types/hw-api'

const kgProduct: ProductRow = {
  id: 'prod-1',
  pluNumber: 5,
  name: 'Vacío',
  category: 'beef_cut',
  unit: 'kg',
  price: 21000,
}

const unitProduct: ProductRow = {
  id: 'prod-2',
  pluNumber: 1,
  name: 'Huevos x30',
  category: 'other',
  unit: 'unit',
  price: 6000,
}

describe('buildItemFromBarcode — producto por kg', () => {
  it('calcula el peso correcto a partir del precio total', () => {
    const item = buildItemFromBarcode(5, 17535, kgProduct)
    expect(item.weightKg).toBeCloseTo(0.835, 2)
    expect(item.unitPrice).toBe(21000)
    expect(item.subtotal).toBe(17535)
    expect(item.unit).toBe('kg')
    expect(item.priceDiscrepancy).toBeUndefined()
    expect(item.manualEntry).toBe(false)
  })

  it('trunca los centavos del ticket y calcula el kilo con el importe completo', () => {
    const item = buildItemFromBarcode(5, 10537.5, kgProduct)
    expect(item.subtotal).toBe(10537)
    expect(item.weightKg).toBeCloseTo(10537.5 / kgProduct.price!, 6)
  })

  it('usa el productName del catálogo', () => {
    const item = buildItemFromBarcode(5, 17535, kgProduct)
    expect(item.productName).toBe('Vacío')
  })

  it('entra con el precio del ticket si no hay producto en catálogo', () => {
    const item = buildItemFromBarcode(99, 10000, undefined)
    expect(item.productName).toBe('PLU 99')
    expect(item.productId).toBeNull()
    expect(item.weightKg).toBe(1)
    expect(item.unitPrice).toBe(10000)
    expect(item.subtotal).toBe(10000)
  })
})

describe('buildItemFromBarcode — producto por unidad', () => {
  it('calcula cantidad entera correctamente (sin discrepancia)', () => {
    const item = buildItemFromBarcode(1, 6000, unitProduct)
    expect(item.weightKg).toBe(1)
    expect(item.priceDiscrepancy).toBe(false)
  })

  it('detecta discrepancia cuando el precio no coincide con unidades enteras', () => {
    // 7000 / 6000 = 1.166… → no es entero → priceDiscrepancy
    const item = buildItemFromBarcode(1, 7000, unitProduct)
    expect(item.priceDiscrepancy).toBe(true)
  })

  it('calcula múltiples unidades (2 huevos = 12000)', () => {
    const item = buildItemFromBarcode(1, 12000, unitProduct)
    expect(item.weightKg).toBe(2)
    expect(item.priceDiscrepancy).toBe(false)
  })
})

describe('applySpecialUnitPrice', () => {
  it('recalcula subtotal conservando el peso', () => {
    const item = buildItemFromBarcode(5, 17535, kgProduct)
    const priced = applySpecialUnitPrice(item, 18000)
    expect(priced.weightKg).toBeCloseTo(item.weightKg, 5)
    expect(priced.unitPrice).toBe(18000)
    expect(priced.subtotal).toBe(Math.round(item.weightKg * 18000))
    expect(priced.priceDiscrepancy).toBe(true)
  })

  it('no cambia si no hay precio especial', () => {
    const item = buildItemFromBarcode(5, 17535, kgProduct)
    expect(applySpecialUnitPrice(item, undefined)).toEqual(item)
    expect(applySpecialUnitPrice(item, 0)).toEqual(item)
  })
})

describe('assignCatalogProduct', () => {
  const ticket = buildItemFromBarcode(99, 17535, undefined)

  it('deriva el peso si el precio de lista cierra con el ticket', () => {
    const assigned = assignCatalogProduct(ticket, kgProduct)
    expect(assigned.productId).toBe(kgProduct.id)
    expect(assigned.productName).toBe('Vacío')
    expect(assigned.subtotal).toBe(17535)
    expect(assigned.unitPrice).toBe(21000)
    expect(assigned.weightKg).toBeCloseTo(17535 / 21000, 5)
    expect(assigned.priceDiscrepancy).toBeUndefined()
  })

  it('deja precio especial si el total no coincide con unidades de lista', () => {
    const assigned = assignCatalogProduct(
      buildItemFromBarcode(99, 7000, undefined),
      unitProduct,
    )
    expect(assigned.productId).toBe(unitProduct.id)
    expect(assigned.subtotal).toBe(7000)
    expect(assigned.priceDiscrepancy).toBe(true)
    expect(assigned.unitPrice).not.toBe(unitProduct.price)
  })

  it('usa el precio del ticket cuando el producto no tiene precio de lista', () => {
    const otros: ProductRow = {
      id: 'prod-otros',
      pluNumber: 999,
      name: 'Otros',
      category: 'other',
      unit: 'kg',
      price: null,
    }
    const assigned = assignCatalogProduct(ticket, otros)
    expect(assigned.productId).toBe('prod-otros')
    expect(assigned.productName).toBe('Otros')
    expect(assigned.pluNumber).toBe(999)
    expect(assigned.subtotal).toBe(17535)
    expect(assigned.unitPrice).toBe(17535)
    expect(assigned.priceDiscrepancy).toBe(true)
  })
})

const abierto: ProductRow = {
  id: 'prod-abierto',
  pluNumber: 998,
  name: 'Prueba',
  category: 'beef_cut',
  unit: 'kg',
  price: 0,
}

const unidadAbierta: ProductRow = {
  ...unitProduct,
  id: 'prod-u0',
  pluNumber: 950,
  name: 'Confirmación',
  price: 0,
}

describe('linkSaleCut', () => {
  it('cambia el corte y deja el kilo del precio tipeado', () => {
    const item = buildItemFromBarcode(998, 25100, abierto, 20000)
    const linked = linkSaleCut(item, kgProduct)
    expect(linked.productId).toBe(kgProduct.id)
    expect(linked.productName).toBe('Vacío')
    expect(linked.pluNumber).toBe(998)
    expect(linked.unitPrice).toBe(20000)
    expect(linked.weightKg).toBeCloseTo(25100 / 20000, 5)
    expect(linked.subtotal).toBe(25100)
  })
})

describe('resolveScannedItem — precio abierto', () => {
  it('no arma la línea si la lista está en 0 y no hay precio de cliente', () => {
    const resolved = resolveScannedItem(998, 10000, abierto)
    expect(resolved.status).toBe('needsPrice')
    if (resolved.status !== 'needsPrice') return
    expect(resolved.request.totalARS).toBe(10000)
    expect(resolved.request.product.id).toBe(abierto.id)
  })

  it('divide por el precio de cliente cuando la lista está en 0', () => {
    const resolved = resolveScannedItem(998, 10000, abierto, 20000)
    expect(resolved.status).toBe('ready')
    if (resolved.status !== 'ready') return
    expect(resolved.item.weightKg).toBeCloseTo(0.5, 5)
    expect(resolved.item.unitPrice).toBe(20000)
    expect(resolved.item.subtotal).toBe(10000)
    expect(resolved.item.productId).toBe(abierto.id)
  })

  it('con lista mayor a 0 sigue dividiendo por la lista', () => {
    const resolved = resolveScannedItem(5, 17535, kgProduct, 18000)
    expect(resolved.status).toBe('ready')
    if (resolved.status !== 'ready') return
    expect(resolved.item.unitPrice).toBe(21000)
    expect(resolved.item.weightKg).toBeCloseTo(17535 / 21000, 5)
    expect(resolved.item.subtotal).toBe(17535)
  })

  it('el precio tipeado usa el mismo redondeo por unidad que la lista', () => {
    const fromList = buildItemFromBarcode(1, 7000, unitProduct)
    const typed = buildItemFromBarcode(950, 7000, unidadAbierta, unitProduct.price ?? 0)
    expect(typed.weightKg).toBe(fromList.weightKg)
    expect(typed.priceDiscrepancy).toBe(fromList.priceDiscrepancy)
    expect(typed.unitPrice).toBe(unitProduct.price)
    expect(typed.subtotal).toBe(7000)
  })

  it('el kilo tipeado conserva el importe del ticket', () => {
    const item = buildItemFromBarcode(998, 10000, abierto, 18000)
    expect(item.weightKg).toBeCloseTo(10000 / 18000, 5)
    expect(item.unitPrice).toBe(18000)
    expect(item.subtotal).toBe(10000)
    expect(item.priceDiscrepancy).toBeUndefined()
  })
})

describe('valeLineFromBarcode', () => {
  it('agrega el producto del ticket a la lista del vale', () => {
    const line = valeLineFromBarcode(kretzBarcode(5, 17535), [kgProduct])
    expect(line.ok).toBe(true)
    if (!line.ok) return
    expect(line.product.id).toBe(kgProduct.id)
    expect(line.priceText).toBe('21.000')
    expect(line.quantityText).toContain('0,835')
  })

  it('no arma línea si el PLU no está en el catálogo', () => {
    const line = valeLineFromBarcode('2009910000009', [kgProduct])
    expect(line).toEqual({ ok: false, error: 'PLU 99 no está en el catálogo.' })
  })

  it('pide precio si el PLU está en 0', () => {
    const line = valeLineFromBarcode(kretzBarcode(998, 10000), [abierto])
    expect(line.ok).toBe(false)
    if (line.ok || !('needsPrice' in line)) return
    expect(line.needsPrice.product.pluNumber).toBe(998)
    expect(line.needsPrice.totalARS).toBe(10000)
  })
})

describe('valeLineFromTypedPrice', () => {
  it('guarda el kilo como importe ÷ precio y el subtotal del ticket', () => {
    const line = valeLineFromTypedPrice(abierto, 10000, 20000)
    expect(line.ok).toBe(true)
    if (!line.ok) return
    expect(line.priceText).toBe('20.000')
    expect(line.quantityText).toContain('0,5')
    expect(line.subtotal).toBe(10000)
  })

  it('redondea unidades igual que un precio de lista', () => {
    const fromList = valeLineFromBarcode(kretzBarcode(1, 7000), [unitProduct])
    const typed = valeLineFromTypedPrice(unidadAbierta, 7000, 6000)
    expect(fromList.ok).toBe(true)
    expect(typed.ok).toBe(true)
    if (!fromList.ok || !typed.ok) return
    expect(typed.quantityText).toBe(fromList.quantityText)
    expect(typed.subtotal).toBe(7000)
  })
})

/** Ticket Kretz: 20 + PLU (3) + importe en pesos enteros (7) + control. */
function kretzBarcode(plu: number, pesos: number): string {
  const body = `20${String(plu).padStart(3, '0')}${String(pesos).padStart(7, '0')}`
  return body + String(ean13CheckDigit(body))
}

/** Etiqueta Systel: prefijo + PLU (4) + importe en pesos enteros (6) + control. */
function systelLabel(prefix: '21' | '22' | '23', plu: number, pesos: number): string {
  const body = `${prefix}${String(plu).padStart(4, '0')}${String(pesos).padStart(6, '0')}`
  return body + String(ean13CheckDigit(body))
}

describe('readScaleTicket', () => {
  it('20 es Kretz: PLU de 3 e importe en pesos enteros', () => {
    // Etiqueta real del 8/12/2026: Asado, 2,125 kg x $20.001 = $42.502,1 -> 0042502.
    expect(readScaleTicket('2000100425022')).toEqual({ pluNumber: 1, totalARS: 42502, brand: 'kretz' })
  })

  it('23 es Systel pesable: PLU de 4 e importe en pesos', () => {
    expect(readScaleTicket(systelLabel('23', 999, 7500))).toEqual({ pluNumber: 999, totalARS: 7500, brand: 'systel' })
  })

  it('21 es Systel unitario', () => {
    expect(readScaleTicket(systelLabel('21', 1, 12000))).toEqual({ pluNumber: 1, totalARS: 12000, brand: 'systel' })
  })

  it('22 es la suma de la Systel y no se cobra', () => {
    expect(readScaleTicket(systelLabel('22', 5, 21000))).toBeNull()
  })

  it('el total del ticket Kretz (PLU 999) no se cobra', () => {
    // Totales reales del 8/12: $193.409,60 y $378.397,30.
    expect(readScaleTicket('2099901934093')).toBeNull()
    expect(readScaleTicket('2099903783972')).toBeNull()
  })

  it('el PLU 999 de la Systel sí se cobra: la regla es solo para el 20', () => {
    expect(readScaleTicket(systelLabel('23', 999, 7500))).toEqual({ pluNumber: 999, totalARS: 7500, brand: 'systel' })
  })

  it('un código que no es de balanza no se cobra', () => {
    expect(readScaleTicket('7790001000004')).toBeNull()
  })
})

describe('ticket Systel en la caja', () => {
  it('cobra la etiqueta real impresa el 8/12: PLU 999, $1.650, 0,110 kg', () => {
    const prueba: ProductRow = { ...kgProduct, id: 'p999', pluNumber: 999, name: 'Prueba', price: 15000 }
    const ticket = readScaleTicket('2309990016502')
    expect(ticket).toEqual({ pluNumber: 999, totalARS: 1650, brand: 'systel' })
    const resolved = resolveScannedItem(ticket!.pluNumber, ticket!.totalARS, prueba)
    expect(resolved.status).toBe('ready')
    if (resolved.status !== 'ready') return
    expect(resolved.item.subtotal).toBe(1650)
    expect(resolved.item.weightKg).toBeCloseTo(0.11, 3)
    expect(resolved.item.unitPrice).toBe(15000)
  })

  it('cobra la etiqueta real por unidad del 8/12: PLU 997, 1 unidad, $1.000', () => {
    const unidad: ProductRow = { ...unitProduct, id: 'p997', pluNumber: 997, name: 'Prueba unidad', price: 1000 }
    const ticket = readScaleTicket('2109970010007')
    expect(ticket).toEqual({ pluNumber: 997, totalARS: 1000, brand: 'systel' })
    const resolved = resolveScannedItem(ticket!.pluNumber, ticket!.totalARS, unidad)
    expect(resolved.status === 'ready' && resolved.item).toMatchObject({ weightKg: 1, subtotal: 1000, unitPrice: 1000 })
  })

  it('la etiqueta real con 20 se lee como Kretz y daría un precio equivocado', () => {
    // Por esto la Systel tiene que imprimir 23: leída como Kretz (PLU de 3 e
    // importe de 7) sale producto 99 a $9.031.050, en vez del PLU 999 a $31.050.
    expect(readScaleTicket('2009990310500')).toEqual({ pluNumber: 99, totalARS: 9031050, brand: 'kretz' })
  })

  it('el ticket de suma real (22) no se cobra', () => {
    expect(readScaleTicket('2201000310504')).toBeNull()
  })

  it('un pesable saca los kilos del importe y el precio de lista', () => {
    const ticket = readScaleTicket(systelLabel('23', 5, 10500))!
    const resolved = resolveScannedItem(ticket.pluNumber, ticket.totalARS, kgProduct)
    expect(resolved.status).toBe('ready')
    if (resolved.status !== 'ready') return
    expect(resolved.item.productName).toBe('Vacío')
    expect(resolved.item.weightKg).toBeCloseTo(0.5, 3)
    expect(resolved.item.subtotal).toBe(10500)
  })

  it('un unitario cuenta las unidades', () => {
    const ticket = readScaleTicket(systelLabel('21', 1, 12000))!
    const resolved = resolveScannedItem(ticket.pluNumber, ticket.totalARS, unitProduct)
    expect(resolved.status === 'ready' && resolved.item.weightKg).toBe(2)
  })

  it('con lista en 0 pide el precio de esa venta', () => {
    const abierto: ProductRow = { ...kgProduct, id: 'open', pluNumber: 998, price: 0 }
    const ticket = readScaleTicket(systelLabel('23', 998, 10000))!
    expect(resolveScannedItem(ticket.pluNumber, ticket.totalARS, abierto)).toEqual({
      status: 'needsPrice',
      request: { product: abierto, totalARS: 10000 },
    })
  })

  it('arma la línea del vale', () => {
    expect(valeLineFromBarcode(systelLabel('23', 5, 10500), [kgProduct])).toMatchObject({
      ok: true,
      subtotal: 10500,
    })
  })

  it('el vale no acepta la suma de la Systel', () => {
    expect(valeLineFromBarcode(systelLabel('22', 5, 10500), [kgProduct])).toEqual({
      ok: false,
      error: 'Código inválido.',
    })
  })
})
