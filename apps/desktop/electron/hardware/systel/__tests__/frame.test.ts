import { describe, expect, it } from 'vitest'
import {
  buildF61Data,
  buildF62Request,
  buildFrame,
  canWritePlus,
  diffSystelPlu,
  F61_DATA_LENGTH,
  F61_OFFSETS,
  F62_DATA_LENGTH,
  parseControlResponse,
  parseF62Data,
  parseSignature,
  readFrame,
  scalePluFromSystelFields,
  SystelCodecError,
  systelFieldsFromScalePlu,
  xorChecksum,
  type SystelPluFields,
} from '../frame'

/** El PLU 999 de la prueba del 28/11, con otro nombre de 18. */
const fieldPlu: SystelPluFields = {
  pluNumber: 999,
  name: 'PRUEBA BALANZA 001',
  price1: 15000,
  price2: 15000,
  pluCode: 999,
  sector: 2,
  expiryDays: 0,
  saleType: 'P',
  tareGrams: 0,
  eanType: 0,
  eanFormat: '20PPPPIIIIII',
}

/** La misma trama escrita a mano, campo por campo (155). */
const fieldPluData = [
  '0999',
  'PRUEBA BALANZA 001',
  '015000',
  '015000',
  '00999',
  '02',
  '0000',
  'P',
  '0000',
  '0000',
  'N',
  '0'.repeat(30),
  '0'.repeat(32),
  '0000', '0000', '0000',
  '0'.repeat(12),
  '0',
  '20PPPPIIIIII',
  'N',
].join('')

function asF62(f61: string, management = '1'): string {
  return `${f61.slice(0, 4)}${management}${f61.slice(4)}`
}

describe('trama', () => {
  it('arma la firma (F2) a dirección 0 como el ejemplo del protocolo', () => {
    expect([...buildFrame(0, 2)]).toEqual([0x00, 0x02, 0x02])
  })

  it('arma la lectura del PLU 1 (F62) con 4 dígitos, como pide el PDF V6.0 (7 bytes)', () => {
    // El ejemplo de 6 dígitos del documento de campo es del layout V6.2/V7.
    expect(buildFrame(0, 62, buildF62Request(1)).toString('hex')).toBe('003e303030313f')
  })

  it('el XOR es de dirección, función y datos', () => {
    const frame = buildFrame(20, 61, 'AB')
    expect(frame[frame.length - 1]).toBe(xorChecksum(Buffer.from([20, 61, 0x41, 0x42])))
  })

  it('rechaza dirección o función que no entran en un byte', () => {
    expect(() => buildFrame(256, 2)).toThrow(SystelCodecError)
    expect(() => buildFrame(0, -1)).toThrow(SystelCodecError)
    expect(() => buildFrame(1.5, 2)).toThrow(SystelCodecError)
  })

  it('lee una trama completa y devuelve null mientras el XOR no cierra', () => {
    const frame = buildFrame(20, 2, 'F2000 C030000 S0060 P08000 A060 D0')
    expect(readFrame(frame)).toEqual({ address: 20, fn: 2, data: 'F2000 C030000 S0060 P08000 A060 D0' })
    expect(readFrame(frame.subarray(0, 10))).toBeNull()
    expect(readFrame(frame.subarray(0, 2))).toBeNull()
  })

  it('reconoce ACK, I y los errores E1 a E9', () => {
    expect(parseControlResponse('ACK')).toEqual({ kind: 'ack' })
    expect(parseControlResponse('I')).toEqual({ kind: 'busy' })
    expect(parseControlResponse('E6')).toEqual({ kind: 'error', code: 6, message: 'Dato fuera de límites' })
    expect(parseControlResponse('E0')).toBeNull()
    expect(parseControlResponse('0999...')).toBeNull()
  })
})

