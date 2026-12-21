import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ProvidersScreen from '../ProvidersScreen'
import ProviderDebtHistoryModal from '../../components/ProviderDebtHistoryModal'

const OSO = { id: '6f736f', name: 'Oso', total: 0, perStore: [], confirmed: true }

const CAMARONES = 'a497ca07-3777-4855-be66-b6e47950886b'
const SAN_MARTIN = 'b5a1e2c0-1111-4222-8333-444455556666'

describe('ProvidersScreen — historial de Oso', () => {
  beforeEach(() => {
    window.hw = {
      getProvidersWithDebt: vi.fn().mockResolvedValue({
        ok: true,
        data: [{
          id: '6f736f',
          name: 'Oso',
          total: 0,
          perStore: [{ storeId: CAMARONES, storeName: 'Camarones', balance: 0 }],
        }],
      }),
      getProviderDebtHistory: vi.fn().mockResolvedValue({
        ok: true,
        data: [{
          id: 'f2da4f63-78dc-4ac2-96d7-9b5630fda6c3',
          type: 'payment',
          amount: 255978,
          storeId: CAMARONES,
          storeName: 'Camarones',
          createdAt: '2026-11-25T19:19:45.844Z',
          createdByName: 'Admin Prueba',
          expenseId: null,
          notes: 'Ajuste de admin (Admin Prueba): dejó el saldo en $ 0',
        }],
      }),
      getStores: vi.fn().mockResolvedValue({
        ok: true,
        data: [{ id: CAMARONES, name: 'Camarones', archivedAt: null }],
      }),
      getStoreLastSeen: vi.fn().mockResolvedValue({ ok: true, data: { lastSeenAt: null } }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
      setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
      onUiSettingsChanged: vi.fn(() => () => undefined),
    } as unknown as typeof window.hw
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('no se rompe si el historial llega como lista, sin openings', async () => {
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    expect(await screen.findByText(/dejó el saldo en/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Saldar deuda' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ajustar deuda' })).toBeInTheDocument()
  })

  it('la cajera ve el saldo y no los botones de saldar, registrar ni ajustar', async () => {
    window.hw.getProviderDebtHistory = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        openings: [],
        events: [{
          id: 'deuda-oso',
          type: 'debt',
          amount: 5000,
          storeId: CAMARONES,
          storeName: 'Camarones',
          createdAt: '2026-11-26T11:20:49.286Z',
          createdByName: 'Ana',
          expenseId: null,
          notes: null,
        }],
      },
    })
    render(
      <ProviderDebtHistoryModal provider={OSO} canManageDebt={false} onClose={vi.fn()} />,
    )

    expect(await screen.findByText('Saldo actual (total)')).toBeInTheDocument()
    expect(screen.getAllByText(/5\.000/).length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Saldar deuda' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Registrar deuda' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Ajustar deuda' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tablist', { name: 'Estado de los proveedores' })).not.toBeInTheDocument()
    expect(window.hw.getProvidersWithDebt).not.toHaveBeenCalled()
    expect(window.hw.getProviderDebtHistory).toHaveBeenCalledWith({ providerId: '6f736f' })
  })

  it('el corte se lee como saldo anterior a la fecha en que arranca la lista', async () => {
    window.hw.getProviderDebtHistory = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        openings: [{
          storeId: CAMARONES,
          storeName: 'Camarones',
          balance: 1000,
          hasCheckpoint: true,
          checkpointAt: '2026-11-20T00:00:00.000Z',
        }],
        events: [{
          id: 'deuda-oso',
          type: 'debt',
          amount: 5000,
          storeId: CAMARONES,
          storeName: 'Camarones',
          createdAt: '2026-11-26T15:00:00.000Z',
          createdByName: 'Ana',
          expenseId: null,
          notes: null,
        }],
      },
    })
    render(
      <ProviderDebtHistoryModal provider={OSO} canManageDebt={false} onClose={vi.fn()} />,
    )
    expect(await screen.findByText('Saldo anterior al 26/11')).toBeInTheDocument()
  })

  it('desde Mercadería recibida abre en el local de la sesión y se puede cambiar', async () => {
    const user = userEvent.setup()
    window.hw.getStores = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        { id: SAN_MARTIN, name: 'San Martín', archivedAt: null },
        { id: CAMARONES, name: 'Camarones', archivedAt: null },
      ],
    })
    window.hw.getProviderDebtHistory = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        openings: [],
        events: [
          {
            id: 'deuda-sm',
            type: 'debt',
            amount: 1000,
            storeId: SAN_MARTIN,
            storeName: 'San Martín',
            createdAt: '2026-11-26T11:00:00.000Z',
            createdByName: 'Ana',
            expenseId: null,
            notes: null,
          },
          {
            id: 'deuda-cam',
            type: 'debt',
            amount: 2000,
            storeId: CAMARONES,
            storeName: 'Camarones',
            createdAt: '2026-11-26T12:00:00.000Z',
            createdByName: 'Ana',
            expenseId: null,
            notes: null,
          },
        ],
      },
    })
    render(
      <ProviderDebtHistoryModal provider={OSO} initialStoreId={SAN_MARTIN} canManageDebt={false} onClose={vi.fn()} />,
    )

    const tabs = await screen.findByRole('tablist', { name: 'Local del historial' })
    expect(within(tabs).getByRole('tab', { name: 'San Martín' })).toHaveAttribute('aria-selected', 'true')
    expect(within(tabs).getByRole('tab', { name: 'Todos' })).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByText('Saldo — San Martín')).toBeInTheDocument()

    await user.click(within(tabs).getByRole('tab', { name: 'Todos' }))
    expect(within(tabs).getByRole('tab', { name: 'Todos' })).toHaveAttribute('aria-selected', 'true')
    expect(within(tabs).getByRole('tab', { name: 'San Martín' })).toHaveAttribute('aria-selected', 'false')
  })

  it('si en Mercadería se miraba otro local, la cuenta abre en ese local', async () => {
    window.hw.getStores = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        { id: SAN_MARTIN, name: 'San Martín', archivedAt: null },
        { id: CAMARONES, name: 'Camarones', archivedAt: null },
      ],
    })
    window.hw.getProviderDebtHistory = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        openings: [],
        events: [
          { id: 'deuda-sm', type: 'debt', amount: 1000, storeId: SAN_MARTIN, storeName: 'San Martín', createdAt: '2026-11-26T11:00:00.000Z', createdByName: 'Ana', expenseId: null, notes: null },
          { id: 'deuda-cam', type: 'debt', amount: 2000, storeId: CAMARONES, storeName: 'Camarones', createdAt: '2026-11-26T12:00:00.000Z', createdByName: 'Ana', expenseId: null, notes: null },
        ],
      },
    })
    render(
      <ProviderDebtHistoryModal provider={OSO} initialStoreId={CAMARONES} canManageDebt={false} onClose={vi.fn()} />,
    )

    const tabs = await screen.findByRole('tablist', { name: 'Local del historial' })
    expect(within(tabs).getByRole('tab', { name: 'Camarones' })).toHaveAttribute('aria-selected', 'true')
    expect(within(tabs).getByRole('tab', { name: 'San Martín' })).toHaveAttribute('aria-selected', 'false')
  })

  it('el admin desde el hub abre el historial en Todos', async () => {
    window.hw.getStores = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        { id: SAN_MARTIN, name: 'San Martín', archivedAt: null },
        { id: CAMARONES, name: 'Camarones', archivedAt: null },
      ],
    })
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} />)

    const tabs = await screen.findByRole('tablist', { name: 'Local del historial' })
    expect(within(tabs).getByRole('tab', { name: 'Todos' })).toHaveAttribute('aria-selected', 'true')
    expect(within(tabs).getByRole('tab', { name: 'Camarones' })).toHaveAttribute('aria-selected', 'false')
  })

  it('con el saldo sin confirmar avisa, deja saldar y no deja ajustar', async () => {
    window.hw.onDebtSyncUpdated = vi.fn(() => () => undefined)
    window.hw.getProviderDebtHistory = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        openings: [],
        events: [{
          id: 'deuda-vieja', type: 'debt', amount: 1_780_914, storeId: CAMARONES, storeName: 'Camarones',
          createdAt: '2026-10-22T12:00:00.000Z', createdByName: 'Ana', expenseId: null, notes: null,
        }],
        confirmed: false,
        unconfirmedBalances: [{ storeId: CAMARONES, balance: 0 }],
      },
    })
    render(
      <ProviderDebtHistoryModal provider={OSO} onClose={vi.fn()} />,
    )
    expect(await screen.findByText(/No se puede ajustar ni compensar hasta que vuelva/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Saldar deuda' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Ajustar deuda' })).toBeDisabled()
    // El saldo que se muestra es el último confirmado, no la suma de la historia.
    expect(screen.getAllByText('Sin deuda').length).toBeGreaterThan(0)
    expect(window.hw.onDebtSyncUpdated).toHaveBeenCalled()
  })

  it('Ajustar deuda manda el saldo final y la PC calcula la diferencia', async () => {
    const user = userEvent.setup()
    window.hw.adjustProviderDebt = vi.fn().mockResolvedValue({ ok: true, data: { eventId: 'e1' } })
    window.hw.getProviderDebtHistory = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        openings: [],
        events: [{
          id: 'deuda-oso', type: 'debt', amount: 5000, storeId: CAMARONES, storeName: 'Camarones',
          createdAt: '2026-11-26T11:20:49.286Z', createdByName: 'Ana', expenseId: null, notes: null,
        }],
        confirmed: true,
      },
    })
    render(
      <ProviderDebtHistoryModal provider={OSO} onClose={vi.fn()} />,
    )
    await user.click(await screen.findByRole('button', { name: 'Ajustar deuda' }))
    await user.click(screen.getByRole('button', { name: 'Cero' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar ajuste' }))
    expect(window.hw.adjustProviderDebt).toHaveBeenCalledWith({
      providerId: '6f736f', storeId: CAMARONES, targetBalance: 0,
    })
  })

  it('Ajustar deuda avisa si la caja del local no se conecta hace rato', async () => {
    const user = userEvent.setup()
    window.hw.getStoreLastSeen = vi.fn().mockResolvedValue({
      ok: true,
      data: { lastSeenAt: new Date(Date.now() - 3 * 60 * 60_000).toISOString() },
    })
    window.hw.getProviderDebtHistory = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        openings: [],
        events: [{
          id: 'deuda-oso', type: 'debt', amount: 5000, storeId: CAMARONES, storeName: 'Camarones',
          createdAt: '2026-11-26T11:20:49.286Z', createdByName: 'Ana', expenseId: null, notes: null,
        }],
        confirmed: true,
      },
    })
    render(
      <ProviderDebtHistoryModal provider={OSO} onClose={vi.fn()} />,
    )
    await user.click(await screen.findByRole('button', { name: 'Ajustar deuda' }))
    expect(await screen.findByText(/Camarones se conectó por última vez el .*Puede tener pagos sin subir/)).toBeInTheDocument()
    expect(window.hw.getStoreLastSeen).toHaveBeenCalledWith({ storeId: CAMARONES })
  })

  it('Ajustar deuda no avisa si la caja se conectó hace poco', async () => {
    const user = userEvent.setup()
    window.hw.getStoreLastSeen = vi.fn().mockResolvedValue({
      ok: true,
      data: { lastSeenAt: new Date(Date.now() - 5 * 60_000).toISOString() },
    })
    window.hw.getProviderDebtHistory = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        openings: [],
        events: [{
          id: 'deuda-oso', type: 'debt', amount: 5000, storeId: CAMARONES, storeName: 'Camarones',
          createdAt: '2026-11-26T11:20:49.286Z', createdByName: 'Ana', expenseId: null, notes: null,
        }],
        confirmed: true,
      },
    })
    render(
      <ProviderDebtHistoryModal provider={OSO} onClose={vi.fn()} />,
    )
    await user.click(await screen.findByRole('button', { name: 'Ajustar deuda' }))
    await vi.waitFor(() => expect(window.hw.getStoreLastSeen).toHaveBeenCalled())
    expect(screen.queryByText(/Puede tener pagos sin subir/)).not.toBeInTheDocument()
  })
})

