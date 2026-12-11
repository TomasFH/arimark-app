import { describe, expect, it } from 'vitest'
import {
  cartSections,
  cartTicketGrouping,
  linesInDisplayOrder,
  saleTicketRecords,
  ticketNoByLine,
  type CartTicketLine,
  type CartTicketTotal,
} from '../cartTickets'

function line(localId: string, seq: number, subtotal: number, scaleSource: CartTicketLine['scaleSource'] = 'kretz'): CartTicketLine {
  return { localId, seq, subtotal, scaleSource }
}
function total(id: string, seq: number, amount: number): CartTicketTotal {
  return { id, seq, amount, brand: 'kretz', articles: null, code: `20999${String(amount).padStart(7, '0')}0` }
}

describe('tickets en el carrito', () => {
  const cart = [
    line('a', 1, 30000),
    line('b', 2, 10500),
    line('bolsa', 3, 100, 'bag_button'),
    line('c', 5, 10000),
    line('d', 6, 2000),
  ]
  const totals = [total('t1', 4, 40500), total('t2', 7, 10000)]

  it('cada línea sabe su ticket; las bolsas del botón y lo suelto, ninguno', () => {
    const grouping = cartTicketGrouping(cart, totals)
    const map = ticketNoByLine(grouping)
    expect([...map.entries()]).toEqual([['a', 1], ['b', 1], ['c', 2]])
    expect(grouping.looseLineIds).toEqual(['d'])
  })

  it('se guarda un registro por total, con el código', () => {
    const grouping = cartTicketGrouping(cart, totals)
    expect(saleTicketRecords(totals, grouping)).toEqual([
      expect.objectContaining({ ticketNo: 1, amount: 40500, linesSum: 40500, status: 'exact', code: totals[0]!.code }),
      expect.objectContaining({ ticketNo: 2, amount: 10000, status: 'exact' }),
    ])
  })

  it('se muestra cada ticket, después lo suelto y al final las bolsas', () => {
    const grouping = cartTicketGrouping(cart, totals)
    const sections = cartSections(cart, totals, grouping)
    expect(sections.map(s => s.kind)).toEqual(['ticket', 'ticket', 'loose', 'bags'])
    expect(linesInDisplayOrder(sections).map(l => l.localId)).toEqual(['a', 'b', 'c', 'd', 'bolsa'])
  })

  it('sin totales, el carrito se ve como siempre', () => {
    const grouping = cartTicketGrouping(cart, [])
    const sections = cartSections(cart, [], grouping)
    expect(sections).toHaveLength(1)
    expect(linesInDisplayOrder(sections).map(l => l.localId)).toEqual(['a', 'b', 'bolsa', 'c', 'd'])
  })
})
