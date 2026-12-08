import { describe, expect, it } from 'vitest'
import { ean13CheckDigit, parseKretzBarcode } from '../kretzBarcode'
import { parseSystelBarcode } from '../systelBarcode'

/** Etiqueta Systel: prefijo + código de PLU (4) + importe en pesos (6) + control. */
function systelLabel(prefix: string, plu: number, pesos: number): string {
  const body = `${prefix}${String(plu).padStart(4, '0')}${String(pesos).padStart(6, '0')}`
  return body + String(ean13CheckDigit(body))
}

describe('ean13CheckDigit', () => {
  it('da el control de los tickets Kretz reales', () => {
    expect(ean13CheckDigit('200010600000')).toBe(1)
    expect(ean13CheckDigit('200051753500')).toBe(0)
  })

  it('rechaza lo que no son 12 dígitos', () => {
    expect(() => ean13CheckDigit('2000106')).toThrow()
    expect(() => ean13CheckDigit('20001060000A')).toThrow()
  })
})

describe('parseSystelBarcode', () => {
  it('23 es pesable: PLU de 4 e importe en pesos enteros', () => {
    // PLU 999 de la prueba: $15.000/kg × 0,500 kg = $7.500
    expect(parseSystelBarcode(systelLabel('23', 999, 7500))).toEqual({
      pluNumber: 999,
      totalPesos: 7500,
      saleType: 'weighed',
    })
  })

  it('lee la etiqueta real impresa el 8/12 (PLU 999, 0,110 kg a $15.000)', () => {
    expect(parseSystelBarcode('2309990016502')).toEqual({
      pluNumber: 999,
      totalPesos: 1650,
      saleType: 'weighed',
    })
  })

  it('lee la etiqueta real por unidad del 8/12 (PLU 997, 1 unidad a $1.000)', () => {
    expect(parseSystelBarcode('2109970010007')).toEqual({
      pluNumber: 997,
      totalPesos: 1000,
      saleType: 'unit',
    })
  })

  it('la etiqueta real con el pesable todavía en 20 no es Systel', () => {
    expect(parseSystelBarcode('2009990310500')).toBeNull()
  })

  it('el ticket de suma real (22) no se cobra', () => {
    expect(parseSystelBarcode('2201000310504')).toBeNull()
  })

  it('21 es unitario', () => {
    expect(parseSystelBarcode(systelLabel('21', 7, 12000))).toEqual({
      pluNumber: 7,
      totalPesos: 12000,
      saleType: 'unit',
    })
  })

  it('lee hasta $999.999 y PLU 9999', () => {
    expect(parseSystelBarcode(systelLabel('23', 9999, 999_999))).toMatchObject({
      pluNumber: 9999,
      totalPesos: 999_999,
    })
  })

  it('tolera lo que la lectora mande además de los dígitos', () => {
    expect(parseSystelBarcode(` ${systelLabel('23', 5, 21000)}\n`)?.pluNumber).toBe(5)
  })

  it('22 es la suma del ticket y no se cobra', () => {
    expect(parseSystelBarcode(systelLabel('22', 5, 21000))).toBeNull()
  })

  it('20 es de la Kretz, no de la Systel', () => {
    const kretz = '2000517535000'
    expect(parseSystelBarcode(kretz)).toBeNull()
    expect(parseKretzBarcode(kretz)).not.toBeNull()
  })

  it('una etiqueta Systel no se lee como Kretz', () => {
    expect(parseKretzBarcode(systelLabel('23', 999, 7500))).toBeNull()
  })

  it('rechaza control incorrecto o largo distinto de 13', () => {
    const label = systelLabel('23', 999, 7500)
    const wrongCheck = label.slice(0, 12) + String((Number(label[12]) + 1) % 10)
    expect(parseSystelBarcode(wrongCheck)).toBeNull()
    expect(parseSystelBarcode(label.slice(0, 12))).toBeNull()
    expect(parseSystelBarcode(`${label}0`)).toBeNull()
  })
})
