import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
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
  it('abre la cuenta ahí mismo, en el local que se está mirando, y al cerrarla sigue en Mercadería', async () => {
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
      getProviderDebtHistory: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          openings: [],
          events: [
            { id: 'd-cam', type: 'debt', amount: 5000, storeId: 'store-cam', storeName: 'Camarones', createdAt, createdByName: 'Ana', expenseId: null, notes: null },
            { id: 'd-sm', type: 'debt', amount: 7000, storeId: 'store-sm', storeName: 'San Martín', createdAt, createdByName: 'Ana', expenseId: null, notes: null },
          ],
        },
      }),
      getStoreLastSeen: vi.fn().mockResolvedValue({ ok: true, data: { lastSeenAt: null } }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
      setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
      onUiSettingsChanged: vi.fn(() => () => undefined),
    } as unknown as typeof window.hw
    render(
      <IngresosScreen onBack={vi.fn()} onLogout={vi.fn()} canPriceMediaRes={false} initialStoreId="store-sm" />,
    )

    await user.click(await screen.findByRole('button', { name: 'Local' }))
    await user.click(screen.getByRole('option', { name: 'Camarones' }))
    await user.click(await screen.findByRole('button', { name: 'Ver cuenta de Oso' }))

    expect(window.hw.getProviderDebtHistory).toHaveBeenCalledWith({ providerId: 'oso' })
    const tabs = await screen.findByRole('tablist', { name: 'Local del historial' })
    expect(within(tabs).getByRole('tab', { name: 'Camarones' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.queryByRole('button', { name: 'Saldar deuda' })).not.toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Cerrar' })[0])
    expect(screen.queryByRole('tablist', { name: 'Local del historial' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ver cuenta de Oso' })).toBeInTheDocument()
  })
})

describe('IngresosScreen — la cuenta de la cajera', () => {
  function guidoBook(extra: Record<string, unknown>, oldVisit: Record<string, unknown> | null = null) {
    const createdAt = new Date().toISOString()
    const guido = {
      id: 'visita-guido', createdAt, createdByName: 'Ana', storeId: 'store-cam', storeName: 'Camarones',
      notes: null, lines: [vacio(118.73)], paid: 1_300_000, oldDebtSettled: 112_700, cashOut: 1_300_000, debt: 0,
      debtBefore: 2_440_692, debtAfter: 2_327_992, debtConfirmed: true, revision: null, ...extra,
    }
    const deliveries = oldVisit ? [guido, { ...guido, id: 'visita-vieja', ...oldVisit }] : [guido]
    window.hw = {
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [{ id: 'store-cam', name: 'Camarones' }] }),
      listMerchWeek: vi.fn().mockResolvedValue({
        ok: true,
        data: { ...EMPTY_BOOK, providers: [{ providerId: 'guido', providerName: 'Guido', paid: 1_300_000, cashOut: 1_300_000, debt: 0, deliveries }] },
      }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
      setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
      onUiSettingsChanged: vi.fn(() => () => undefined),
    } as unknown as typeof window.hw
    return createdAt
  }

  it('cada visita muestra deuda anterior, entró, se pagó y deuda que queda (caso Guido)', async () => {
    const createdAt = guidoBook({})
    render(
      <IngresosScreen onBack={vi.fn()} onLogout={vi.fn()} canPriceMediaRes={false} focusVisit={{ id: 'visita-guido', createdAt }} />,
    )
    for (const name of ['Deuda anterior', 'Entró', 'Se pagó', 'Deuda que queda']) {
      expect(await screen.findByText(name)).toBeInTheDocument()
    }
    expect(screen.queryByText('Quedó debiendo')).not.toBeInTheDocument()
    expect(screen.getAllByTitle(/2\.440\.692/)).toHaveLength(1)
    expect(screen.getAllByTitle(/2\.327\.992/)).toHaveLength(1)
    // Se pagó de verdad, en la visita y en el día.
    expect(screen.getAllByTitle(/1\.300\.000/)).toHaveLength(2)
    expect(screen.getByText(/fue a deuda vieja/)).toHaveTextContent(/112\.700/)
    expect(screen.queryByText('sin confirmar')).not.toBeInTheDocument()
  })

  it('la visita vieja no inventa la deuda y la cargada sin internet avisa', async () => {
    const createdAt = guidoBook({ debtConfirmed: false }, { debtBefore: null, debtAfter: null, debtConfirmed: true, oldDebtSettled: 0 })
    render(
      <IngresosScreen onBack={vi.fn()} onLogout={vi.fn()} canPriceMediaRes={false} focusVisit={{ id: 'visita-guido', createdAt }} />,
    )
    expect(await screen.findAllByText('sin confirmar')).toHaveLength(2)
    expect(screen.getAllByText('—')).toHaveLength(2)
  })

  it('un saldo a favor se dice así', async () => {
    const createdAt = guidoBook({ debtAfter: -50_000 })
    render(
      <IngresosScreen onBack={vi.fn()} onLogout={vi.fn()} canPriceMediaRes={false} focusVisit={{ id: 'visita-guido', createdAt }} />,
    )
    expect(await screen.findByText(/A favor .*50\.000/)).toBeInTheDocument()
  })
})
