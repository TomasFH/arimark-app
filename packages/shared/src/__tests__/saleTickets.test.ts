import { describe, expect, it } from 'vitest'
import { saleTicketAmount, saleTicketViews, searchSalesByAmount, type TicketSale } from '../saleTickets'
import type { SaleTicketRecord } from '../ticketTotal'

function sale(id: string, items: TicketSale['items'], extra: Partial<TicketSale> = {}): TicketSale {
  const sum = items.reduce((s, i) => s + i.subtotal, 0)
  return { id, createdAt: `2026-12-11T1${id.length}:00:00.000Z`, status: 'confirmed', total: sum, manualEntry: false, items, ...extra }
}

const ticket = (ticketNo: number, amount: number, brand: 'kretz' | 'systel' = 'kretz'): SaleTicketRecord => ({
  ticketNo, brand, code: `20999${String(amount).padStart(7, '0')}0`, amount, articles: null,
  linesSum: amount, status: 'exact', splitByApp: false,
})

describe('saleTicketViews', () => {
  it('una venta sin totales es un solo ticket; las bolsas del botón no cuentan', () => {
    const views = saleTicketViews(sale('a', [
      { subtotal: 30000, scaleSource: 'kretz' },
      { subtotal: 500, scaleSource: 'bag_button' },
    ]))
    expect(views).toEqual([expect.objectContaining({ amount: 30000, code: null, brand: 'kretz', lineCount: 1 })])
  })

  it('una venta con dos totales escaneados es dos tickets con su código', () => {
    const views = saleTicketViews(sale('b', [
      { subtotal: 40500, scaleSource: 'kretz', ticketNo: 1 },
      { subtotal: 10000, scaleSource: 'kretz', ticketNo: 2 },
    ], { tickets: [ticket(1, 40500), ticket(2, 10000)] }))
    expect(views.map(v => [v.ticketNo, v.amount, v.code != null])).toEqual([[1, 40500, true], [2, 10000, true]])
  })

  it('una venta vieja se compara con cualquier balanza', () => {
    expect(saleTicketViews(sale('c', [{ subtotal: 100 }]))[0]!.brand).toBeNull()
  })

  it('solo bolsas del botón: no espera talón', () => {
    expect(saleTicketViews(sale('d', [{ subtotal: 500, scaleSource: 'bag_button' }]))).toEqual([])
  })
})

describe('searchSalesByAmount', () => {
  const withDiscount = sale('desc', [{ subtotal: 50343, scaleSource: 'kretz' }], { total: 45309 })
  const two = sale('dos', [
    { subtotal: 40500, scaleSource: 'kretz', ticketNo: 1 },
    { subtotal: 10000, scaleSource: 'kretz', ticketNo: 2 },
  ], { tickets: [ticket(1, 40500), ticket(2, 10000)] })
  const near = sale('cerca', [{ subtotal: 50350, scaleSource: 'kretz' }])
  const cancelled = sale('anulada', [{ subtotal: 50343 }], { status: 'cancelled' })

  it('primero las exactas y después las de hasta $10', () => {
    const hits = searchSalesByAmount([near, withDiscount, cancelled], 50343)
    expect(hits.map(h => [h.sale.id, h.diff])).toEqual([['desc', 0], ['cerca', 7]])
  })

  it('compara con el ticket, no con lo cobrado con descuento', () => {
    expect(saleTicketAmount(withDiscount)).toBe(50343)
    expect(searchSalesByAmount([withDiscount], 50343)[0]).toMatchObject({ byCharged: false })
    expect(searchSalesByAmount([withDiscount], 45309)[0]).toMatchObject({ byCharged: true, diff: 0 })
  })

  it('encuentra una venta de varios tickets por el monto de uno', () => {
    const [hit] = searchSalesByAmount([two], 10000)
    expect(hit).toMatchObject({ diff: 0, ticket: expect.objectContaining({ ticketNo: 2 }) })
    expect(searchSalesByAmount([two], 50500)[0]).toMatchObject({ diff: 0, ticket: null })
  })

  it('sin monto o a más de $10, nada', () => {
    expect(searchSalesByAmount([near], 0)).toEqual([])
    expect(searchSalesByAmount([near], 50000)).toEqual([])
  })
})
