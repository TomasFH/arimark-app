import { describe, it, expect } from 'vitest'
import {
  parseKretzBarcode,
  verifyEan13CheckDigit,
  floorTicketPesos,
} from '../kretzBarcode'

// ---------------------------------------------------------------------------
// Datos reales de los dos tickets del 8/12/2026, ya con «Decimales truncados en
// Importe = 2» en iTegra. El importe del código viene en PESOS ENTEROS.
// ---------------------------------------------------------------------------
// Ticket T:0120 (21:26)
//   Asado prueba 1  2,125 kg x $20.001,0 = $42.502,1   -> 2000100425022
//   Asado prueba 1  5,420 kg x $20.001,0 = $108.405,4  -> 2000101084051
//   TOTAL 3 art.                           $193.409,60 -> 2099901934093  (PLU 999 = suma)
// Ticket T:0121 (21:36)
//   Asado           0,520 kg x $20.000,0 = $10.400,0   -> 2000100104002
//   Precio especial 1,035 kg x $99.999,9 = $103.499,9  -> 2099801034992  (PLU 998)
//   Precio especial 2,645 kg x $99.999,0 = $264.497,4  -> 2099802644978  (PLU 998)
//   TOTAL 3 art.                           $378.397,30 -> 2099903783972  (PLU 999 = suma)

const TICKETS_REALES = [
  { code: '2000100425022', plu: '001', pesos: 42502, impreso: 42502.1 },
  { code: '2000101084051', plu: '001', pesos: 108405, impreso: 108405.4 },
  { code: '2000100104002', plu: '001', pesos: 10400, impreso: 10400.0 },
  { code: '2099801034992', plu: '998', pesos: 103499, impreso: 103499.9 },
  { code: '2099802644978', plu: '998', pesos: 264497, impreso: 264497.4 },
] as const

/** Los dos totales de esos tickets: PLU 999 = código de suma, no son productos. */
const TOTALES_REALES = [
  { code: '2099901934093', impreso: 193409.6 },
  { code: '2099903783972', impreso: 378397.3 },
] as const

describe('verifyEan13CheckDigit', () => {
  it('acepta los códigos de los tickets reales del 8/12', () => {
    for (const t of [...TICKETS_REALES, ...TOTALES_REALES]) {
      expect(verifyEan13CheckDigit(t.code)).toBe(true)
    }
  })

  it('rechaza un código con dígito de control incorrecto', () => {
    expect(verifyEan13CheckDigit('2000100425023')).toBe(false)
    expect(verifyEan13CheckDigit('2099903783971')).toBe(false)
  })

  it('rechaza un string de longitud incorrecta', () => {
    expect(verifyEan13CheckDigit('200010042502')).toBe(false)   // 12 dígitos
    expect(verifyEan13CheckDigit('20001004250221')).toBe(false) // 14 dígitos
  })
})

