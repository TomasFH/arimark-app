import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DebtsScreen from '../DebtsScreen'
import type { CustomerDebtSummary } from '../../types/hw-api'

const CUSTOMER_ID = 'bbbbbbbb-0000-0000-0000-000000000001'

function debt(): CustomerDebtSummary {
  return {
    customerId: CUSTOMER_ID,
    customerName: 'Cliente Fiado',
    customerDni: null,
    customerPhone: null,
    storeId: 'store-001',
    storeName: 'Local A',
    balance: 15000,
    openingBalance: 0,
    lastEventAt: '2026-11-29T15:00:00.000Z',
    events: [{
      id: 'evt-1',
      customerId: CUSTOMER_ID,
      customerName: 'Cliente Fiado',
      saleId: null,
      storeId: 'store-001',
      eventType: 'created',
      amount: 15000,
      dueDate: null,
      notes: null,
      paymentMethod: null,
      createdAt: '2026-11-29T15:00:00.000Z',
      createdBy: 'user-001',
      createdByName: 'Ana',
      deviceHint: 'CAJA-LOCAL-A/win32/x64',
    }, {
      id: 'evt-0',
      customerId: CUSTOMER_ID,
      customerName: 'Cliente Fiado',
      saleId: null,
      storeId: 'store-001',
      eventType: 'created',
      amount: 0,
      dueDate: null,
      notes: null,
      paymentMethod: null,
      createdAt: '2026-11-28T15:00:00.000Z',
      createdBy: 'uid-desconocido',
      createdByName: null,
      deviceHint: null,
    }],
  }
}

describe('DebtsScreen — cancelar una deuda', () => {
  let cancelDebt: ReturnType<typeof vi.fn>

  beforeEach(() => {
    cancelDebt = vi.fn().mockResolvedValue({ ok: true, data: undefined })
    window.hw = {
      getDebts: vi.fn().mockResolvedValue({ ok: true, data: [debt()] }),
      onDebtSyncUpdated: vi.fn(() => () => {}),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      cancelDebt,
    } as unknown as typeof window.hw
  })

  async function openCancelModal() {
    const user = userEvent.setup()
    render(<DebtsScreen />)
    await screen.findByText('Cliente Fiado')
    await user.click(screen.getByRole('button', { name: 'Más acciones' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Cancelar deuda' }))
    return user
  }

  it('sin motivo no deja seguir', async () => {
    await openCancelModal()
    const confirm = screen.getByRole('button', { name: 'Cancelar la deuda' })
    expect(confirm).toBeDisabled()
    expect(screen.getByText('Escribí por qué se cancela para poder seguir.')).toBeInTheDocument()
    expect(cancelDebt).not.toHaveBeenCalled()
  })

  it('manda el motivo escrito al confirmar', async () => {
    const user = await openCancelModal()
    await user.type(screen.getByLabelText('Motivo'), '  Error de carga ')
    await user.click(screen.getByRole('button', { name: 'Cancelar la deuda' }))
    await user.click(screen.getByRole('button', { name: 'Sí, cancelar' }))
    await waitFor(() => expect(cancelDebt).toHaveBeenCalledWith({
      customerId: CUSTOMER_ID,
      storeId: 'store-001',
      reason: 'Error de carga',
    }))
  })

  it('muestra quién hizo cada movimiento y no la PC', async () => {
    const user = userEvent.setup()
    render(<DebtsScreen />)
    await user.click(await screen.findByText('Cliente Fiado'))
    expect(await screen.findByText(/· Ana$/)).toBeInTheDocument()
    expect(screen.getByText(/· Usuario desconocido$/)).toBeInTheDocument()
    expect(screen.queryByText(/CAJA-LOCAL-A/)).not.toBeInTheDocument()
  })
})
