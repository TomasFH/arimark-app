import { describe, expect, it } from 'vitest'
import { findSystelNameCollisions, isSystelName, normalizeSystelName } from '../systelName'

describe('normalizeSystelName', () => {
  it('pasa a mayúsculas y saca tildes', () => {
    expect(normalizeSystelName('Vacío')).toBe('VACIO')
    expect(normalizeSystelName('Lomo de güemes')).toBe('LOMO DE GUEMES')
  })

  it('cambia la ñ por N', () => {
    expect(normalizeSystelName('Riñón')).toBe('RINON')
    expect(normalizeSystelName('ÑANDÚ')).toBe('NANDU')
  })

  it('corta a 18 sin dejar espacios al final', () => {
    expect(normalizeSystelName('Matambre de cerdo especial')).toBe('MATAMBRE DE CERDO')
    expect(normalizeSystelName('Bife ancho con hueso x kg')).toHaveLength(18)
  })

  it('cambia signos raros por espacio y junta espacios', () => {
    expect(normalizeSystelName('  Pollo  "entero"  ')).toBe('POLLO ENTERO')
    expect(normalizeSystelName('Huevos x 1/2 doc.')).toBe('HUEVOS X 1/2 DOC.')
  })

  it('devuelve vacío si no queda nada usable', () => {
    expect(normalizeSystelName('¿¡!?')).toBe('')
  })
})

describe('isSystelName', () => {
  it('acepta un nombre ya normalizado', () => {
    expect(isSystelName('PRUEBA BALANZA 001')).toBe(true)
  })

  it('rechaza vacío, largo, minúsculas o espacios en los bordes', () => {
    expect(isSystelName('')).toBe(false)
    expect(isSystelName('NOMBRE DEMASIADO LARGO')).toBe(false)
    expect(isSystelName('Vacio')).toBe(false)
    expect(isSystelName(' VACIO')).toBe(false)
  })
})

describe('findSystelNameCollisions', () => {
  it('agrupa los productos que quedan con el mismo nombre', () => {
    const items = [
      { id: 'a', name: 'Riñón' },
      { id: 'b', name: 'RINON' },
      { id: 'c', name: 'Vacío' },
      { id: 'd', name: 'Matambre de cerdo especial' },
      { id: 'e', name: 'Matambre de cerdo común' },
    ]
    expect(findSystelNameCollisions(items)).toEqual([
      { systelName: 'RINON', items: [items[0], items[1]] },
      { systelName: 'MATAMBRE DE CERDO', items: [items[3], items[4]] },
    ])
  })

  it('sin repetidos devuelve una lista vacía', () => {
    expect(findSystelNameCollisions([{ name: 'Vacío' }, { name: 'Asado' }])).toEqual([])
  })
})
