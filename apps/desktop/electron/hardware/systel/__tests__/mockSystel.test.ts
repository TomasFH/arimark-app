import { describe, expect, it } from 'vitest'
import { FIELD_SIGNATURE, SystelMockDriver } from '../__mocks__/mockSystel'
import { SystelCodecError } from '../frame'
import type { ScalePlu } from '../../scaleDriver'

const vacio: ScalePlu = { pluNumber: 5, name: 'VACIO', price: 21000, pluCode: 5, saleType: 'weighed' }

describe('SystelMockDriver', () => {
  it('devuelve la firma vista en campo', async () => {
    expect(await new SystelMockDriver().leerFirma()).toEqual(FIELD_SIGNATURE)
  })

  it('un PLU que no se escribió no existe', async () => {
    expect(await new SystelMockDriver().leerPlu(5)).toBeNull()
  })

  it('lee lo mismo que escribió, pasando por F61 y F62', async () => {
    const scale = new SystelMockDriver()
    await scale.escribirPlu(vacio)
    expect(await scale.leerPlu(5)).toEqual(vacio)
  })

  it('escribir otra vez el mismo número lo pisa', async () => {
    const scale = new SystelMockDriver()
    await scale.escribirPlu(vacio)
    await scale.escribirPlu({ ...vacio, price: 23000 })
    expect((await scale.leerPlu(5))?.price).toBe(23000)
  })

  it('no escribe si la balanza tiene precios con decimales', async () => {
    const scale = new SystelMockDriver({ signature: { ...FIELD_SIGNATURE, priceDecimals: 2 } })
    await expect(scale.escribirPlu(vacio)).rejects.toThrow(SystelCodecError)
    expect(await scale.leerPlu(5)).toBeNull()
  })

  it('no escribe con otro protocolo', async () => {
    const scale = new SystelMockDriver({ signature: { ...FIELD_SIGNATURE, protocol: '0070' } })
    await expect(scale.escribirPlu(vacio)).rejects.toThrow(SystelCodecError)
  })

  it('no escribe un PLU por encima de la capacidad de la balanza', async () => {
    const scale = new SystelMockDriver({ signature: { ...FIELD_SIGNATURE, maxPlus: 10 } })
    await expect(scale.escribirPlu({ ...vacio, pluNumber: 11 })).rejects.toThrow(SystelCodecError)
  })

  it('no escribe un precio que no entra en 6 dígitos', async () => {
    const scale = new SystelMockDriver()
    await expect(scale.escribirPlu({ ...vacio, price: 1_000_000 })).rejects.toThrow(SystelCodecError)
  })
})
