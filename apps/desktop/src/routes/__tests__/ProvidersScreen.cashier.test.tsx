import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ProvidersScreen from '../ProvidersScreen'

const PROVIDERS = [
  { id: 'oso', name: 'Oso', total: 50000, confirmed: true, perStore: [
    { storeId: 'l1', storeName: 'Local 1', balance: 0 },
    { storeId: 'l2', storeName: 'Local 2', balance: 50000 },
  ] },
  { id: 'pollos', name: 'Pollos', total: 8000, confirmed: true, perStore: [{ storeId: 'l1', storeName: 'Local 1', balance: 8000 }] },
  { id: 'huevos', name: 'Huevos', total: 0, confirmed: true, perStore: [] },
]

function event(id: string, storeId: string, amount: number) {
  return { id, type: 'debt', amount, storeId, storeName: storeId === 'l1' ? 'Local 1' : 'Local 2', createdAt: '2026-12-20T15:00:00.000Z', createdByName: 'Ana', expenseId: null, notes: null }
}

describe('Proveedores desde la caja', () => {
  beforeEach(() => {
    window.hw = {
      getProvidersWithDebt: vi.fn().mockResolvedValue({ ok: true, data: PROVIDERS }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [
        { id: 'l1', name: 'Local 1', archivedAt: null }, { id: 'l2', name: 'Local 2', archivedAt: null },
      ] }),
      getProviderDebtHistory: vi.fn().mockResolvedValue({ ok: true, data: {
        openings: [], confirmed: true, events: [event('a', 'l2', 50000)],
      } }),
      onDebtSyncUpdated: vi.fn(() => () => {}),
      getUiSettings: vi.fn().mockResolvedValue({ ok: false }),
      onUiSettingsChanged: vi.fn(() => () => {}),
    } as unknown as typeof window.hw
  })

  it('abre en el local del turno, con los que están al día, y no abre ninguna cuenta sola', async () => {
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} canManageDebt={false} shiftStoreId="l1" />)

    expect(within(await screen.findByRole('button', { name: /Pollos/ })).getByText(/8\.000/)).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /Oso/ })).getByText('Al día')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /Huevos/ })).getByText('Al día')).toBeInTheDocument()
    expect(screen.getByText('Elegí un proveedor para ver su cuenta.')).toBeInTheDocument()
    expect(window.hw.getProviderDebtHistory).not.toHaveBeenCalled()
  })

  it('al elegir el otro local cambian la lista y la cuenta, sin volver a leer', async () => {
    const user = userEvent.setup()
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} canManageDebt={false} shiftStoreId="l1" />)

    await user.click(await screen.findByRole('button', { name: /Oso/ }))
    expect(await screen.findByText('Saldo — Local 1')).toBeInTheDocument()
    expect(screen.queryByRole('tablist', { name: 'Local del historial' })).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Local' }))
    await user.click(screen.getByRole('option', { name: 'Local 2' }))
    expect(screen.getByText('Saldo — Local 2')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /Oso/ })).getByText(/50\.000/)).toBeInTheDocument()
    expect(window.hw.getProviderDebtHistory).toHaveBeenCalledTimes(1)
  })

  it('la cajera solo mira: sin crear, editar, eliminar ni tocar la deuda', async () => {
    const user = userEvent.setup()
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} canManageDebt={false} shiftStoreId="l2" />)

    await user.click(await screen.findByRole('button', { name: /Oso/ }))
    const account = screen.getByRole('region', { name: 'Cuenta del proveedor' })
    expect(await within(account).findByText('Saldo — Local 2')).toBeInTheDocument()
    expect(within(account).queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: '+ Nuevo' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Eliminados' })).toBeNull()
  })
})
