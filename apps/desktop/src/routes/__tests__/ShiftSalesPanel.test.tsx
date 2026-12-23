import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import ShiftConsultModal from '../ShiftConsultModal'
import { clearShiftConsultCache } from '../../lib/shiftConsultCache'

/** Lo que piden las otras pestañas de «Consultar turno». */
const CONSULT_STUBS = {
  getHistoryShiftDetail: vi.fn().mockResolvedValue({ ok: false, error: 'sin detalle' }),
  listShiftInjects: vi.fn().mockResolvedValue({ ok: true, data: [] }),
  getShiftExpenses: vi.fn().mockResolvedValue({ ok: true, data: [] }),
}

beforeEach(() => { clearShiftConsultCache() })

function renderConsult() {
  return render(<ShiftConsultModal shiftId="turno-1" onClose={() => {}} onChanged={() => {}} />)
}
import type { ShiftSaleRow } from '../../types/hw-api'

function sale(overrides: Partial<ShiftSaleRow> & Pick<ShiftSaleRow, 'id' | 'total'>): ShiftSaleRow {
  return {
    createdAt: '2026-10-19T13:00:00.000Z',
    status: 'confirmed',
    cashAmount: 0,
    digitalAmount: 0,
    paymentMethods: ['cash'],
    payments: [{ method: 'cash', amount: overrides.total }],
    isDebt: false,
    customerName: null,
    manualEntry: false,
    discountAmount: 0,
    items: [{
      productName: 'Asado',
      quantity: 1,
      unit: 'kg',
      unitPrice: overrides.total,
      subtotal: overrides.total,
    }],
    ...overrides,
  }
}

describe('Consultar turno, pestaña Ventas — precio de lista y columna digital', () => {
  it('tacha el precio de lista si hubo descuento y pinta el digital con su color', async () => {
    window.hw = {
      ...CONSULT_STUBS,
      getShiftSales: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          sale({
            id: 'con-descuento',
            total: 90000,
            discountAmount: 10000,
            cashAmount: 50000,
            digitalAmount: 40000,
            paymentMethods: ['cash', 'debit'],
            payments: [
              { method: 'cash', amount: 50000 },
              { method: 'debit', amount: 40000 },
            ],
          }),
          sale({ id: 'sin-descuento', total: 3000, cashAmount: 3000, digitalAmount: 0 }),
          sale({
            id: 'anulada',
            total: 4000,
            discountAmount: 1000,
            status: 'cancelled',
            cashAmount: 0,
            digitalAmount: 4000,
            paymentMethods: ['debit'],
            payments: [{ method: 'debit', amount: 4000 }],
          }),
        ],
      }),
    } as unknown as typeof window.hw

    renderConsult()
    expect(await screen.findByRole('dialog', { name: 'Consultar turno' })).toBeInTheDocument()

    const listPrice = leafWithAmount(100000)
    expect(listPrice).toHaveClass('line-through', 'text-subtle')
    const charged = listPrice.parentElement?.querySelector('p:last-child')
    expect(digits(charged?.textContent ?? '')).toBe('90000')
    expect(charged).toHaveClass('text-ink')
    expect(charged).not.toHaveClass('line-through')

    const plain = leafWithAmount(3000).closest('tr')
    expect(plain?.querySelector('.line-through')).toBeNull()
    expect(plain?.querySelector('td.text-success-ink')).toBeTruthy()
    expect(plain?.querySelector('td.text-pay-debit')).toBeTruthy()

    const digital = leavesWithAmount(40000).find(el => el.closest('td')?.classList.contains('text-pay-debit'))
    expect(digital?.closest('td')).toHaveClass('text-pay-debit')

    const cancelledList = leafWithAmount(5000)
    expect(cancelledList).toHaveClass('line-through', 'text-subtle')
    const cancelledDigital = leavesWithAmount(4000).find(el => el.closest('td')?.classList.contains('text-muted'))
    expect(cancelledDigital?.closest('td')).toHaveClass('text-muted', 'line-through')
    expect(cancelledDigital?.closest('td')).not.toHaveClass('text-pay-debit')
  })

  it('al anular un fiado dice quién deja de deberlo', async () => {
    window.hw = {
      ...CONSULT_STUBS,
      getShiftSales: vi.fn().mockResolvedValue({
        ok: true,
        data: [sale({
          id: 'fiado',
          total: 100000,
          isDebt: true,
          customerName: 'María López',
          payments: [],
          paymentMethods: [],
          cashAmount: 0,
          digitalAmount: 0,
        })],
      }),
    } as unknown as typeof window.hw

    renderConsult()
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }))
    expect(await screen.findByText(/deja de deber/)).toHaveTextContent('María López')
    expect(screen.getByRole('button', { name: 'Volver' })).toBeInTheDocument()
  })

  it('si ya hubo un cobro posterior, el cuadro avisa y no deja confirmar', async () => {
    window.hw = {
      ...CONSULT_STUBS,
      getShiftSales: vi.fn().mockResolvedValue({
        ok: true,
        data: [sale({
          id: 'fiado-cobrado',
          total: 150000,
          isDebt: true,
          customerName: 'Tomas Deudor',
          hasLaterCollection: true,
          cashAmount: 50000,
          payments: [{ method: 'cash', amount: 50000 }],
        })],
      }),
    } as unknown as typeof window.hw

    renderConsult()
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }))
    const dialog = await screen.findByRole('dialog', { name: '¿Seguro que querés anular esta venta?' })
    expect(within(dialog).getByText('Este fiado ya tuvo un cobro. Para anularlo, primero anulá el cobro en la pestaña Fiados.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Anular' })).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Volver' })).toBeInTheDocument()
  })
})

