import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mondayWeekRange, transferOccurredAt } from '@carniceria/shared'
import StoreTransfersScreen from '../StoreTransfersScreen'
import { AppToastHost } from '../../components/ui/AppToast'
import type { AdminProductRow, StoreTransferRow } from '../../types/hw-api'

function product(id: string, name: string, extra: Partial<AdminProductRow> = {}): AdminProductRow {
  return { id, name, category: 'beef_cut', unit: 'kg', pluNumber: null, baseProductId: null, active: true, available: true, price: null, ...extra }
}

const CATALOG = [
  product('p-vacio', 'Vacío', { pluNumber: 7 }),
  product('p-asado', 'Asado'),
  product('p-nalga', 'Nalga'),
  product('p-pollo', 'Pollo'),
  product('p-chorizo', 'Chorizo'),
]

/** La lista de sugerencias necesita medidas para dibujarse. */
function mockFieldRects(): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function mockRect(this: HTMLElement) {
    if (this instanceof HTMLInputElement) {
      return {
        x: 16, y: 80, top: 80, bottom: 120, left: 16, right: 320, width: 304, height: 40,
        toJSON() { return {} },
      } as DOMRect
    }
    return {
      x: 0, y: 0, top: 0, bottom: 520, left: 0, right: 360, width: 360, height: 520,
      toJSON() { return {} },
    } as DOMRect
  })
}

/** Envío de antes: solo el nombre escrito. */
const ROW: StoreTransferRow = {
  id: '11111111-1111-4111-8111-111111111111',
  productName: 'Vacío',
  productId: null,
  pluNumber: null,
  quantity: 4,
  unit: 'kg',
  fromStoreId: 'norte',
  toStoreId: 'sur',
  occurredAt: transferOccurredAt('2026-11-15') ?? '',
  notes: null,
  estimatedValue: 15000,
  status: 'pending',
  receivedQuantity: null,
  hasDifference: false,
  confirmedAt: null,
  confirmedBy: null,
  createdAt: '2026-11-20T15:00:00.000Z',
  createdBy: 'ana',
}

