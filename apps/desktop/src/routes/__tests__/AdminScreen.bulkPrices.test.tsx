import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AdminScreen from '../AdminScreen'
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

function row(id: string, name: string, plu: number, price: number | null, extra: Partial<AdminProductRow> = {}): AdminProductRow {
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
  row('vacio', 'Vacío', 4, 9_450),
  row('picada', 'Picada x3kg', 301, 4_667, { baseProductId: 'asado' }),
  row('matambre', 'Matambre', 5, 0),
  row('osobuco', 'Osobuco', 6, null),
  row('pollo', 'Pollo entero', 100, 5_000, { category: 'poultry' }),
]

const STORE_B: AdminProductRow[] = [
  row('asado', 'Asado', 1, 12_000),
  row('vacio', 'Vacío', 4, 11_000),
  row('picada', 'Picada x3kg', 301, 5_000, { baseProductId: 'asado' }),
  row('matambre', 'Matambre', 5, 8_000),
  row('osobuco', 'Osobuco', 6, null),
  row('pollo', 'Pollo entero', 100, 6_000, { category: 'poultry' }),
]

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
    setProductPrices: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
    onCatalogSyncUpdated: vi.fn(() => () => {}),
    listCatalogAudit: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getProductPriceHistory: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
    onUiSettingsChanged: vi.fn(() => () => {}),
  } as unknown as typeof window.hw
}

async function openBulkMode(session: SessionInfo) {
  const user = userEvent.setup()
  render(<AdminScreen session={session} onLogout={() => {}} onReturnToHub={() => {}} />)
  await screen.findByText('Asado')
  await user.click(screen.getByRole('button', { name: 'Más acciones' }))
  await user.click(screen.getByRole('menuitem', { name: 'Editar precios' }))
  return user
}

async function raisePercent(user: ReturnType<typeof userEvent.setup>, pct: string) {
  await user.click(screen.getByRole('button', { name: '%' }))
  const input = screen.getByRole('textbox', { name: 'Porcentaje' })
  await user.clear(input)
  await user.type(input, pct)
  await user.click(screen.getByRole('button', { name: 'Aplicar' }))
}

function priceInput(name: string) {
  return screen.getByRole('textbox', { name: `Precio de ${name}` })
}

