import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import StockCountModal from '../StockCountModal'
import StockCountHistoryScreen from '../StockCountHistoryScreen'

const product = (id: string, pluNumber: number, name: string, unit: 'kg' | 'unit' = 'kg') => ({ id, pluNumber, name, unit })
const item = (over: Record<string, unknown>) => ({ id: 'i', stockCountId: 'c', catalogProductId: null, productId: 1, productName: 'Asado', quantityKg: null, quantityUnits: null, notes: null, countedAt: null, ...over })
const count = (over: Record<string, unknown> = {}) => ({
  id: 'c', storeId: 'cam', storeName: 'Camarones', countDate: '2027-01-03', recordedBy: 'cel', recordedByName: 'Celeste', itemCount: 2,
  createdAt: '2027-01-03T20:00:00.000Z', status: 'final', updatedAt: null, lastEditedBy: null, lastEditedByName: null, lastEditedAt: null, originalItems: null, items: [], ...over,
})

function setup(over: Record<string, unknown> = {}) {
  window.hw = {
    getProducts: vi.fn().mockResolvedValue({ ok: true, data: [product('p-asado', 1, 'Asado'), product('p-vacio', 5, 'Vacío'), product('p-huevo', 60, 'Maple', 'unit')] }),
    getStores: vi.fn().mockResolvedValue({ ok: true, data: [{ id: 'cam', name: 'Camarones' }, { id: 'sm', name: 'San Martín' }] }),
    getDraftStockCount: vi.fn().mockResolvedValue({ ok: true, data: null }),
    syncStockCounts: vi.fn().mockResolvedValue({ ok: true, data: { changed: 0 } }),
    createStockCount: vi.fn().mockImplementation(async (p: { status: string }) => ({ ok: true, data: count({ status: p.status }) })),
    listStockCounts: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getStockCountDetail: vi.fn(),
    discardStockCountDraft: vi.fn(),
    onCatalogSynced: vi.fn(() => () => undefined),
    getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
    setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
    onUiSettingsChanged: vi.fn(() => () => undefined),
    ...over,
  } as unknown as typeof window.hw
}
// jsdom no desplaza.
Element.prototype.scrollTo = vi.fn() as unknown as typeof Element.prototype.scrollTo
const fields = async () => screen.findAllByPlaceholderText('Sin contar')

