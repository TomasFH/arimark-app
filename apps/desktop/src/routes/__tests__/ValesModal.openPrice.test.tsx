import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ValesModal from '../ValesModal'
import type { EmployeeRow, ProductRow } from '../../types/hw-api'

const butcher: EmployeeRow = {
  id: 'butcher',
  name: 'Pedro',
  weeklyWage: 100000,
  active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  kind: 'butcher',
  homeStoreId: 's1',
}

const prueba: ProductRow = {
  id: 'p-998',
  pluNumber: 998,
  name: 'Prueba',
  category: 'beef_cut',
  unit: 'kg',
  price: 0,
}

const vacio: ProductRow = {
  id: 'p-5',
  pluNumber: 5,
  name: 'Vacío',
  category: 'beef_cut',
  unit: 'kg',
  price: 21000,
}

function kretzBarcode(plu: number, pesos: number): string {
  const body = `20${String(plu).padStart(3, '0')}${String(pesos).padStart(7, '0')}`
  let sum = 0
  for (let i = 0; i < 12; i++) {
    const digit = Number(body[i])
    sum += i % 2 === 0 ? digit : digit * 3
  }
  return body + String((10 - (sum % 10)) % 10)
}

function scanBarcode(digits: string) {
  for (const key of digits) {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  }
}

function installHw() {
  const registerVale = vi.fn().mockResolvedValue({ ok: true, data: { id: 'vale-1' } })
  const known: Record<string, unknown> = {
    registerVale,
    listEmployees: vi.fn().mockResolvedValue({ ok: true, data: [butcher] }),
    getProducts: vi.fn().mockResolvedValue({ ok: true, data: [prueba, vacio] }),
    listVales: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getWeeklyValeSummary: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        employeeId: butcher.id,
        weekStart: '2026-10-19',
        weekEnd: '2026-10-25',
        totalVales: 0,
        weeklyWage: 100000,
        netToPay: 100000,
      },
    }),
    getStoreOpenShift: vi.fn().mockResolvedValue({ ok: true, data: null }),
    // Sin regla de descuento cargada: el modal no muestra descuento.
    getCashDiscountRule: vi.fn().mockResolvedValue({ ok: false, error: 'sin regla' }),
  }
  window.hw = new Proxy({} as Record<PropertyKey, unknown>, {
    get(_target, prop) {
      if (typeof prop !== 'string') return undefined
      if (prop in known) return known[prop]
      if (prop.startsWith('on')) return () => () => {}
      return vi.fn().mockResolvedValue({ ok: true, data: null })
    },
  }) as unknown as typeof window.hw
  return { registerVale }
}

describe('ValesModal — precio abierto', () => {
  beforeEach(() => {
    installHw()
  })

  it('pide el precio, ignora otro código mientras está abierto y conserva el importe del ticket', async () => {
    const user = userEvent.setup()
    const { registerVale } = installHw()
    render(
      <ValesModal onClose={() => {}} storeId="s1" viewerRole="admin" viewerName="Admin" />,
    )
    expect(await screen.findByRole('button', { name: 'Pedro' })).toBeInTheDocument()
    expect(await screen.findByText('Producto (nombre o PLU)')).toBeInTheDocument()

    scanBarcode(kretzBarcode(998, 10000))
    expect(await screen.findByRole('dialog', { name: 'Precio de esta venta' })).toBeInTheDocument()

    scanBarcode(kretzBarcode(5, 17535))
    expect(screen.queryByText('Vacío')).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Precio por kilo ($)'), '20000')
    await user.click(screen.getByRole('button', { name: 'Agregar' }))

    expect(screen.queryByRole('dialog', { name: 'Precio de esta venta' })).not.toBeInTheDocument()
    expect(screen.getByText('Prueba')).toBeInTheDocument()
    expect(screen.getByText(/0,5 kg/)).toBeInTheDocument()
    expect(screen.queryByText('Vacío')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Registrar vale' }))
    expect(registerVale).toHaveBeenCalledWith(expect.objectContaining({
      amount: 10000,
      items: [expect.objectContaining({
        productId: prueba.id,
        quantity: 0.5,
        unitPrice: 20000,
        subtotal: 10000,
      })],
    }))
  })

  it('Escape no agrega la línea', async () => {
    const user = userEvent.setup()
    render(
      <ValesModal onClose={() => {}} storeId="s1" viewerRole="admin" viewerName="Admin" />,
    )
    expect(await screen.findByText('Producto (nombre o PLU)')).toBeInTheDocument()
    scanBarcode(kretzBarcode(998, 10000))
    expect(await screen.findByRole('dialog', { name: 'Precio de esta venta' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Precio de esta venta' })).not.toBeInTheDocument()
    expect(screen.queryByText('Prueba')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Vales / adelantos' })).toBeInTheDocument()
  })
})

describe('ValesModal — vales de la semana', () => {
  it('muestra lo último arriba y resalta el que se acaba de cargar', async () => {
    const user = userEvent.setup()
    installHw()
    const vale = (id: string, amount: number, paidAt: string) => ({
      id, employeeId: butcher.id, amount, description: `vale ${id}`, items: null, paidAt, cancelledAt: null,
    })
    const saved = [vale('a', 1000, '2026-10-19T12:00:00.000Z'), vale('b', 2000, '2026-10-20T12:00:00.000Z')]
    vi.mocked(window.hw.listVales).mockImplementation(async () => ({ ok: true, data: [...saved] }) as never)
    vi.mocked(window.hw.registerVale).mockImplementation(async () => {
      const added = vale('c', 3000, '2026-10-21T12:00:00.000Z')
      saved.push(added)
      return { ok: true, data: added } as never
    })
    render(<ValesModal onClose={() => {}} storeId="s1" viewerRole="admin" viewerName="Admin" />)
    const list = await screen.findByRole('region', { name: 'Vales de la semana' })
    await waitFor(() => expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('vale b'))

    await user.click(screen.getByRole('tab', { name: 'Adelanto en efectivo' }))
    await user.type(screen.getAllByPlaceholderText('0')[0]!, '3000')
    await user.click(screen.getByRole('button', { name: 'Registrar vale' }))
    await waitFor(() => expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('vale c'))
    expect(within(list).getAllByRole('listitem')[0]).toHaveAttribute('data-just-added', 'true')
    expect(within(list).getAllByRole('listitem')[1]).not.toHaveAttribute('data-just-added')
  })
})
