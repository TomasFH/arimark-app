import { describe, expect, it } from 'vitest'
import { ean13CheckDigit } from '../kretzBarcode'
import {
  groupLinesIntoTickets,
  parseSaleTickets,
  parseTicketTotalCode,
  readScaleCode,
  ticketSumMatch,
  type TicketGroupLine,
  type TicketGroupTotal,
} from '../ticketTotal'

function withCheck(body: string): string {
  return body + String(ean13CheckDigit(body))
}

describe('readScaleCode', () => {
  it('lee el talón Kretz real del 9/12 ($431.516)', () => {
    expect(parseTicketTotalCode('2099904315165')).toEqual({
      brand: 'kretz', amount: 431516, articles: null, code: '2099904315165',
    })
  })

  it('lee el total Systel real del 8/12 (6 artículos, $175.507)', () => {
    expect(parseTicketTotalCode('2206001755071')).toEqual({
      brand: 'systel', amount: 175507, articles: 6, code: '2206001755071',
    })
  })

  it('un producto no es un total', () => {
    expect(readScaleCode(withCheck('200050042502'))).toEqual({ kind: 'product', brand: 'kretz' })
    expect(readScaleCode('2309990016502')).toEqual({ kind: 'product', brand: 'systel' })
    expect(readScaleCode(withCheck('210012000150'))).toEqual({ kind: 'product', brand: 'systel' })
    expect(parseTicketTotalCode(withCheck('200050042502'))).toBeNull()
  })

  it('un código con el control mal o de otra longitud no se lee', () => {
    expect(readScaleCode('2099904315160')).toEqual({ kind: 'unknown' })
    expect(readScaleCode('20999043151')).toEqual({ kind: 'unknown' })
    expect(readScaleCode(withCheck('779123456789'))).toEqual({ kind: 'unknown' })
  })
})

describe('ticketSumMatch', () => {
  it('Kretz: el total puede dar hasta (productos − 1) de más', () => {
    expect(ticketSumMatch('kretz', 431516, 431516, 6)).toBe('exact')
    // Ticket del 8/12: $1 de diferencia con 3 productos.
    expect(ticketSumMatch('kretz', 1001, 1000, 3)).toBe('rounding')
    expect(ticketSumMatch('kretz', 1003, 1000, 3)).toBeNull()
    expect(ticketSumMatch('kretz', 999, 1000, 3)).toBeNull()
  })

  it('Systel: solo exacto', () => {
    expect(ticketSumMatch('systel', 175507, 175507, 6)).toBe('exact')
    expect(ticketSumMatch('systel', 175508, 175507, 6)).toBeNull()
  })
})

let seq = 0
function line(id: string, subtotal: number, source: TicketGroupLine['source'] = 'kretz'): TicketGroupLine {
  return { id, seq: ++seq, subtotal, source }
}
function total(id: string, amount: number, brand: TicketGroupTotal['brand'] = 'kretz', articles: number | null = null): TicketGroupTotal {
  return { id, seq: ++seq, amount, brand, articles }
}