function digits(text: string): string {
  return text.replace(/\D/g, '')
}

function leavesWithAmount(amount: number): HTMLElement[] {
  return screen.getAllByText((_, node) => {
    if (!node || node.children.length > 0) return false
    return digits(node.textContent ?? '') === String(amount)
  })
}

function leafWithAmount(amount: number): HTMLElement {
  const match = leavesWithAmount(amount)[0]
  if (!match) throw new Error(`No está el monto ${amount}`)
  return match
}
describe('Consultar turno, pestaña Ventas — precio fuera de la lista', () => {
  it('muestra la etiqueta, lista → cobrado y la nota de la cajera', async () => {
    window.hw = {
      ...CONSULT_STUBS,
      getShiftSales: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          sale({
            id: 'cambiada',
            total: 13500,
            notes: 'Precio del pedido de la semana pasada',
            items: [{
              productName: 'Vacío', quantity: 1.5, unit: 'kg', unitPrice: 9000, subtotal: 13500,
              listPrice: 10000, priceFlag: 'changed', priceOrigin: 'order',
            }],
          }),
          sale({ id: 'normal', total: 10000 }),
        ],
      }),
    } as unknown as typeof window.hw
    renderConsult()

    expect(await screen.findAllByText('Precio cambiado')).toHaveLength(1)
    expect(screen.queryByText(/con precio distinto a la lista/)).not.toBeInTheDocument()
    fireEvent.click(screen.getAllByText('▸')[0]!)
    expect(screen.getByText(text => text.startsWith('Lista ') && text.includes('/kg → cobrado ') && text.endsWith('/kg · precio del pedido'))).toBeInTheDocument()
    expect(screen.getByText('Precio del pedido de la semana pasada')).toBeInTheDocument()
  })
})

describe('Consultar turno, pestaña Ventas — buscar por monto', () => {
  it('muestra primero la exacta, después la parecida, con el ticket y lo cobrado', async () => {
    window.hw = {
      ...CONSULT_STUBS,
      getShiftSales: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          sale({ id: 'lejos', total: 20000 }),
          sale({ id: 'cerca', total: 50350, createdAt: '2026-10-19T12:00:00.000Z' }),
          sale({
            id: 'exacta',
            total: 45309,
            discountAmount: 5034,
            discountPercent: 10,
            items: [{ productName: 'Vacío', quantity: 1, unit: 'kg', unitPrice: 50343, subtotal: 50343, scaleSource: 'kretz' }],
          }),
        ],
      }),
    } as unknown as typeof window.hw

    renderConsult()
    const field = await screen.findByRole('textbox', { name: 'Buscar ventas por monto del ticket' })
    fireEvent.change(field, { target: { value: '50343' } })

    expect(screen.getByText('1 exacta · 1 parecida (hasta $10)')).toBeInTheDocument()
    const rows = screen.getAllByText(/Ticket \$/).map(el => el.textContent ?? '')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatch(/^Exacta · Ticket \$\s?50\.343 · cobrado \$\s?45\.309 \(10 % efectivo\)$/)
    expect(rows[1]).toMatch(/de diferencia/)
    expect(screen.queryByText((_, el) => el?.tagName === 'TD' && digits(el.textContent ?? '') === '20000')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Ver todas' }))
    expect(screen.queryAllByText(/Ticket \$/)).toHaveLength(0)
  })
})

describe('Consultar turno, pestaña Ventas — venta en varios tickets', () => {
  it('el detalle dice cuántos tickets fueron solo si fue más de uno', async () => {
    const ticket = (ticketNo: number, amount: number) =>
      ({ ticketNo, brand: 'kretz', code: '2099900000000', amount, articles: null, linesSum: amount }) as never
    window.hw = {
      ...CONSULT_STUBS,
      getShiftSales: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          sale({ id: 'cuatro', total: 40000, tickets: [ticket(1, 10000), ticket(2, 10000), ticket(3, 10000), ticket(4, 10000)] }),
          sale({ id: 'uno', total: 5000, tickets: [ticket(1, 5000)] }),
        ],
      }),
    } as unknown as typeof window.hw
    renderConsult()

    const toggles = await screen.findAllByText('▸')
    fireEvent.click(toggles[0]!)
    fireEvent.click(screen.getAllByText('▸')[0]!)
    expect(screen.getAllByText(/\(\d+ tickets\)/)).toHaveLength(1)
    expect(screen.getByText('(4 tickets)')).toBeInTheDocument()
  })
})
