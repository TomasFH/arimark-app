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
      listOwedProviders: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getInitStatus: vi.fn().mockResolvedValue({ ok: true, data: { businessName: 'Prueba' } }),
      getProviderDebt: vi.fn(async ({ storeId }: { storeId: string }) => ({ ok: true, data: { balance: storeId === 'l2' ? 50000 : 0, lastEventNotes: null, confirmed: true } })),
      payProviderFromShift: vi.fn().mockResolvedValue({ ok: true, data: { expenseId: 'e1' } }),
      settleProviderDebt: vi.fn().mockResolvedValue({ ok: true, data: { eventId: 'v1' } }),
      getUserOpenShift: vi.fn().mockResolvedValue({ ok: true, data: null }),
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

  it('la cajera solo puede saldar: sin crear, editar, eliminar, registrar ni ajustar', async () => {
    const user = userEvent.setup()
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} canManageDebt={false} shiftStoreId="l2" />)

    await user.click(await screen.findByRole('button', { name: /Oso/ }))
    const account = screen.getByRole('region', { name: 'Cuenta del proveedor' })
    expect(await within(account).findByText('Saldo — Local 2')).toBeInTheDocument()
    expect(within(account).getAllByRole('button').map(b => b.textContent)).toEqual(['Saldar deuda'])
    expect(screen.queryByRole('button', { name: '+ Nuevo' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Eliminados' })).toBeNull()
  })

  async function openAccount(props: { canManageDebt: boolean; shiftStoreId?: string }) {
    const user = userEvent.setup()
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} {...props} />)
    await user.click(await screen.findByRole('button', { name: /Oso/ }))
    const account = screen.getByRole('region', { name: 'Cuenta del proveedor' })
    await within(account).findAllByText(/^Saldo/)
    return { user, account }
  }

  it('la cajera salda con la plata de la caja, con el proveedor ya elegido', async () => {
    const { user, account } = await openAccount({ canManageDebt: false, shiftStoreId: 'l2' })
    await user.click(within(account).getByRole('button', { name: 'Saldar deuda' }))
    expect(screen.getByLabelText('Proveedor')).toHaveValue('Oso')

    await user.click(await screen.findByRole('button', { name: 'Todo' }))
    await user.click(screen.getByRole('button', { name: 'Registrar pago' }))
    expect(window.hw.payProviderFromShift).toHaveBeenCalledWith(expect.objectContaining({
      providerId: 'oso', allocations: [{ storeId: 'l2', amount: 50000 }],
    }))
    expect(window.hw.settleProviderDebt).not.toHaveBeenCalled()
    // El comprobante queda a la vista aunque la cuenta de atrás se actualice.
    expect(await screen.findByText('Saldado ✓')).toBeInTheDocument()
    expect(window.hw.getProvidersWithDebt).toHaveBeenCalledTimes(2)
  })

  it('sin deuda en ese local, la cajera no ve el botón', async () => {
    const { account } = await openAccount({ canManageDebt: false, shiftStoreId: 'l1' })
    expect(within(account).queryByRole('button', { name: 'Saldar deuda' })).toBeNull()
  })

  it('al jefe en la caja se le pregunta: «De esta caja» descuenta del turno', async () => {
    const { user, account } = await openAccount({ canManageDebt: true, shiftStoreId: 'l2' })
    await user.click(within(account).getByRole('button', { name: 'Saldar deuda' }))
    expect(screen.getByText('¿De dónde sale la plata?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /De esta caja/ }))
    await user.click(await screen.findByRole('button', { name: 'Todo' }))
    await user.click(screen.getByRole('button', { name: 'Registrar pago' }))
    expect(window.hw.payProviderFromShift).toHaveBeenCalledTimes(1)
    expect(window.hw.settleProviderDebt).not.toHaveBeenCalled()
  })

  it('al jefe en la caja se le pregunta: «De afuera» no toca la caja', async () => {
    const { user, account } = await openAccount({ canManageDebt: true, shiftStoreId: 'l2' })
    await user.click(within(account).getByRole('button', { name: 'Saldar deuda' }))
    await user.click(screen.getByRole('button', { name: /De afuera/ }))
    await user.click(screen.getByRole('button', { name: 'Registrar pago' }))
    expect(window.hw.settleProviderDebt).toHaveBeenCalledWith({ providerId: 'oso', amount: 50000, storeId: 'l2' })
    expect(window.hw.payProviderFromShift).not.toHaveBeenCalled()
  })

  it('desde el panel, con una caja abierta, pregunta y paga con esa caja', async () => {
    window.hw.getUserOpenShift = vi.fn().mockResolvedValue({ ok: true, data: { shiftId: 'turno-l1', storeId: 'l1', shiftType: 'morning', openingCash: 0 } })
    const { user, account } = await openAccount({ canManageDebt: true })
    await user.click(within(account).getByRole('button', { name: 'Saldar deuda' }))
    await user.click(await screen.findByRole('button', { name: /De la caja de Local 1/ }))
    await user.click(await screen.findByRole('button', { name: 'Todo' }))
    expect(screen.getByText('Sale de la caja de Local 1')).toBeInTheDocument()
    expect(screen.getByText('Queda debiendo').parentElement).toHaveTextContent(/\$\s?0$/)
    await user.click(screen.getByRole('button', { name: 'Registrar pago' }))
    expect(window.hw.payProviderFromShift).toHaveBeenCalledWith(expect.objectContaining({ shiftId: 'turno-l1' }))
    expect(window.hw.settleProviderDebt).not.toHaveBeenCalled()
  })

  it('desde el panel, sin caja abierta, no se pregunta y no toca ninguna caja', async () => {
    const { user, account } = await openAccount({ canManageDebt: true })
    await user.click(within(account).getByRole('button', { name: 'Saldar deuda' }))
    await user.click(await screen.findByRole('button', { name: 'Registrar pago' }))
    expect(screen.queryByText('¿De dónde sale la plata?')).toBeNull()
    expect(window.hw.settleProviderDebt).toHaveBeenCalledTimes(1)
    expect(window.hw.payProviderFromShift).not.toHaveBeenCalled()
  })
})