describe('ProvidersScreen — lista con cuenta al costado', () => {
  beforeEach(() => {
    window.hw = {
      getProvidersWithDebt: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { id: 'p1', name: 'Oso', phone: '1112345678', total: 0, perStore: [] },
          { id: 'p2', name: 'Guido', phone: null, total: 2327992, perStore: [{ storeId: CAMARONES, storeName: 'Camarones', balance: 2327992 }] },
        ],
      }),
      getProviderDebtHistory: vi.fn().mockResolvedValue({ ok: true, data: { openings: [], events: [], confirmed: true } }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getStoreLastSeen: vi.fn().mockResolvedValue({ ok: true, data: { lastSeenAt: null } }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
      setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
      onUiSettingsChanged: vi.fn(() => () => undefined),
    } as unknown as typeof window.hw
  })

  it('abre la cuenta del primero (el que más debe) sin ventana nueva', async () => {
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    const panel = await screen.findByRole('region', { name: 'Cuenta del proveedor' })
    expect(await within(panel).findByRole('heading', { name: 'Guido' })).toBeInTheDocument()
    expect(window.hw.getProviderDebtHistory).toHaveBeenCalledWith({ providerId: 'p2' })
  })

  it('al tocar otro proveedor, el panel muestra su cuenta', async () => {
    const user = userEvent.setup()
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /Oso/ }))
    const panel = screen.getByRole('region', { name: 'Cuenta del proveedor' })
    expect(await within(panel).findByRole('heading', { name: 'Oso' })).toBeInTheDocument()
  })

  it('el buscador filtra por nombre y por teléfono', async () => {
    const user = userEvent.setup()
    render(<ProvidersScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    const box = await screen.findByRole('searchbox', { name: 'Buscar proveedor' })
    await user.type(box, 'gui')
    expect(screen.queryByRole('button', { name: /Oso/ })).not.toBeInTheDocument()
    await user.clear(box)
    await user.type(box, '1234')
    expect(screen.getByRole('button', { name: /Oso/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Guido/ })).not.toBeInTheDocument()
    await user.clear(box)
    await user.type(box, 'zzz')
    expect(screen.getByText('Ningún proveedor coincide con la búsqueda.')).toBeInTheDocument()
  })
})
