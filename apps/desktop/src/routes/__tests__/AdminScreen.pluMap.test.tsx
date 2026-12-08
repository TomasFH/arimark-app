import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminScreen, { ProductFormModal } from '../AdminScreen'
import { describePluChanges, staleScaleNumbers } from '../../components/catalog/PluMovesConfirmModal'
import type { AdminProductRow, SessionInfo } from '../../types/hw-api'

const CASHIER: SessionInfo = {
  role: 'cashier',
  userId: 'u-cashier',
  storeId: 's1',
  expiresAt: '2099-01-01T00:00:00.000Z',
  displayName: 'Cajera',
}

const ADMIN: SessionInfo = {
  role: 'admin',
  userId: 'u-admin',
  storeId: 's1',
  expiresAt: '2099-01-01T00:00:00.000Z',
  displayName: 'Admin',
}

function row(id: string, name: string, plu: number | null, price: number | null, extra: Partial<AdminProductRow> = {}): AdminProductRow {
  return {
    id,
    name,
    category: 'beef_cut',
    unit: 'kg',
    pluNumber: plu,
    active: true,
    price,
    available: true,
    purchasePackLabel: null,
    purchasePackContents: null,
    ...extra,
  }
}

const STORE_A: AdminProductRow[] = [
  row('asado', 'Asado', 1, 10_000),
  row('vacio', 'Vacío', 4, 9_500),
  row('matambre', 'Matambre', 5, 8_000),
  row('picada', 'Picada x3kg', 301, 4_667, { baseProductId: 'asado' }),
  row('osobuco', 'Osobuco', null, 5_000),
  row('pollo', 'Pollo entero', 100, 5_000, { category: 'poultry' }),
]

const STORE_B: AdminProductRow[] = STORE_A.map(p =>
  p.id === 'asado' ? { ...p, price: 12_000, available: false } : p,
)

function mockHw() {
  window.hw = {
    getStores: vi.fn().mockResolvedValue({
      ok: true,
      data: [
        { id: 's1', name: 'Local A' },
        { id: 's2', name: 'Local B' },
      ],
    }),
    getAllProducts: vi.fn((storeId: string) =>
      Promise.resolve({ ok: true, data: storeId === 's2' ? STORE_B : STORE_A }),
    ),
    applyPluMoves: vi.fn().mockResolvedValue({ ok: true, data: { changed: 1 } }),
    onCatalogSyncUpdated: vi.fn(() => () => {}),
    listCatalogAudit: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getProductPriceHistory: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
    onUiSettingsChanged: vi.fn(() => () => {}),
  } as unknown as typeof window.hw
}

async function openMap(session: SessionInfo) {
  const user = userEvent.setup()
  render(<AdminScreen session={session} onLogout={() => {}} onReturnToHub={() => {}} />)
  await screen.findByText('Asado')
  await user.click(screen.getByRole('button', { name: 'Mapa' }))
  return user
}

async function openBlock(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }))
}

describe('describePluChanges y staleScaleNumbers', () => {
  const names: Record<string, string> = { a: 'Asado', v: 'Vacío', m: 'Matambre', o: 'Osobuco' }
  const nameOf = (id: string) => names[id] ?? id

  it('junta los intercambios y deja sueltos los movimientos', () => {
    const lines = describePluChanges(
      [
        { productId: 'a', from: 1, to: 4 },
        { productId: 'm', from: 5, to: 30 },
        { productId: 'v', from: 4, to: 1 },
        { productId: 'o', from: null, to: 2 },
      ],
      nameOf,
    )
    expect(lines).toEqual([
      { kind: 'swap', a: { name: 'Asado', plu: 1 }, b: { name: 'Vacío', plu: 4 } },
      { kind: 'move', name: 'Matambre', from: 5, to: 30 },
      { kind: 'move', name: 'Osobuco', from: null, to: 2 },
    ])
  })

  it('solo avisa los números viejos que quedan libres', () => {
    const stale = staleScaleNumbers(
      [
        { productId: 'a', from: 1, to: 4 },
        { productId: 'v', from: 4, to: 1 },
        { productId: 'm', from: 5, to: 30 },
        { productId: 'o', from: null, to: 2 },
      ],
      nameOf,
    )
    expect(stale).toEqual([{ name: 'Matambre', from: 5, to: 30 }])
  })
})