describe('F2 — firma', () => {
  it('lee la firma de campo, con o sin espacios', () => {
    const expected = { capacityGrams: 30000, protocol: '0060', maxPlus: 8000, priceDecimals: 0 }
    expect(parseSignature('F2000 C030000 S0060 P08000 A060 D0')).toEqual(expected)
    expect(parseSignature('F2000C030000S0060P08000A060D0')).toEqual(expected)
  })

  it('devuelve null si no es una firma', () => {
    expect(parseSignature('ACK')).toBeNull()
  })

  it('solo deja escribir con protocolo 0060 y D0', () => {
    const base = { capacityGrams: 30000, protocol: '0060', maxPlus: 8000, priceDecimals: 0 }
    expect(canWritePlus(base)).toBe(true)
    expect(canWritePlus({ ...base, priceDecimals: 2 })).toBe(false)
    expect(canWritePlus({ ...base, protocol: '0062' })).toBe(false)
  })
})

describe('F61 — alta de PLU', () => {
  it('el layout suma 155 y el EAN va al final', () => {
    expect(F61_DATA_LENGTH).toBe(155)
    expect(F61_OFFSETS.eanType).toBe(141)
    expect(F61_OFFSETS.eanFormat).toBe(142)
    expect(F61_OFFSETS.hasIngredients).toBe(154)
  })

  it('arma el PLU de prueba igual que la trama escrita a mano', () => {
    const data = buildF61Data(fieldPlu)
    expect(data).toHaveLength(155)
    expect(data).toBe(fieldPluData)
  })

  it('rellena el nombre corto con espacios hasta 18', () => {
    const data = buildF61Data({ ...fieldPlu, name: 'VACIO' })
    expect(data.slice(F61_OFFSETS.name, F61_OFFSETS.price1)).toBe('VACIO             ')
  })

  it('rechaza un precio de más de 6 dígitos', () => {
    expect(() => buildF61Data({ ...fieldPlu, price1: 1_000_000 })).toThrow(SystelCodecError)
  })

  it('rechaza números fuera de rango o con decimales', () => {
    expect(() => buildF61Data({ ...fieldPlu, pluNumber: 0 })).toThrow(SystelCodecError)
    expect(() => buildF61Data({ ...fieldPlu, pluCode: 99_998 })).toThrow(SystelCodecError)
    expect(() => buildF61Data({ ...fieldPlu, sector: 100 })).toThrow(SystelCodecError)
    expect(() => buildF61Data({ ...fieldPlu, price1: 150.5 })).toThrow(SystelCodecError)
  })

  it('rechaza un nombre sin normalizar', () => {
    expect(() => buildF61Data({ ...fieldPlu, name: 'Vacío' })).toThrow(SystelCodecError)
    expect(() => buildF61Data({ ...fieldPlu, name: 'NOMBRE DEMASIADO LARGO' })).toThrow(SystelCodecError)
  })

  it('rechaza tipo de venta o formato EAN inválidos', () => {
    expect(() => buildF61Data({ ...fieldPlu, saleType: 'X' as 'P' })).toThrow(SystelCodecError)
    expect(() => buildF61Data({ ...fieldPlu, eanFormat: '20PPPP' })).toThrow(SystelCodecError)
  })
})

