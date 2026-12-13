import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resolveMerchVisitLine } from '@carniceria/shared'
import IngresosScreen from '../IngresosScreen'

const EMPTY_BOOK = {
  rubros: [],
  paid: 0,
  cashOut: 0,
  debt: 0,
  providers: [],
  warning: null,
}

describe('IngresosScreen — local inicial', () => {
  beforeEach(() => {
    window.hw = {
      getStores: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { id: 'store-sm', name: 'San Martín' },
          { id: 'store-cam', name: 'Camarones' },
        ],
      }),
      listMerchWeek: vi.fn().mockResolvedValue({ ok: true, data: EMPTY_BOOK }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
      setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
      onUiSettingsChanged: vi.fn(() => () => undefined),
    } as unknown as typeof window.hw
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('desde el POS abre en el local del turno y se puede pasar a Todos', async () => {
    const user = userEvent.setup()
    render(
      <IngresosScreen
        onBack={vi.fn()}
        onLogout={vi.fn()}
        canPriceMediaRes={false}
        initialStoreId="store-sm"
      />,
    )

    const storeButton = await screen.findByRole('button', { name: 'Local' })
    expect(storeButton).toHaveTextContent('San Martín')
    expect(window.hw.listMerchWeek).toHaveBeenCalledWith(expect.objectContaining({ storeIdFilter: 'store-sm' }))

    await user.click(storeButton)
    await user.click(screen.getByRole('option', { name: 'Todos los locales' }))
    expect(window.hw.listMerchWeek).toHaveBeenCalledWith(expect.objectContaining({ storeIdFilter: 'all' }))
  })

  it('desde el hub abre en Todos los locales', async () => {
    render(<IngresosScreen onBack={vi.fn()} onLogout={vi.fn()} canPriceMediaRes />)
    expect(await screen.findByRole('button', { name: 'Local' })).toHaveTextContent('Todos los locales')
    expect(window.hw.listMerchWeek).toHaveBeenCalledWith(expect.objectContaining({ storeIdFilter: 'all' }))
  })

  it('una visita puntual no queda escondida por el local del turno', async () => {
    render(
      <IngresosScreen
        onBack={vi.fn()}
        onLogout={vi.fn()}
        canPriceMediaRes={false}
        initialStoreId="store-sm"
        focusVisit={{ id: 'visita-1', createdAt: new Date().toISOString() }}
      />,
    )
    expect(await screen.findByRole('button', { name: 'Local' })).toHaveTextContent('Todos los locales')
    expect(window.hw.listMerchWeek).toHaveBeenCalledWith(expect.objectContaining({ storeIdFilter: 'all' }))
  })
})

function vacio(kg: number) {
  const resolved = resolveMerchVisitLine({
    productId: 'p-vacio', name: 'Vacío', catalogUnit: 'kg', purchasePackLabel: null, purchasePackContents: null,
    kg, packCount: null, count: null, weightsKg: [], unitCost: 10_000,
  }, { id: `vacio-${kg}`, sortOrder: 0 })
  if (!resolved.ok) throw new Error(resolved.error)
  return resolved.line
}

describe('IngresosScreen — visita corregida', () => {
  it('muestra lo de antes tachado en la misma visita', async () => {
    const createdAt = new Date().toISOString()
    const delivery = {
      id: 'visita-1',
      createdAt,
      createdByName: 'Ana',
      storeId: 'store-sm',
      storeName: 'San Martín',
      notes: null,
      lines: [vacio(8)],
      paid: 80_000,
      oldDebtSettled: 0,
      cashOut: 80_000,
      debt: 0,
      revision: {
        reason: 'Se cargó mal el peso',
        byName: 'Ana',
        at: createdAt,
        voided: false,
        originalTotal: 100_000,
        originalLines: [vacio(10)],
      },
    }
    window.hw = {
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [{ id: 'store-sm', name: 'San Martín' }] }),
      listMerchWeek: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          ...EMPTY_BOOK,
          providers: [{ providerId: 'oso', providerName: 'Oso', paid: 80_000, cashOut: 80_000, debt: 0, deliveries: [delivery] }],
        },
      }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
      setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
      onUiSettingsChanged: vi.fn(() => () => undefined),
    } as unknown as typeof window.hw

    render(
      <IngresosScreen
        onBack={vi.fn()}
        onLogout={vi.fn()}
        canPriceMediaRes={false}
        focusVisit={{ id: 'visita-1', createdAt }}
      />,
    )
    expect(await screen.findByLabelText(/Antes de la corrección: Vacío/)).toHaveClass('line-through')
    expect(screen.getAllByTitle(/Antes: \$\s?100\.000/).length).toBeGreaterThan(0)
  })
})

describe('IngresosScreen — ver cuenta', () => {
  it('pasa el local que se está mirando al abrir la cuenta', async () => {
    const user = userEvent.setup()
    const createdAt = new Date().toISOString()
    const delivery = {
      id: 'visita-1', createdAt, createdByName: 'Ana', storeId: 'store-cam', storeName: 'Camarones',
      notes: null, lines: [vacio(8)], paid: 80_000, oldDebtSettled: 0, cashOut: 80_000, debt: 0, revision: null,
    }
    window.hw = {
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [{ id: 'store-sm', name: 'San Martín' }, { id: 'store-cam', name: 'Camarones' }] }),
      listMerchWeek: vi.fn().mockResolvedValue({
        ok: true,
        data: { ...EMPTY_BOOK, providers: [{ providerId: 'oso', providerName: 'Oso', paid: 80_000, cashOut: 80_000, debt: 0, deliveries: [delivery] }] },
      }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
      setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
      onUiSettingsChanged: vi.fn(() => () => undefined),
    } as unknown as typeof window.hw
    const onOpenAccount = vi.fn()
    render(
      <IngresosScreen onBack={vi.fn()} onLogout={vi.fn()} canPriceMediaRes={false} initialStoreId="store-sm" onOpenAccount={onOpenAccount} />,
    )

    await user.click(await screen.findByRole('button', { name: 'Local' }))
    await user.click(screen.getByRole('option', { name: 'Camarones' }))
    await user.click(await screen.findByRole('button', { name: 'Ver cuenta de Oso' }))
    expect(onOpenAccount).toHaveBeenCalledWith({ providerId: 'oso', providerName: 'Oso', storeId: 'store-cam' })
  })
})
