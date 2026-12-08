import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ProductFormModal } from '../AdminScreen'
import { pluStatusOf } from '../../components/catalog/PluField'
import type { AdminProductRow } from '../../types/hw-api'

function row(id: string, name: string, plu: number | null, extra: Partial<AdminProductRow> = {}): AdminProductRow {
  return {
    id,
    name,
    category: 'beef_cut',
    unit: 'kg',
    pluNumber: plu,
    active: true,
    price: 10_000,
    available: true,
    purchasePackLabel: null,
    purchasePackContents: null,
    ...extra,
  }
}

const CATALOG: AdminProductRow[] = [
  row('asado', 'Asado', 1),
  row('bife', 'Bife ancho', 2),
  row('vacio', 'Vacío', 4),
  row('pollo', 'Pollo entero', 100, { category: 'poultry' }),
  row('nuevo', 'Sin número todavía', null),
]

const STORES = [{ id: 's1', name: 'Local A' }]

function mockHw() {
  window.hw = {
    getAllProducts: vi.fn().mockResolvedValue({ ok: true, data: CATALOG }),
    createProduct: vi.fn().mockResolvedValue({ ok: true, data: { id: 'new-id' } }),
    updateProduct: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
    setProductPrices: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
    listCatalogAudit: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getProductPriceHistory: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
    onUiSettingsChanged: vi.fn(() => () => {}),
  } as unknown as typeof window.hw
}

function pluInput() {
  return screen.getByRole('textbox', { name: /Número de PLU/ })
}

describe('pluStatusOf', () => {
  it('distingue vacío, inválido, propio, libre y ocupado', () => {
    expect(pluStatusOf('', CATALOG)).toEqual({ kind: 'empty' })
    expect(pluStatusOf('0', CATALOG)).toEqual({ kind: 'invalid' })
    expect(pluStatusOf('4', CATALOG, 'vacio', 4)).toEqual({ kind: 'own', plu: 4 })
    expect(pluStatusOf('30', CATALOG)).toEqual({ kind: 'free', plu: 30 })
    expect(pluStatusOf('4', CATALOG)).toEqual({ kind: 'taken', plu: 4, ownerName: 'Vacío' })
  })
})

describe('ProductFormModal — campo PLU que ayuda', () => {
  beforeEach(() => {
    mockHw()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  function renderCreate() {
    const onSaved = vi.fn()
    render(
      <ProductFormModal storeId="s1" stores={STORES} catalogProducts={CATALOG} onClose={() => {}} onSaved={onSaved} />,
    )
    return { user: userEvent.setup(), onSaved }
  }

  it('avisa al instante si el número está ocupado o libre', async () => {
    const { user } = renderCreate()
    expect(screen.getByText('Sin número: no se carga en la balanza.')).toBeInTheDocument()

    await user.type(pluInput(), '4')
    expect(screen.getByText('Ocupado por Vacío')).toBeInTheDocument()
    expect(pluInput()).toHaveAttribute('aria-invalid', 'true')

    await user.clear(pluInput())
    await user.type(pluInput(), '30')
    expect(screen.getByText('Libre · Vacuno')).toBeInTheDocument()
    expect(pluInput()).not.toHaveAttribute('aria-invalid')
  })

  it('sugiere los primeros libres del bloque de la categoría y se eligen con un clic', async () => {
    const { user } = renderCreate()
    expect(screen.getByText('Libres en Vacuno:')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Usar el 1' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Usar el 3' }))
    expect(pluInput()).toHaveValue('3')
    expect(screen.getByText('Libre · Vacuno')).toBeInTheDocument()
    expect(screen.queryByText('Libres en Vacuno:')).not.toBeInTheDocument()
  })

  it('en Otros no sugiere números (cae en varios bloques)', async () => {
    const { user } = renderCreate()
    const category = screen.getAllByRole('combobox')[0]!
    await user.selectOptions(category, 'other')
    expect(screen.queryByText(/^Libres en/)).not.toBeInTheDocument()
  })

  it('guardar con un número ocupado marca el campo, le da el foco y no crea nada', async () => {
    const { user, onSaved } = renderCreate()
    await user.type(screen.getByPlaceholderText('Nombre del producto'), 'Matambre')
    await user.type(pluInput(), '4')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(screen.getByText('El 4 ya lo tiene Vacío. Elegí otro número o dejalo vacío.')).toBeInTheDocument()
    expect(pluInput()).toHaveFocus()
    expect(window.hw.createProduct).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('si otra PC ocupó el número, el error del guardado va al campo PLU', async () => {
    window.hw.createProduct = vi.fn().mockResolvedValue({
      ok: false,
      error: 'El PLU 30 ya está en uso por "Matambre".',
      code: 'PLU_CONFLICT',
    })
    const { user } = renderCreate()
    await user.type(screen.getByPlaceholderText('Nombre del producto'), 'Entraña')
    await user.type(pluInput(), '30')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(pluInput()).toHaveFocus())
    expect(screen.getByText('El PLU 30 ya está en uso por "Matambre".')).toBeInTheDocument()
    expect(pluInput()).toHaveAttribute('aria-invalid', 'true')
  })

  it('al editar, su propio número no figura como ocupado', async () => {
    render(
      <ProductFormModal
        storeId="s1"
        stores={STORES}
        product={CATALOG[2]}
        catalogProducts={CATALOG}
        onClose={() => {}}
        onSaved={() => {}}
      />,
    )
    expect(screen.getByText('Es su número actual · Vacuno.')).toBeInTheDocument()
    // Espera los precios que la ventana pide al abrir en modo edición.
    expect(await screen.findByDisplayValue('10.000')).toBeInTheDocument()
  })

  it('sin la lista del catálogo sigue validando el rango al guardar', async () => {
    render(<ProductFormModal storeId="s1" stores={STORES} onClose={() => {}} onSaved={() => {}} />)
    const user = userEvent.setup()
    expect(screen.queryByText(/Sin número/)).not.toBeInTheDocument()

    await user.type(screen.getByPlaceholderText('Nombre del producto'), 'Prueba')
    await user.type(pluInput(), '0')
    expect(screen.getByText('Tiene que ser un número del 1 al 999.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(window.hw.createProduct).not.toHaveBeenCalled()
    expect(pluInput()).toHaveFocus()
  })
})