describe('AdminScreen — mapa de números', () => {
  beforeEach(() => {
    mockHw()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('abre en Lista y el Mapa muestra los bloques plegados con su uso y los sin número', async () => {
    render(<AdminScreen session={ADMIN} onLogout={() => {}} onReturnToHub={() => {}} />)
    await screen.findByText('Asado')
    expect(screen.getByRole('button', { name: 'Lista' })).toHaveAttribute('aria-pressed', 'true')

    await userEvent.setup().click(screen.getByRole('button', { name: 'Mapa' }))

    const vacuno = screen.getByRole('button', { name: /^Vacuno/ })
    expect(vacuno).toHaveAttribute('aria-expanded', 'false')
    expect(vacuno).toHaveTextContent('3 en uso · 96 libres')
    expect(screen.getByRole('region', { name: 'Productos sin número' })).toHaveTextContent('Osobuco')
  })

  it('al abrir un bloque se ven los ocupados, los huecos chicos y los tramos largos', async () => {
    const user = await openMap(ADMIN)
    await openBlock(user, 'Vacuno')

    expect(screen.getByRole('button', { name: '1 · Asado' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2 libre' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Del 6 al 99: 94 libres/ })).toBeDisabled()
  })

  it('buscar un número dice si está libre o quién lo tiene', async () => {
    const user = await openMap(ADMIN)
    const search = screen.getByRole('textbox', { name: 'Buscar' })

    await user.type(search, '700')
    expect(screen.getByText('El 700 está libre · Sin bloque.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '700 libre' })).toBeInTheDocument()

    await user.clear(search)
    await user.type(search, '4')
    expect(screen.getByText('El 4 lo tiene Vacío.')).toBeInTheDocument()
  })

  it('buscar texto resalta los productos y abre su bloque', async () => {
    const user = await openMap(ADMIN)
    await user.type(screen.getByRole('textbox', { name: 'Buscar' }), 'asado')

    expect(screen.getByText('1 producto resaltado.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Vacuno/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it('tocar un producto muestra su ficha con el precio de cada local', async () => {
    const user = await openMap(ADMIN)
    await openBlock(user, 'Ofertas en pack')
    await user.click(screen.getByRole('button', { name: '301 · Picada x3kg' }))

    const panel = screen.getByRole('complementary', { name: 'Ficha de Picada x3kg' })
    expect(within(panel).getByText('Bloque Ofertas en pack')).toBeInTheDocument()
    expect(within(panel).getByText('Asado')).toBeInTheDocument()

    await openBlock(user, 'Vacuno')
    await user.click(screen.getByRole('button', { name: '1 · Asado' }))
    const asado = screen.getByRole('complementary', { name: 'Ficha de Asado' })
    expect(within(asado).getByText('$10.000 el kilo')).toBeInTheDocument()
    await waitFor(() => expect(within(asado).getByText('$12.000 el kilo')).toBeInTheDocument())
    expect(within(asado).getByText('Oculto en este local')).toBeInTheDocument()
  })

  it('la cajera ve solo el precio de su local', async () => {
    const user = await openMap(CASHIER)
    await openBlock(user, 'Vacuno')
    await user.click(screen.getByRole('button', { name: '1 · Asado' }))

    const panel = screen.getByRole('complementary', { name: 'Ficha de Asado' })
    expect(within(panel).getByText('Precio')).toBeInTheDocument()
    expect(within(panel).queryByText('Local B')).not.toBeInTheDocument()
  })

  it('mover a un número libre, confirmar con los avisos y guardar', async () => {
    const user = await openMap(CASHIER)
    await openBlock(user, 'Vacuno')
    await user.click(screen.getByRole('button', { name: '5 · Matambre' }))
    await user.click(screen.getByRole('button', { name: 'Mover' }))

    await user.type(screen.getByRole('textbox', { name: 'Buscar' }), '30')
    await user.click(screen.getByRole('button', { name: 'Mover Matambre al 30' }))

    expect(screen.getByText('Matambre pasa al 30. Falta guardar.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Lista' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Guardar 1 cambio' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Matambre: 5 → 30')).toBeInTheDocument()
    expect(within(dialog).getByText(/Matambre va a quedar en el 5 y en el 30/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Hacelo con el local cerrado/)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Guardar 1 cambio' }))
    await waitFor(() => expect(window.hw.applyPluMoves).toHaveBeenCalledWith({
      moves: [{ productId: 'matambre', pluNumber: 30 }],
    }))
    expect(await screen.findByText(/Número cambiado/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cargar en balanza' })).toBeInTheDocument()
  })

  it('mover sobre otro producto los intercambia', async () => {
    window.hw.applyPluMoves = vi.fn().mockResolvedValue({ ok: true, data: { changed: 2 } })
    const user = await openMap(ADMIN)
    await openBlock(user, 'Vacuno')
    await user.click(screen.getByRole('button', { name: '1 · Asado' }))
    await user.click(screen.getByRole('button', { name: 'Mover' }))
    await user.click(screen.getByRole('button', { name: '4 · Vacío: intercambiar con Asado' }))

    expect(screen.getByRole('button', { name: '4 · Asado' })).toHaveTextContent('antes 1')

    await user.click(screen.getByRole('button', { name: 'Guardar 2 cambios' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Asado (1) ↔ Vacío (4)')).toBeInTheDocument()
    expect(within(dialog).queryByText(/va a quedar en el/)).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Guardar 2 cambios' }))
    await waitFor(() => expect(window.hw.applyPluMoves).toHaveBeenCalledWith({
      moves: [
        { productId: 'asado', pluNumber: 4 },
        { productId: 'vacio', pluNumber: 1 },
      ],
    }))
    expect(await screen.findByText(/2 números cambiados/)).toBeInTheDocument()
  })

  it('un producto sin número recibe uno libre, pero no puede intercambiar', async () => {
    const user = await openMap(ADMIN)
    await user.click(screen.getByRole('button', { name: 'Osobuco' }))
    await user.click(screen.getByRole('button', { name: 'Darle número' }))
    await openBlock(user, 'Vacuno')

    await user.click(screen.getByRole('button', { name: '1 · Asado: intercambiar con Osobuco' }))
    expect(screen.getByText('Osobuco no tiene número: elegí uno libre.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '2 libre: mover acá' }))
    expect(screen.getByText('Osobuco pasa al 2. Falta guardar.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Guardar 1 cambio' })).toBeInTheDocument()
  })

  it('descartar deja todo como estaba', async () => {
    const user = await openMap(ADMIN)
    await openBlock(user, 'Vacuno')
    await user.click(screen.getByRole('button', { name: '1 · Asado' }))
    await user.click(screen.getByRole('button', { name: 'Mover' }))
    await user.click(screen.getByRole('button', { name: '2 libre: mover acá' }))
    await user.click(screen.getByRole('button', { name: 'Descartar cambios' }))

    expect(screen.getByRole('button', { name: '1 · Asado' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Guardar/ })).not.toBeInTheDocument()
    expect(window.hw.applyPluMoves).not.toHaveBeenCalled()
  })

  it('si guardar falla, el error queda en la confirmación y el borrador sigue', async () => {
    window.hw.applyPluMoves = vi.fn().mockResolvedValue({
      ok: false,
      error: 'El PLU 2 quedaría repetido entre "Asado" y "Bife". Recargá la lista y volvé a intentar.',
      code: 'PLU_CONFLICT',
    })
    const user = await openMap(ADMIN)
    await openBlock(user, 'Vacuno')
    await user.click(screen.getByRole('button', { name: '1 · Asado' }))
    await user.click(screen.getByRole('button', { name: 'Mover' }))
    await user.click(screen.getByRole('button', { name: '2 libre: mover acá' }))
    await user.click(screen.getByRole('button', { name: 'Guardar 1 cambio' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Guardar 1 cambio' }))

    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('quedaría repetido')
  })

  it('«Editar precios» vuelve a la Lista', async () => {
    const user = await openMap(ADMIN)
    await user.click(screen.getByRole('button', { name: 'Más acciones' }))
    await user.click(screen.getByRole('menuitem', { name: 'Editar precios' }))

    expect(screen.queryByRole('button', { name: 'Mapa' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Precio de Asado' })).toBeInTheDocument()
  })
})

describe('ProductFormModal — Ver números', () => {
  beforeEach(() => {
    mockHw()
  })

  it('elige un número libre en el mapa y vuelve al formulario sin perder lo escrito', async () => {
    const user = userEvent.setup()
    render(
      <ProductFormModal
        storeId="s1"
        stores={[{ id: 's1', name: 'Local A' }]}
        catalogProducts={STORE_A}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    )
    await user.type(screen.getByPlaceholderText('Nombre del producto'), 'Entraña')
    await user.click(screen.getByRole('button', { name: 'Ver números' }))

    // Arranca abierto en el bloque de la categoría (Vacuno).
    expect(screen.getByRole('button', { name: /^Vacuno/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: '1: ocupado por Asado' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '3 libre: elegir' }))

    expect(screen.queryByText('Elegir número de PLU')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /Número de PLU/ })).toHaveValue('3')
    expect(screen.getByPlaceholderText('Nombre del producto')).toHaveValue('Entraña')
  })
})