describe('groupLinesIntoTickets', () => {
  it('orden normal: lo escaneado antes del total es de ese ticket', () => {
    seq = 0
    const lines = [line('a', 30000), line('b', 10500)]
    const t1 = total('t1', 40500)
    const lines2 = [line('c', 10000)]
    const t2 = total('t2', 10000)
    const result = groupLinesIntoTickets([...lines, ...lines2], [t1, t2])
    expect(result.tickets.map(t => [t.ticketNo, t.lineIds, t.status])).toEqual([
      [1, ['a', 'b'], 'exact'],
      [2, ['c'], 'exact'],
    ])
    expect(result.looseLineIds).toEqual([])
  })

  it('todos los productos primero y después los totales: busca qué suma cada uno', () => {
    seq = 0
    const lines = [line('a', 30000), line('c', 10000), line('b', 10500)]
    const result = groupLinesIntoTickets(lines, [total('t1', 10000), total('t2', 40500)])
    expect(result.tickets[0]).toMatchObject({ lineIds: ['c'], status: 'exact', splitByApp: false })
    expect(result.tickets[1]).toMatchObject({ lineIds: ['a', 'b'], status: 'exact' })
  })

  it('acepta el redondeo de la Kretz', () => {
    seq = 0
    const lines = [line('a', 500), line('b', 300), line('c', 200)]
    const result = groupLinesIntoTickets(lines, [total('t', 1001)])
    expect(result.tickets[0]).toMatchObject({ status: 'rounding', linesSum: 1000 })
  })

  it('si falta un producto, avisa con la suma que da', () => {
    seq = 0
    const lines = [line('a', 30500)]
    const result = groupLinesIntoTickets(lines, [total('t', 40500)])
    expect(result.tickets[0]).toMatchObject({ status: 'mismatch', linesSum: 30500, lineIds: [] })
    expect(result.looseLineIds).toEqual(['a'])
  })

  it('dos maneras de separar (dos productos de $10.000): elige una y lo marca', () => {
    seq = 0
    const lines = [line('a', 10000), line('b', 10000), line('c', 5000)]
    const result = groupLinesIntoTickets(lines, [total('t1', 15000), total('t2', 10000)])
    expect(result.tickets[0]).toMatchObject({ status: 'exact', splitByApp: true })
    expect(result.tickets[1]).toMatchObject({ status: 'exact' })
    expect(result.looseLineIds).toEqual([])
  })

  it('las bolsas del botón nunca entran en un ticket ni quedan sueltas', () => {
    seq = 0
    const lines = [line('a', 40000), line('bag', 500, 'bag_button')]
    const result = groupLinesIntoTickets(lines, [total('t', 40000)])
    expect(result.tickets[0]).toMatchObject({ lineIds: ['a'], status: 'exact' })
    expect(result.looseLineIds).toEqual([])
  })

  it('lo escrito a mano entra en el ticket abierto', () => {
    seq = 0
    const lines = [line('a', 30000), line('otros', 10000, 'typed')]
    const result = groupLinesIntoTickets(lines, [total('t', 40000)])
    expect(result.tickets[0]).toMatchObject({ lineIds: ['a', 'otros'], status: 'exact' })
  })

  it('un total Kretz no se lleva productos de la Systel', () => {
    seq = 0
    const lines = [line('k', 10000, 'kretz'), line('s', 9482, 'systel')]
    const result = groupLinesIntoTickets(lines, [total('tk', 10000, 'kretz'), total('ts', 9482, 'systel', 1)])
    expect(result.tickets.map(t => t.lineIds)).toEqual([['k'], ['s']])
  })

  it('Systel: a igual suma prefiere la cantidad de artículos del código', () => {
    seq = 0
    const lines = [line('a', 1000, 'systel'), line('b', 500, 'systel'), line('c', 500, 'systel'), line('d', 2000, 'systel')]
    // Antes del total hay 4 líneas que suman 4000: no cierra con 2000.
    const result = groupLinesIntoTickets(lines, [total('t', 2000, 'systel', 3)])
    expect(result.tickets[0]!.lineIds.sort()).toEqual(['a', 'b', 'c'])
  })

  it('sin totales, todo queda suelto como hoy', () => {
    seq = 0
    const result = groupLinesIntoTickets([line('a', 100), line('b', 200)], [])
    expect(result.tickets).toEqual([])
    expect(result.looseLineIds).toEqual(['a', 'b'])
  })
})

describe('parseSaleTickets', () => {
  const record = {
    ticketNo: 1, brand: 'kretz', code: '2099904315165', amount: 431516, articles: null,
    linesSum: 431516, status: 'exact', splitByApp: false,
  }
  it('lee el texto guardado y el arreglo de la nube', () => {
    expect(parseSaleTickets(JSON.stringify([record]))).toEqual([record])
    expect(parseSaleTickets([record, { basura: true }])).toEqual([record])
  })
  it('una venta vieja o un texto roto queda sin tickets', () => {
    expect(parseSaleTickets(null)).toEqual([])
    expect(parseSaleTickets('no es json')).toEqual([])
  })
})
