import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DebtsScreen from '../DebtsScreen'
import type { CustomerDebtSummary, DebtEventRow } from '../../types/hw-api'

function event(id: string, customerId: string, amount: number, extra: Partial<DebtEventRow> = {}): DebtEventRow {
  return {
    id,
    customerId,
    customerName: '',
    saleId: null,
    storeId: 'store-001',
    eventType: amount >= 0 ? 'created' : 'partial_payment',
    amount,
    dueDate: null,
    notes: null,
    paymentMethod: null,
    createdAt: '2026-11-29T15:00:00.000Z',
    createdBy: 'u1',
    createdByName: 'Ana',
    deviceHint: null,
    ...extra,
  }
}

function account(name: string, balance: number, events: DebtEventRow[] = []): CustomerDebtSummary {
  return {
    customerId: `id-${name}`,
    customerName: name,
    customerDni: null,
    customerPhone: null,
    storeId: 'store-001',
    storeName: 'San Martín',
    balance,
    openingBalance: 0,
    lastEventAt: events[0]?.createdAt ?? '2026-11-01T12:00:00.000Z',
    events,
    confirmed: true,
  }
}

const accounts = [
  account('Jorge', 70_000, [event('e1', 'id-Jorge', 70_000)]),
  account('Andrés', 8_000, [event('e2', 'id-Andrés', 8_000)]),
  account('Prueba', 0, [
    event('e3', 'id-Prueba', 50_000, { createdAt: '2026-11-28T10:00:00.000Z' }),
    event('e4', 'id-Prueba', -50_000, { eventType: 'cancelled', notes: 'Error de carga', createdAt: '2026-11-28T11:00:00.000Z' }),
  ]),
  account('Roque', -2_000),
]

describe('DebtsScreen — tablero', () => {
  beforeEach(() => {
    window.hw = {
      getDebts: vi.fn().mockResolvedValue({ ok: true, data: accounts }),
      onDebtSyncUpdated: vi.fn(() => () => {}),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getCustomerDebtHistory: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          moves: [
            // La primera página repite lo que ya está en la PC.
            { id: 'e3', eventType: 'created', amount: 50_000, createdAt: '2026-11-28T10:00:00.000Z', shiftId: null, createdBy: 'u1', createdByName: 'Ana', notes: null },
            { id: 'viejo', eventType: 'paid', amount: -12_000, createdAt: '2026-08-02T10:00:00.000Z', shiftId: null, createdBy: 'u2', createdByName: 'Carla', notes: 'Pagó todo' },
          ],
          hasMore: false,
        },
      }),
    } as unknown as typeof window.hw
  })

  it('pide también a los que están al día, y de entrada muestra solo a los que deben, el que más debe arriba', async () => {
    render(<DebtsScreen />)
    await waitFor(() => expect(window.hw.getDebts).toHaveBeenCalledWith({ includeSettled: true }))
    const names = (await screen.findAllByRole('button', { name: /^(Jorge|Andrés|Prueba|Roque)$/ })).map(b => b.textContent)
    expect(names).toEqual(['Jorge', 'Andrés'])
    expect(screen.getByRole('radio', { name: /Deben/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('Elegí un cliente de la lista')).toBeInTheDocument()
  })

  it('el buscador encuentra a un cliente al día y su ficha muestra los movimientos con el motivo', async () => {
    const user = userEvent.setup()
    render(<DebtsScreen />)
    await screen.findByRole('button', { name: 'Jorge' })
    await user.type(screen.getByRole('searchbox', { name: 'Buscar cliente' }), 'prue')
    expect(screen.queryByRole('button', { name: 'Jorge' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Prueba' }))
    const panel = screen.getByRole('region', { name: 'Cuenta de Prueba' })
    expect(within(panel).getByText('al día')).toBeInTheDocument()
    expect(within(panel).getByText('Deuda cancelada')).toBeInTheDocument()
    expect(within(panel).getByText('Error de carga · Ana')).toBeInTheDocument()
    // Al día: no se ofrece cobrar ni cancelar.
    expect(within(panel).queryByRole('button', { name: 'Registrar pago' })).not.toBeInTheDocument()
  })

  it('con las flechas pasa de un cliente al otro', async () => {
    const user = userEvent.setup()
    render(<DebtsScreen />)
    await user.click(await screen.findByRole('button', { name: 'Jorge' }))
    expect(screen.getByRole('region', { name: 'Cuenta de Jorge' })).toBeInTheDocument()
    await user.keyboard('{ArrowDown}')
    expect(screen.getByRole('region', { name: 'Cuenta de Andrés' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Andrés' })).toHaveFocus()
  })

  it('«Todos» muestra a todos y «A favor» al que tiene saldo a favor', async () => {
    const user = userEvent.setup()
    render(<DebtsScreen />)
    await screen.findByRole('button', { name: 'Jorge' })
    await user.click(screen.getByRole('radio', { name: /Todos/ }))
    expect(screen.getByRole('button', { name: 'Prueba' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Roque' })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /A favor/ }))
    expect(screen.queryByRole('button', { name: 'Jorge' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Roque' })).toBeInTheDocument()
  })

  it('el admin pide los movimientos viejos a la nube solo al tocar, sin repetir los de la PC', async () => {
    const user = userEvent.setup()
    render(<DebtsScreen isAdmin />)
    await user.click(await screen.findByRole('button', { name: 'Jorge' }))
    expect(window.hw.getCustomerDebtHistory).not.toHaveBeenCalled()
    await user.click(screen.getByRole('radio', { name: /Todos/ }))
    await user.click(screen.getByRole('button', { name: 'Prueba' }))
    await user.click(screen.getByRole('button', { name: 'Ver movimientos más viejos' }))
    expect(window.hw.getCustomerDebtHistory).toHaveBeenCalledWith({ customerId: 'id-Prueba', storeId: 'store-001', more: false })
    const panel = screen.getByRole('region', { name: 'Cuenta de Prueba' })
    expect(await within(panel).findByText('Pagó todo · Carla')).toBeInTheDocument()
    expect(within(panel).getAllByText('Deuda registrada')).toHaveLength(1)
    expect(within(panel).getByText('No hay más movimientos.')).toBeInTheDocument()
  })

  it('la cajera no ve el botón de movimientos viejos', async () => {
    const user = userEvent.setup()
    render(<DebtsScreen />)
    await user.click(await screen.findByRole('button', { name: 'Jorge' }))
    expect(screen.queryByRole('button', { name: 'Ver movimientos más viejos' })).not.toBeInTheDocument()
  })
})