describe('F62 — lectura de PLU', () => {
  it('lee lo mismo que se mandó, con el byte de gestión de más', () => {
    const data = asF62(buildF61Data(fieldPlu))
    expect(data).toHaveLength(F62_DATA_LENGTH)
    const read = parseF62Data(data)
    expect(read.management).toBe('1')
    expect(diffSystelPlu(fieldPlu, read)).toEqual([])
  })

  it('marca los campos que la balanza guardó distinto', () => {
    const changed = buildF61Data({ ...fieldPlu, price1: 16000, name: 'OTRO' })
    expect(diffSystelPlu(fieldPlu, parseF62Data(asF62(changed, '2')))).toEqual(['name', 'price1'])
  })

  it('acepta un PLU con ingredientes e ignora esos 100 bytes', () => {
    const f61 = buildF61Data(fieldPlu)
    const withIngredients = `${asF62(f61.slice(0, -1) + 'S')}${'X'.repeat(100)}`
    expect(parseF62Data(withIngredients).pluNumber).toBe(999)
  })

  it('lee la respuesta real del PLU 997 (8/12): el tipo de EAN vuelve como byte 0x00', () => {
    // Bytes tal como los registró la pestaña de prueba (sin espacios).
    const hex = (
      '14 3e 30 39 39 37 31 50 52 55 45 42 41 20 55 4e 49 44 41 44 20 20 20 20 20 30 30 31 30 30 30'
      + ' 30 30 31 30 30 30 30 30 39 39 37 30 32 30 30 30 30 55 30 30 30 30 30 30 30 30 4e'
      + ' 30'.repeat(30 + 32 + 12 + 12)
      + ' 00 32 30 50 50 50 50 49 49 49 49 49 49 4e 7c'
    ).replace(/ /g, '')
    const frame = readFrame(Buffer.from(hex, 'hex'))
    expect(frame).not.toBeNull()
    const read = parseF62Data(frame!.data)
    expect(read).toMatchObject({
      pluNumber: 997, management: '1', name: 'PRUEBA UNIDAD', price1: 1000, price2: 1000,
      pluCode: 997, sector: 2, saleType: 'U', eanType: 0, eanFormat: '20PPPPIIIIII',
    })
    const sent = systelFieldsFromScalePlu(
      { pluNumber: 997, name: 'PRUEBA UNIDAD', price: 1000, pluCode: 997, saleType: 'unit' }, 2,
    )
    expect(diffSystelPlu(sent, read)).toEqual([])
  })

  it('rechaza largos que no son 156 ni 256', () => {
    expect(() => parseF62Data(buildF61Data(fieldPlu))).toThrow(SystelCodecError)
  })

  it('rechaza ingredientes que no coinciden con el largo', () => {
    const f61 = buildF61Data(fieldPlu)
    expect(() => parseF62Data(asF62(f61.slice(0, -1) + 'S'))).toThrow(SystelCodecError)
  })

  it('rechaza gestión, tipo de venta, EAN o números inválidos', () => {
    const data = asF62(buildF61Data(fieldPlu))
    const at = (offset: number, value: string): string =>
      data.slice(0, offset) + value + data.slice(offset + value.length)
    // En F62 todo lo que va después del número de PLU está corrido un byte.
    expect(() => parseF62Data(at(4, '7'))).toThrow(SystelCodecError)
    expect(() => parseF62Data(at(F61_OFFSETS.saleType + 1, 'X'))).toThrow(SystelCodecError)
    expect(() => parseF62Data(at(F61_OFFSETS.eanType + 1, '9'))).toThrow(SystelCodecError)
    expect(() => parseF62Data(at(F61_OFFSETS.eanType + 1, ''))).toThrow(SystelCodecError)
    expect(() => parseF62Data(at(F61_OFFSETS.price1 + 1, '01500A'))).toThrow(SystelCodecError)
  })
})

describe('conversión con el contrato', () => {
  it('un pesable va como P, tipo EAN 0 y el formato que dio ACK', () => {
    const fields = systelFieldsFromScalePlu(
      { pluNumber: 5, name: 'VACIO', price: 21000, pluCode: 5, saleType: 'weighed' },
      2,
    )
    expect(fields).toMatchObject({
      saleType: 'P', price1: 21000, price2: 21000, sector: 2, eanType: 0, eanFormat: '20PPPPIIIIII',
    })
  })

  it('un unitario va como U y vuelve como unitario', () => {
    const plu = { pluNumber: 7, name: 'HUEVOS X30', price: 6000, pluCode: 7, saleType: 'unit' as const }
    const fields = systelFieldsFromScalePlu(plu, 2)
    expect(fields.saleType).toBe('U')
    expect(scalePluFromSystelFields(fields)).toEqual(plu)
  })

  it('no arma un precio de más de $999.999', () => {
    expect(() => systelFieldsFromScalePlu(
      { pluNumber: 5, name: 'VACIO', price: 1_000_000, pluCode: 5, saleType: 'weighed' },
      2,
    )).toThrow(SystelCodecError)
  })
})