describe('parseKretzBarcode', () => {
  describe('tickets reales del 8/12/2026', () => {
    for (const t of TICKETS_REALES) {
      it(`${t.code} → PLU ${t.plu}, $${t.pesos}`, () => {
        const result = parseKretzBarcode(t.code)
        expect(result).not.toBeNull()
        expect(result!.pluNumber).toBe(t.plu)
        expect(result!.totalPesos).toBe(t.pesos)
      })
    }

    it('la balanza trunca los centavos, no los redondea', () => {
      // $103.499,9 redondeado daría 103500; la balanza imprime 103499.
      expect(parseKretzBarcode('2099801034992')!.totalPesos).toBe(103499)
      expect(parseKretzBarcode('2099802644978')!.totalPesos).toBe(264497)
    })

    it('un ticket de más de $100.000 ahora entra en el código', () => {
      // Era el motivo del cambio: con centavos no se imprimía el código de barras.
      expect(parseKretzBarcode('2099802644978')!.totalPesos).toBeGreaterThan(100000)
    })
  })

  describe('el total del ticket (PLU 999) no es un producto', () => {
    it('descarta los dos totales reales del 8/12', () => {
      for (const t of TOTALES_REALES) expect(parseKretzBarcode(t.code)).toBeNull()
    })

    it('el código es válido: lo que se descarta es el PLU de suma, no el control', () => {
      for (const t of TOTALES_REALES) expect(verifyEan13CheckDigit(t.code)).toBe(true)
    })

    it('un PLU vecino sí se cobra', () => {
      expect(parseKretzBarcode(buildBarcode('998', 264497))).not.toBeNull()
      expect(parseKretzBarcode(buildBarcode('99', 1000))).not.toBeNull()
    })
  })

  describe('tolerancia de formato', () => {
    it('ignora espacios en la cadena de entrada (output de algunas lectoras)', () => {
      const result = parseKretzBarcode('2 000100 425022')
      expect(result).not.toBeNull()
      expect(result!.pluNumber).toBe('001')
      expect(result!.totalPesos).toBe(42502)
    })

    it('ignora guiones de separación', () => {
      const result = parseKretzBarcode('2000-1004-25022')
      expect(result).not.toBeNull()
      expect(result!.totalPesos).toBe(42502)
    })
  })

  describe('casos inválidos', () => {
    it('retorna null para string vacío', () => {
      expect(parseKretzBarcode('')).toBeNull()
    })

    it('retorna null si tiene menos de 13 dígitos', () => {
      expect(parseKretzBarcode('200010042502')).toBeNull()
    })

    it('retorna null si tiene más de 13 dígitos', () => {
      expect(parseKretzBarcode('20001004250221')).toBeNull()
    })

    it('retorna null si el prefijo no es 20', () => {
      // 21, 22 y 23 son de la Systel (ver systelBarcode.ts).
      expect(parseKretzBarcode('2100106000001')).toBeNull()
    })

    it('retorna null si el dígito de control es incorrecto', () => {
      expect(parseKretzBarcode('2000100425023')).toBeNull()
    })

    it('retorna null si contiene solo letras', () => {
      expect(parseKretzBarcode('abcdefghijklm')).toBeNull()
    })
  })

  describe('valores límite del importe', () => {
    it('acepta el mínimo ($1)', () => {
      const result = parseKretzBarcode(buildBarcode('001', 1))
      expect(result!.totalPesos).toBe(1)
    })

    it('acepta el máximo del formato ($9.999.999)', () => {
      const result = parseKretzBarcode(buildBarcode('001', 9999999))
      expect(result!.totalPesos).toBe(9999999)
    })

    it('acepta importe cero', () => {
      const result = parseKretzBarcode(buildBarcode('001', 0))
      expect(result!.totalPesos).toBe(0)
    })
  })
})

describe('floorTicketPesos', () => {
  it('descarta los centavos y conserva el entero', () => {
    expect(floorTicketPesos(10537.5)).toBe(10537)
    expect(floorTicketPesos(10537)).toBe(10537)
    expect(floorTicketPesos(0.99)).toBe(0)
  })

  it('no baja un entero que el punto flotante deja apenas debajo', () => {
    expect(floorTicketPesos(10536.9999994)).toBe(10537)
    expect(floorTicketPesos(10)).toBe(10)
  })

  it('deja igual el importe entero que ya trae el código', () => {
    expect(floorTicketPesos(42502)).toBe(42502)
    expect(floorTicketPesos(378397)).toBe(378397)
  })
})

// ---------------------------------------------------------------------------
// Helper — construye un código válido para los tests de valores límite
// ---------------------------------------------------------------------------

function buildBarcode(plu: string, pesos: number): string {
  const pluStr = plu.slice(-3).padStart(3, '0')
  const importe = String(pesos).padStart(7, '0').slice(-7)
  const body = `20${pluStr}${importe}`
  return `${body}${computeEan13Check(body)}`
}

function computeEan13Check(twelveDigits: string): number {
  let sum = 0
  for (let i = 0; i < 12; i++) {
    const d = parseInt(twelveDigits[i]!, 10)
    sum += i % 2 === 0 ? d : d * 3
  }
  return (10 - (sum % 10)) % 10
}