describe('StoreTransfersScreen', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    window.hw = {
      getStores: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { id: 'norte', name: 'Norte' },
          { id: 'sur', name: 'Sur' },
        ],
      }),
      listStoreTransfers: vi.fn().mockResolvedValue({ ok: true, data: [ROW] }),
      createStoreTransfer: vi.fn().mockResolvedValue({ ok: true, data: { ids: ['nuevo'] } }),
      confirmStoreTransfer: vi.fn().mockResolvedValue({ ok: true, data: { hasDifference: false } }),
      getAllProducts: vi.fn().mockResolvedValue({ ok: true, data: CATALOG }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
      setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
      onUiSettingsChanged: vi.fn(() => () => undefined),
      cancelStoreTransfer: vi.fn().mockResolvedValue({ ok: true, data: { ids: [] } }),
    } as unknown as typeof window.hw
  })

  it('al entrar lee de nuevo la semana, sin botón para actualizar', async () => {
    const week = mondayWeekRange(0)
    render(<StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)

    expect(await screen.findByText(/^Vacío/)).toBeInTheDocument()
    expect(window.hw.listStoreTransfers).toHaveBeenCalledTimes(1)
    expect(window.hw.listStoreTransfers).toHaveBeenCalledWith({
      startIso: week.startIso,
      endIso: week.endIso,
      refresh: true,
    })
    expect(screen.queryByRole('button', { name: 'Actualizar' })).not.toBeInTheDocument()
  })

  it('filtra los pendientes y muestra la cantidad de cada grupo', async () => {
    const user = userEvent.setup()
    const done: StoreTransferRow = { ...ROW, id: '22222222-2222-4222-8222-222222222222', productName: 'Asado', status: 'confirmed', receivedQuantity: 4, createdAt: '2026-11-20T16:00:00.000Z' }
    vi.mocked(window.hw.listStoreTransfers).mockResolvedValue({ ok: true, data: [ROW, done] })
    render(<StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)
    await screen.findByText(/^Asado/)
    expect(screen.getByRole('tab', { name: 'Todos (2)' })).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Pendientes (1)' }))
    expect(screen.getByText(/^Vacío/)).toBeInTheDocument()
    expect(screen.queryByText(/^Asado/)).not.toBeInTheDocument()
  })

  it('guarda sin valor estimado y confirma la cantidad recibida', async () => {
    const user = userEvent.setup()
    render(<StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)
    await screen.findByText(/^Vacío/)

    expect((await screen.findAllByRole('option', { name: 'Norte' })).length).toBeGreaterThan(0)
    await user.type(screen.getByLabelText('Producto'), 'Asado')
    await user.type(screen.getByLabelText('Cantidad'), '2')
    await user.selectOptions(screen.getByLabelText('Sale de'), 'norte')
    await user.selectOptions(screen.getByLabelText('Llega a'), 'sur')
    await user.click(screen.getByRole('button', { name: 'Guardar envío' }))

    await waitFor(() => expect(window.hw.createStoreTransfer).toHaveBeenCalled())
    expect(window.hw.createStoreTransfer).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ productId: 'p-asado', quantity: 2, unit: 'kg', estimatedValue: null }],
      fromStoreId: 'norte',
      toStoreId: 'sur',
    }))

    // Se abre desde la lista y ya viene con lo que se mandó.
    await user.click(screen.getByRole('button', { name: /Vacío 4/ }))
    expect(screen.getByLabelText('Cuánto llegó de Vacío')).toHaveValue('4')
    await user.click(screen.getByRole('button', { name: 'Confirmar llegada' }))
    await waitFor(() => expect(window.hw.confirmStoreTransfer).toHaveBeenCalledWith({
      items: [{ id: ROW.id, receivedQuantity: 4 }],
    }))
  })

  it('manda varios productos en un solo envío y deja sacar uno', async () => {
    const user = userEvent.setup()
    render(<StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)
    await screen.findByText(/^Vacío/)
    const add = async (name: string, quantity: string) => {
      await user.type(screen.getByLabelText('Producto'), name)
      await user.type(screen.getByLabelText('Cantidad'), quantity)
      await user.click(screen.getByRole('button', { name: '+ Agregar' }))
    }
    await add('Asado', '50')
    await add('Nalga', '10')
    await add('Pollo', '3')
    await user.click(screen.getByRole('button', { name: 'Quitar Nalga' }))
    // El último queda escrito sin tocar «Agregar» y viaja igual.
    await user.type(screen.getByLabelText('Producto'), 'Chorizo')
    await user.type(screen.getByLabelText('Cantidad'), '5')
    await user.click(screen.getByRole('button', { name: 'Guardar envío' }))
    await waitFor(() => expect(window.hw.createStoreTransfer).toHaveBeenCalledTimes(1))
    const payload = vi.mocked(window.hw.createStoreTransfer).mock.calls[0]![0]
    expect(payload.items.map(item => [item.productId, item.quantity])).toEqual([['p-asado', 50], ['p-pollo', 3], ['p-chorizo', 5]])
    expect(screen.queryByRole('list', { name: 'Productos del envío' })).not.toBeInTheDocument()
  })

  it('no deja elegir el mismo local dos veces y con dos locales completa el otro', async () => {
    const user = userEvent.setup()
    render(<StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)
    await screen.findByText(/^Vacío/)
    const to = screen.getByLabelText('Llega a')
    await waitFor(() => expect(to).toHaveValue('sur'))
    expect(within(to).queryByRole('option', { name: 'Norte' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Sale de'), 'sur')
    expect(to).toHaveValue('norte')
  })

  it('si falta algo, lleva al campo y lo explica', async () => {
    const user = userEvent.setup()
    render(<StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)
    await screen.findByText(/^Vacío/)
    await waitFor(() => expect(screen.getByLabelText('Llega a')).toHaveValue('sur'))
    await user.type(screen.getByLabelText('Producto'), 'Asado')
    await user.click(screen.getByRole('button', { name: 'Guardar envío' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Falta la cantidad.')
    expect(screen.getByLabelText('Cantidad')).toHaveFocus()
    expect(window.hw.createStoreTransfer).not.toHaveBeenCalled()
  })

  it('junta los productos de un envío y lo confirma entero, con lo que llegó distinto', async () => {
    const user = userEvent.setup()
    const second: StoreTransferRow = { ...ROW, id: '33333333-3333-4333-8333-333333333333', productName: 'Asado', quantity: 10 }
    vi.mocked(window.hw.listStoreTransfers).mockResolvedValue({ ok: true, data: [ROW, second] })
    render(<StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)
    await screen.findByText(/^Vacío/)
    expect(screen.getByRole('tab', { name: 'Todos (1)' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Vacío 4/ }))
    const asado = screen.getByLabelText('Cuánto llegó de Asado')
    await user.clear(asado)
    await user.click(screen.getByRole('button', { name: 'Confirmar llegada' }))
    expect(window.hw.confirmStoreTransfer).not.toHaveBeenCalled()
    expect(asado).toHaveFocus()
    await user.type(asado, '9,5')
    await user.click(screen.getByRole('button', { name: 'Confirmar llegada' }))
    await waitFor(() => expect(window.hw.confirmStoreTransfer).toHaveBeenCalledWith({
      items: [{ id: ROW.id, receivedQuantity: 4 }, { id: second.id, receivedQuantity: 9.5 }],
    }))
  })

  function renderWithToasts() {
    return render(
      <>
        <AppToastHost />
        <StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />
      </>,
    )
  }

  it('cancelar se puede deshacer: mientras está el aviso no se cancela nada', async () => {
    const user = userEvent.setup()
    renderWithToasts()
    await user.click(await screen.findByRole('button', { name: /Vacío 4/ }))
    await user.click(screen.getByRole('button', { name: 'Cancelar envío' }))
    expect(screen.getByRole('tab', { name: 'Pendientes (0)' })).toBeInTheDocument()
    expect(window.hw.cancelStoreTransfer).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Deshacer' }))
    expect(screen.getByRole('tab', { name: 'Pendientes (1)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Confirmar llegada' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Envío cancelado')).not.toBeInTheDocument())
    expect(window.hw.cancelStoreTransfer).not.toHaveBeenCalled()
  })

  it('al cerrarse el aviso se cancela una sola vez, y si no se puede vuelve a pendiente', async () => {
    vi.mocked(window.hw.cancelStoreTransfer).mockResolvedValue({ ok: false, error: 'Ese movimiento ya no está pendiente.' })
    const user = userEvent.setup()
    renderWithToasts()
    await user.click(await screen.findByRole('button', { name: /Vacío 4/ }))
    await user.click(screen.getByRole('button', { name: 'Cancelar envío' }))
    await user.click(screen.getByRole('button', { name: 'Cerrar aviso' }))
    await waitFor(() => expect(window.hw.cancelStoreTransfer).toHaveBeenCalledTimes(1))
    expect(window.hw.cancelStoreTransfer).toHaveBeenCalledWith({ ids: [ROW.id] })
    expect(await screen.findByText(/El envío no se canceló/)).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Pendientes (1)' })).toBeInTheDocument()
  })

  it('al salir de la pantalla se cancela en el momento y ya no se puede deshacer', async () => {
    const user = userEvent.setup()
    const view = renderWithToasts()
    await user.click(await screen.findByRole('button', { name: /Vacío 4/ }))
    await user.click(screen.getByRole('button', { name: 'Cancelar envío' }))
    view.rerender(<><AppToastHost /></>)
    await waitFor(() => expect(window.hw.cancelStoreTransfer).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('button', { name: 'Deshacer' })).not.toBeInTheDocument()
  })

  it('consultar un envío no borra lo que se estaba cargando, y dice cuándo y quién', async () => {
    vi.mocked(window.hw.listStoreTransfers).mockResolvedValue({ ok: true, data: [{
      ...ROW, status: 'confirmed', receivedQuantity: 4, createdByName: 'Ana', confirmedByName: 'Jaz', confirmedBy: 'jaz', confirmedAt: '2026-11-21T15:00:00.000Z',
    }] })
    const user = userEvent.setup()
    renderWithToasts()
    await screen.findByText(/^Vacío/)
    await user.type(screen.getByLabelText('Producto'), 'Asado')
    await user.click(screen.getByRole('button', { name: /Vacío 4/ }))
    expect(screen.getByLabelText('Producto')).not.toBeVisible()
    expect(screen.getByText(/^Cargado por Ana · 20\/11/)).toBeInTheDocument()
    expect(screen.getByText(/^Recibido por Jaz · 21\/11/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '+ Nuevo envío' }))
    expect(screen.getByLabelText('Producto')).toBeVisible()
    expect(screen.getByLabelText('Producto')).toHaveValue('Asado')
  })

  it('sugiere el corte del catálogo y no la oferta, sin ofrecer agregar uno escrito', async () => {
    const user = userEvent.setup()
    mockFieldRects()
    vi.mocked(window.hw.getAllProducts).mockResolvedValue({
      ok: true,
      data: [
        { id: 'asado', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 5, baseProductId: null, active: true, available: true, price: 10000 },
        { id: 'pack', name: 'Asado x2kg', category: 'beef_cut', unit: 'kg', pluNumber: 301, baseProductId: 'asado', active: true, available: true, price: 15000 },
      ],
    })
    render(<StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)
    await screen.findByText(/^Vacío/)

    const field = screen.getByLabelText('Producto')
    await user.type(field, 'asa')

    expect(await screen.findByRole('button', { name: /Asado/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /PLU 5/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Asado x2kg/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /PLU 301/ })).not.toBeInTheDocument()

    expect(screen.queryByRole('button', { name: /Agregar «/ })).not.toBeInTheDocument()
    expect(fireEvent.keyDown(field, { key: 'ArrowDown' })).toBe(false)
    expect(fireEvent.keyDown(field, { key: 'ArrowUp' })).toBe(false)
    expect(document.querySelector('[data-merch-marked="true"]')).toHaveTextContent('Asado')
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false)
    expect(field).toHaveValue('Asado')
    expect(screen.queryByRole('button', { name: /PLU 5/ })).not.toBeInTheDocument()
  })

  it('completa el valor estimado con el precio de lista por la cantidad y deja editarlo', async () => {
    const user = userEvent.setup()
    mockFieldRects()
    vi.mocked(window.hw.getAllProducts).mockResolvedValue({
      ok: true,
      data: [
        { id: 'aceite', name: 'Aceite', category: 'other', unit: 'unit', pluNumber: 555, baseProductId: null, active: true, available: true, price: 10000 },
      ],
    })
    render(<StoreTransfersScreen session={{ userId: 'ana', role: 'cashier', storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)
    await screen.findByText(/^Vacío/)

    await user.type(screen.getByLabelText('Producto'), 'ace')
    await user.click(await screen.findByRole('button', { name: /Aceite/ }))
    await user.type(screen.getByLabelText('Cantidad'), '2')

    expect(screen.getByLabelText('Valor estimado')).toHaveValue('20.000')

    const estimate = screen.getByLabelText('Valor estimado')
    await user.clear(estimate)
    await user.type(estimate, '15000')
    const quantity = screen.getByLabelText('Cantidad')
    await user.clear(quantity)
    await user.type(quantity, '3')
    expect(estimate).toHaveValue('15.000')

    await user.selectOptions(screen.getByLabelText('Sale de'), 'norte')
    await user.selectOptions(screen.getByLabelText('Llega a'), 'sur')
    await user.click(screen.getByRole('button', { name: 'Guardar envío' }))
    await waitFor(() => expect(window.hw.createStoreTransfer).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ productId: 'aceite', quantity: 3, unit: 'u', estimatedValue: 15000 }],
    })))
  })

  async function renderReady(role: 'cashier' | 'admin' = 'cashier') {
    const user = userEvent.setup()
    mockFieldRects()
    render(<StoreTransfersScreen session={{ userId: 'ana', role, storeId: 'norte' }} onBack={vi.fn()} onLogout={vi.fn()} />)
    await screen.findByText(/^Vacío/)
    await waitFor(() => expect(screen.getByLabelText('Llega a')).toHaveValue('sur'))
    return { user, field: screen.getByLabelText('Producto') }
  }

  const save = () => screen.getByRole('button', { name: 'Guardar envío' })

  it('se elige de la lista y el renglón lleva ese producto', async () => {
    const { user, field } = await renderReady()
    await user.type(field, 'cho')
    await user.click(await screen.findByRole('button', { name: /Chorizo/ }))
    expect(field).toHaveValue('Chorizo')
    await user.type(screen.getByLabelText('Cantidad'), '5')
    await user.click(screen.getByRole('button', { name: '+ Agregar' }))
    expect(screen.getByRole('list', { name: 'Productos del envío' })).toHaveTextContent('Chorizo')
    await user.click(save())
    await waitFor(() => expect(window.hw.createStoreTransfer).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ productId: 'p-chorizo', quantity: 5, unit: 'kg', estimatedValue: null }],
    })))
  })

  it('el nombre exacto sin tildes ni mayúsculas vale como elegido', async () => {
    const { user, field } = await renderReady()
    await user.type(field, 'VACIO')
    await user.type(screen.getByLabelText('Cantidad'), '1')
    await user.click(save())
    await waitFor(() => expect(window.hw.createStoreTransfer).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ productId: 'p-vacio', quantity: 1, unit: 'kg', estimatedValue: null }],
    })))
  })

  it('un texto que no es del catálogo no se guarda: va al campo y lo explica', async () => {
    const { user, field } = await renderReady()
    await user.type(field, 'Lengua')
    expect(await screen.findByText('No está en el catálogo.')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Cantidad'), '2')
    expect(save()).toBeEnabled()
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí el producto de la lista.')
    expect(field).toHaveFocus()
    expect(field.className).toContain('border-danger')
    await user.click(screen.getByRole('button', { name: '+ Agregar' }))
    expect(screen.queryByRole('list', { name: 'Productos del envío' })).not.toBeInTheDocument()
    expect(window.hw.createStoreTransfer).not.toHaveBeenCalled()
  })

  it('cambiar el texto después de elegir suelta el producto', async () => {
    const { user, field } = await renderReady()
    await user.type(field, 'cho')
    await user.click(await screen.findByRole('button', { name: /Chorizo/ }))
    await user.type(field, ' colorado')
    await user.type(screen.getByLabelText('Cantidad'), '2')
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí el producto de la lista.')
    expect(window.hw.createStoreTransfer).not.toHaveBeenCalled()

    await user.clear(field)
    await user.type(field, 'Nalga')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(field.className).not.toContain('border-danger')
    await user.click(save())
    await waitFor(() => expect(window.hw.createStoreTransfer).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ productId: 'p-nalga', quantity: 2, unit: 'kg', estimatedValue: null }],
    })))
  })

  it('con dos productos del mismo nombre hay que elegir cuál', async () => {
    vi.mocked(window.hw.getAllProducts).mockResolvedValue({
      ok: true,
      data: [product('p-uno', 'Matambre', { pluNumber: 20 }), product('p-dos', 'Matambre', { pluNumber: 160 })],
    })
    const { user, field } = await renderReady()
    await user.type(field, 'Matambre')
    await user.type(screen.getByLabelText('Cantidad'), '2')
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí el producto de la lista.')
    expect(window.hw.createStoreTransfer).not.toHaveBeenCalled()

    await user.click(await screen.findByRole('button', { name: /PLU 160/ }))
    await user.click(save())
    await waitFor(() => expect(window.hw.createStoreTransfer).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ productId: 'p-dos', quantity: 2, unit: 'kg', estimatedValue: null }],
    })))
  })

  it('al cambiar el origen, lo que allá no está disponible deja de estar elegido', async () => {
    vi.mocked(window.hw.getAllProducts).mockImplementation(async storeId => ({
      ok: true,
      data: storeId === 'norte' ? CATALOG : [product('p-asado', 'Asado')],
    }))
    const { user, field } = await renderReady('admin')
    await user.type(field, 'Asado')
    await user.type(screen.getByLabelText('Cantidad'), '2')
    await user.click(screen.getByRole('button', { name: '+ Agregar' }))
    await user.type(field, 'Nalga')
    await user.type(screen.getByLabelText('Cantidad'), '3')
    await user.selectOptions(screen.getByLabelText('Sale de'), 'sur')
    await waitFor(() => expect(window.hw.getAllProducts).toHaveBeenLastCalledWith('sur'))
    await user.click(save())
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí el producto de la lista.')
    // Lo ya agregado se conserva: el id del producto es el mismo en todos los locales.
    expect(screen.getByRole('list', { name: 'Productos del envío' })).toHaveTextContent('Asado')
    expect(window.hw.createStoreTransfer).not.toHaveBeenCalled()
  })

  it('la cajera que carga algo que sale del otro local elige con el catálogo del suyo, sin valor sugerido', async () => {
    vi.mocked(window.hw.getAllProducts).mockImplementation(async storeId => (
      storeId === 'norte'
        ? { ok: true, data: [product('p-asado', 'Asado', { price: 10000, available: false })] }
        : { ok: false, error: 'Solo podés editar el catálogo de tu local.' }
    ))
    const { user, field } = await renderReady()
    await user.selectOptions(screen.getByLabelText('Sale de'), 'sur')
    await waitFor(() => expect(screen.getByLabelText('Llega a')).toHaveValue('norte'))
    await user.type(field, 'Asado')
    await user.type(screen.getByLabelText('Cantidad'), '2')
    expect(screen.getByLabelText('Valor estimado')).toHaveValue('')
    await user.click(save())
    await waitFor(() => expect(window.hw.createStoreTransfer).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ productId: 'p-asado', quantity: 2, unit: 'kg', estimatedValue: null }],
      fromStoreId: 'sur',
    })))
    expect(window.hw.getAllProducts).not.toHaveBeenCalledWith('sur')
  })
})