describe('AdminScreen — precios en tanda', () => {
  beforeEach(() => {
    mockHw()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('desde la caja abre directo en «Editar precios», sin pasar por los tres puntitos', async () => {
    render(<AdminScreen session={CASHIER} onLogout={() => {}} onReturnToHub={() => {}} startInBulk />)
    expect(await screen.findByRole('textbox', { name: 'Precio de Asado' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Vacuno' })).toBeInTheDocument()
  })

  it('el atajo Vacuno tilda también las ofertas y deja afuera a Aves', async () => {
    const user = await openBulkMode(ADMIN)

    await user.click(screen.getByRole('button', { name: 'Vacuno' }))

    expect(screen.getByText('5 tildados')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Tildar Picada x3kg' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Tildar Pollo entero' })).not.toBeChecked()
    expect(screen.getByText('oferta')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Vacuno' }))
    expect(screen.getByText('0 tildados')).toBeInTheDocument()
  })

  it('subir 10 % redondea a $100 para arriba, saltea sin precio y precio abierto, y avisa los packs', async () => {
    const user = await openBulkMode(ADMIN)
    await user.click(screen.getByRole('button', { name: 'Vacuno' }))
    await raisePercent(user, '10')

    expect(priceInput('Asado')).toHaveValue('11.000')
    expect(priceInput('Vacío')).toHaveValue('10.400')
    expect(priceInput('Picada x3kg')).toHaveValue('5.200')
    expect(priceInput('Matambre')).toHaveValue('0')
    expect(priceInput('Pollo entero')).toHaveValue('5.000')

    // Precio viejo tachado al lado del nuevo.
    expect(screen.getByText('$10.000')).toHaveClass('line-through')

    const notice = screen.getByText(/3 precios nuevos en la lista/).closest('[role="status"]') as HTMLElement
    expect(within(notice).getByText(/Se saltearon 2/)).toBeInTheDocument()
    expect(within(notice).getByText(/Matambre — tiene precio abierto/)).toBeInTheDocument()
    expect(within(notice).getByText(/Osobuco — no tiene precio/)).toBeInTheDocument()
    expect(within(notice).getByText(/ofertas de varios kilos.*Picada x3kg/)).toBeInTheDocument()

    expect(screen.getByRole('button', { name: 'Guardar 3 cambios' })).toBeInTheDocument()
  })

  it('apretar Aplicar dos veces no duplica el aumento', async () => {
    const user = await openBulkMode(ADMIN)
    await user.click(screen.getByRole('checkbox', { name: 'Tildar Asado' }))
    await raisePercent(user, '10')
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))

    expect(priceInput('Asado')).toHaveValue('11.000')
  })

  it('Deshacer vuelve un paso atrás y Rehacer lo vuelve a poner, sin cancelar todo', async () => {
    const user = await openBulkMode(ADMIN)
    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Rehacer' })).toBeDisabled()

    await user.click(screen.getByRole('checkbox', { name: 'Tildar Asado' }))
    await raisePercent(user, '10')
    // Retoque a mano: escribir varios dígitos en el mismo precio es un solo paso.
    const vacio = priceInput('Vacío')
    await user.clear(vacio)
    await user.type(vacio, '9900')
    expect(screen.getByRole('button', { name: 'Guardar 2 cambios' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(priceInput('Vacío')).toHaveValue('9.450')
    expect(priceInput('Asado')).toHaveValue('11.000')

    await user.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(priceInput('Asado')).toHaveValue('10.000')
    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Sin cambios' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Rehacer' }))
    expect(priceInput('Asado')).toHaveValue('11.000')
    await user.click(screen.getByRole('button', { name: 'Rehacer' }))
    expect(priceInput('Vacío')).toHaveValue('9.900')
    expect(screen.getByRole('button', { name: 'Rehacer' })).toBeDisabled()
  })

  it('un cambio nuevo después de deshacer borra lo que había para rehacer', async () => {
    const user = await openBulkMode(ADMIN)
    await user.click(screen.getByRole('checkbox', { name: 'Tildar Asado' }))
    await raisePercent(user, '10')
    await user.click(screen.getByRole('button', { name: 'Deshacer' }))
    await raisePercent(user, '5')

    expect(priceInput('Asado')).toHaveValue('10.500')
    expect(screen.getByRole('button', { name: 'Rehacer' })).toBeDisabled()
  })

  it('bajar más que el precio deja ese producto afuera y lo explica', async () => {
    const user = await openBulkMode(ADMIN)
    await user.click(screen.getByRole('checkbox', { name: 'Tildar Asado' }))
    await user.click(screen.getByRole('checkbox', { name: 'Tildar Pollo entero' }))
    await user.click(screen.getByRole('button', { name: 'Bajar' }))
    await user.type(screen.getByRole('textbox', { name: 'Pesos' }), '6000')
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))

    expect(priceInput('Asado')).toHaveValue('4.000')
    expect(priceInput('Pollo entero')).toHaveValue('5.000')
    expect(screen.getByText(/Pollo entero — quedaba en \$0 o menos/)).toBeInTheDocument()
  })

  it('el buscador también encuentra por categoría y arriba dice cuántos productos hay', async () => {
    const user = await openBulkMode(CASHIER)
    expect(screen.getByText('Local A · 6 productos')).toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('Buscar por nombre, PLU o categoría…'), 'aves')
    expect(screen.getByRole('checkbox', { name: 'Tildar Pollo entero' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Tildar Asado' })).not.toBeInTheDocument()
  })

  it('sin nada tildado, Aplicar explica qué falta', async () => {
    const user = await openBulkMode(ADMIN)
    await user.type(screen.getByRole('textbox', { name: 'Pesos' }), '500')
    await user.click(screen.getByRole('button', { name: 'Aplicar' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Tildá al menos un producto')
  })

  it('la casilla de arriba tilda solo lo que se ve con la búsqueda', async () => {
    const user = await openBulkMode(ADMIN)
    await user.type(screen.getByPlaceholderText('Buscar por nombre, PLU o categoría…'), 'pollo')
    await user.click(screen.getByRole('checkbox', { name: 'Tildar todo lo que se ve' }))

    expect(screen.getByText('1 tildado')).toBeInTheDocument()
  })

  it('guardar manda un solo pedido por local y ofrece cargar la balanza y repetir en el otro local', async () => {
    const user = await openBulkMode(ADMIN)
    await user.click(screen.getByRole('button', { name: 'Vacuno' }))
    await raisePercent(user, '10')
    await user.click(screen.getByRole('button', { name: 'Guardar 3 cambios' }))

    await waitFor(() => expect(window.hw.setProductPrices).toHaveBeenCalledTimes(1))
    expect(window.hw.setProductPrices).toHaveBeenCalledWith({
      storeId: 's1',
      items: [
        { productId: 'asado', price: 11_000 },
        { productId: 'vacio', price: 10_400 },
        { productId: 'picada', price: 5_200 },
      ],
    })
    expect(await screen.findByText(/3 precios guardados en Local A/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cargar en balanza' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Repetir en Local B' }))

    // Rehace el mismo ajuste sobre los precios guardados de Local B.
    await waitFor(() => expect(priceInput('Asado')).toHaveValue('13.200'))
    expect(priceInput('Matambre')).toHaveValue('8.800')
    expect(screen.getByText(/Se repitió el ajuste en Local B: 4 precios nuevos/)).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Tildar Matambre' })).toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Guardar 4 cambios' }))
    await waitFor(() => expect(window.hw.setProductPrices).toHaveBeenCalledTimes(2))
    expect(vi.mocked(window.hw.setProductPrices).mock.calls[1]![0]).toMatchObject({ storeId: 's2' })
  })

  it('si guardar falla, el borrador queda para volver a intentar', async () => {
    window.hw.setProductPrices = vi.fn().mockResolvedValue({ ok: false, error: 'No se pudo guardar' })
    const user = await openBulkMode(ADMIN)
    await user.click(screen.getByRole('checkbox', { name: 'Tildar Asado' }))
    await raisePercent(user, '10')
    await user.click(screen.getByRole('button', { name: 'Guardar 1 cambio' }))

    expect(await screen.findByText('No se pudo guardar')).toBeInTheDocument()
    expect(priceInput('Asado')).toHaveValue('11.000')
    expect(screen.getByRole('button', { name: 'Guardar 1 cambio' })).toBeInTheDocument()
  })

  it('no guarda un precio que la balanza no acepta', async () => {
    const user = await openBulkMode(ADMIN)
    const input = priceInput('Asado')
    await user.clear(input)
    await user.type(input, '150000')
    await user.click(screen.getByRole('button', { name: 'Guardar 1 cambio' }))

    expect(await screen.findByText(/"Asado" pasa de \$99\.999/)).toBeInTheDocument()
    expect(window.hw.setProductPrices).not.toHaveBeenCalled()
  })

  it('la cajera guarda y ve «Cargar en balanza», pero no «Repetir»', async () => {
    const user = await openBulkMode(CASHIER)
    await user.click(screen.getByRole('checkbox', { name: 'Tildar Asado' }))
    await raisePercent(user, '10')
    await user.click(screen.getByRole('button', { name: 'Guardar 1 cambio' }))

    expect(await screen.findByText(/Precio guardado en Local A/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cargar en balanza' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Repetir en/ })).not.toBeInTheDocument()
  })
})