describe('Conteo de stock', () => {
  beforeEach(() => setup())

  it('0 es «No queda» y vacío no se guarda', async () => {
    render(<StockCountModal storeId="cam" onClose={vi.fn()} />)
    const [asado, , maple] = await fields()
    await userEvent.type(asado!, '0')
    await userEvent.type(maple!, '0')
    expect(screen.getAllByText('No queda')).toHaveLength(2)
    expect(screen.getByText('2 productos contados')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Finalizar conteo' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sí, finalizar' }))
    await waitFor(() => expect(window.hw.createStockCount).toHaveBeenCalledWith(expect.objectContaining({
      status: 'final',
      items: [
        expect.objectContaining({ catalogProductId: 'p-asado', productId: 1, quantityKg: 0, quantityUnits: null }),
        expect.objectContaining({ catalogProductId: 'p-huevo', productId: 60, quantityKg: null, quantityUnits: 0 }),
      ],
    })))
  })

  it('restar todo lo anotado deja 0, no vacío', async () => {
    render(<StockCountModal storeId="cam" onClose={vi.fn()} />)
    const [asado] = await fields()
    await userEvent.type(asado!, '5')
    await userEvent.click(screen.getByRole('button', { name: 'Restar a Asado' }))
    expect(asado).toHaveFocus()
    await userEvent.keyboard('5{Enter}')
    expect(asado).toHaveValue('0')
  })

  it('suma en el mismo campo, sin sacar la nota, y se ve el total mientras se escribe', async () => {
    render(<StockCountModal storeId="cam" onClose={vi.fn()} />)
    const [asado] = await fields()
    await userEvent.type(asado!, '12,5')
    await userEvent.click(screen.getByRole('button', { name: 'Sumar a Asado' }))
    await userEvent.keyboard('2,3')
    expect(asado).toHaveValue('12,5+2,3')
    expect(screen.getByText('= 14,8 kg')).toBeInTheDocument()
    expect(screen.getByLabelText('Nota de Asado')).toBeInTheDocument()

    // El botón otra vez sigue desde el total; Escape deshace solo lo último.
    await userEvent.click(screen.getByRole('button', { name: 'Sumar a Asado' }))
    await userEvent.keyboard('4')
    expect(asado).toHaveValue('14,8+4')
    await userEvent.keyboard('{Escape}')
    expect(asado).toHaveValue('14,8')
    expect(window.hw.createStockCount).not.toHaveBeenCalled()

    // Salir del campo con la cuenta escrita la deja resuelta.
    await userEvent.type(asado!, '+1')
    await userEvent.click(screen.getByLabelText('Nota de Asado'))
    expect(asado).toHaveValue('15,8')
  })

  it('finalizar con una cuenta a medio escribir guarda el total', async () => {
    render(<StockCountModal storeId="cam" onClose={vi.fn()} />)
    const [asado] = await fields()
    await userEvent.type(asado!, '12,5+2,3')
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar conteo' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sí, finalizar' }))
    await waitFor(() => expect(window.hw.createStockCount).toHaveBeenCalledWith(expect.objectContaining({
      status: 'final', items: [expect.objectContaining({ catalogProductId: 'p-asado', quantityKg: 14800 })],
    })))
  })

  it('Enter pasa al siguiente producto, también con la búsqueda puesta', async () => {
    render(<StockCountModal storeId="cam" onClose={vi.fn()} />)
    await fields()
    await userEvent.type(screen.getByLabelText('Asado (kilos)'), '12,5{Enter}3{Enter}30{Enter}')
    expect((await fields()).map(f => (f as HTMLInputElement).value)).toEqual(['12,5', '3', '30'])
    await userEvent.type(screen.getByPlaceholderText('Buscar producto o PLU…'), 'a')
    await userEvent.type(screen.getByLabelText('Vacío (kilos)'), '{Enter}')
    expect(screen.getByLabelText('Maple (unidades)')).toHaveFocus()
  })

  it('sigue el conteo guardado aunque el producto haya cambiado de PLU y de nombre', async () => {
    setup({ getDraftStockCount: vi.fn().mockResolvedValue({ ok: true, data: count({ items: [
      item({ catalogProductId: 'p-asado', productId: 5, productName: 'Asado viejo', quantityKg: 0 }),
      item({ id: 'j', productId: 60, productName: 'Maple', quantityUnits: 30 }),
    ] }) }) })
    render(<StockCountModal storeId="cam" onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('2 productos contados')).toBeInTheDocument())
    expect((await fields()).map(f => (f as HTMLInputElement).value)).toEqual(['0', '', '30'])
  })

  it('abrir y cerrar un conteo registrado no lo marca como corregido', async () => {
    setup({ getDraftStockCount: vi.fn().mockResolvedValue({ ok: true, data: count({ items: [item({ catalogProductId: 'p-asado', quantityKg: 5000 })] }) }) })
    const onClose = vi.fn()
    render(<StockCountModal storeId="cam" onClose={onClose} />)
    await screen.findByText('1 producto contado')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(window.hw.createStockCount).not.toHaveBeenCalled()
  })
})

describe('Historial de conteos', () => {
  it('muestra lo de esta PC y después lo que llega de la otra', async () => {
    setup({
      syncStockCounts: vi.fn().mockResolvedValue({ ok: true, data: { changed: 1 } }),
      listStockCounts: vi.fn().mockResolvedValueOnce({ ok: true, data: [] }).mockResolvedValue({ ok: true, data: [count()] }),
      getStockCountDetail: vi.fn().mockResolvedValue({ ok: true, data: count({ items: [item({ quantityKg: 0 }), item({ id: 'j', productId: 5, productName: 'Vacío', quantityKg: 12500 })] }) }),
    })
    render(<StockCountHistoryScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    await userEvent.click(await screen.findByRole('button', { name: /Camarones.*2 productos · Celeste/ }))
    const asado = (await screen.findByTitle('Asado')).closest('div')!.parentElement!
    expect(within(asado).getByText('No queda')).toBeInTheDocument()
    expect(screen.getByText(/12,5/)).toBeInTheDocument()
  })

  it('sin internet dice que puede faltar alguno', async () => {
    setup({ syncStockCounts: vi.fn().mockResolvedValue({ ok: false, error: 'Sin conexión. Puede faltar algún conteo hecho en otra PC.' }) })
    render(<StockCountHistoryScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    expect(await screen.findByText(/Puede faltar algún conteo/)).toBeInTheDocument()
  })
})
