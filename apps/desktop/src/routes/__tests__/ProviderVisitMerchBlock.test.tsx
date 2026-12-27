import { useState } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Modal } from '../../components/ui'
import ProviderVisitMerchBlock, { formLineFromProduct, type VisitCatalogProduct } from '../ProviderVisitMerchBlock'
import type { MerchVisitFormLine } from '@carniceria/shared'

const aguja: VisitCatalogProduct = { id: 'aguja', name: 'Aguja', unit: 'kg', pluNumber: 6 }
const asado: VisitCatalogProduct = { id: 'asado', name: 'Asado', unit: 'kg', pluNumber: 5 }

function mockSuggestLayout(): void {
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

function renderSearch(products: VisitCatalogProduct[], onChange = vi.fn()) {
  mockSuggestLayout()
  const view = render(
    <Modal open onClose={() => {}} title="Gasto">
      <ProviderVisitMerchBlock products={products} memory={{}} lines={[]} onChange={onChange} />
    </Modal>,
  )
  return { ...view, onChange }
}

describe('ProviderVisitMerchBlock — búsqueda de lo que llegó', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('las flechas marcan la fila, Enter la agrega y la fila pide scroll', async () => {
    const user = userEvent.setup()
    const { onChange } = renderSearch([aguja, asado])
    const field = screen.getByPlaceholderText('Buscar producto…') as HTMLInputElement
    await user.type(field, 'a')

    expect(await screen.findByRole('button', { name: /Aguja/ })).toHaveAttribute('tabindex', '-1')
    expect(screen.getByRole('button', { name: /Asado/ })).toHaveAttribute('tabindex', '-1')
    expect(document.querySelector('[data-merch-marked="true"]')).toHaveTextContent('Aguja')

    field.setSelectionRange(0, 0)
    const calls: HTMLElement[] = []
    const seen: Array<boolean | ScrollIntoViewOptions | undefined> = []
    const previousScroll = HTMLElement.prototype.scrollIntoView
    HTMLElement.prototype.scrollIntoView = function (this: HTMLElement, arg?: boolean | ScrollIntoViewOptions) {
      calls.push(this)
      seen.push(arg)
    }
    function onKey(event: Event): void {
      if (!(event instanceof KeyboardEvent) || event.defaultPrevented) return
      if (event.key === 'ArrowUp') field.setSelectionRange(0, 0)
      if (event.key === 'ArrowDown') field.setSelectionRange(field.value.length, field.value.length)
    }
    field.addEventListener('keydown', onKey)
    try {
      expect(fireEvent.keyDown(field, { key: 'ArrowDown' })).toBe(false)
      expect(field.selectionStart).toBe(0)
      const marked = document.querySelector<HTMLElement>('[data-merch-marked="true"]')
      expect(marked).toHaveTextContent('Asado')
      expect(marked).toHaveClass('w-full', 'bg-accent-soft')
      expect(calls.at(-1)).toBe(marked)
      expect(seen.at(-1)).toEqual({ block: 'nearest' })

      expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false)
      expect(onChange).toHaveBeenCalledTimes(1)
      const added = onChange.mock.calls[0][0] as MerchVisitFormLine[]
      expect(added).toHaveLength(1)
      expect(added[0].name).toBe('Asado')
      expect(added[0].productId).toBe('asado')
    } finally {
      field.removeEventListener('keydown', onKey)
      HTMLElement.prototype.scrollIntoView = previousScroll
    }
  })

  it('Escape cierra la lista y no el modal; la flecha siguiente elige «No se vende»', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const onChange = vi.fn()
    mockSuggestLayout()
    render(
      <Modal open onClose={onClose} title="Gasto">
        <ProviderVisitMerchBlock products={[aguja]} memory={{}} lines={[]} onChange={onChange} />
      </Modal>,
    )
    const field = screen.getByPlaceholderText('Buscar producto…')
    await user.type(field, 'hueso')
    expect(await screen.findByRole('button', { name: /Agregar «hueso»/ })).toBeInTheDocument()

    expect(fireEvent.keyDown(field, { key: 'Escape' })).toBe(false)
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Agregar «hueso»/ })).not.toBeInTheDocument()

    await user.type(field, 's')
    expect(await screen.findByRole('button', { name: /Agregar «huesos»/ })).toBeInTheDocument()
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    expect(document.querySelector('[data-merch-marked="true"]')).toHaveTextContent('No se vende')
    fireEvent.keyDown(field, { key: 'Enter' })
    const added = onChange.mock.calls[0][0] as MerchVisitFormLine[]
    expect(added[0].name).toBe('huesos')
    expect(added[0].notForSale).toBe(true)
  })

  it('Ctrl+Enter desde la línea enfoca la búsqueda y no agrega otra', () => {
    const onChange = vi.fn()
    mockSuggestLayout()
    render(
      <Modal open onClose={() => {}} title="Gasto">
        <ProviderVisitMerchBlock
          products={[aguja]}
          memory={{}}
          lines={[formLineFromProduct(aguja)]}
          onChange={onChange}
        />
      </Modal>,
    )
    const kilos = screen.getByLabelText('Kilos')
    kilos.focus()
    expect(fireEvent.keyDown(kilos, { key: 'Enter', ctrlKey: true })).toBe(false)
    expect(screen.getByPlaceholderText('Buscar producto…')).toHaveFocus()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('el chip de media res pide el monto de la entrega', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    mockSuggestLayout()
    const view = render(
      <Modal open onClose={() => {}} title="Gasto">
        <ProviderVisitMerchBlock products={[]} memory={{}} lines={[]} onChange={onChange} />
      </Modal>,
    )
    await user.click(screen.getByRole('button', { name: 'Media res' }))
    const added = onChange.mock.calls[0]?.[0] as MerchVisitFormLine[]
    expect(added[0]?.name).toBe('Media res')
    expect(added[0]?.deliveryPaidRaw).toBe('')
    HTMLElement.prototype.scrollIntoView = vi.fn()
    view.rerender(
      <Modal open onClose={() => {}} title="Gasto">
        <ProviderVisitMerchBlock products={[]} memory={{}} lines={added} onChange={onChange} />
      </Modal>,
    )
    expect(screen.getByText('Monto pagado por la entrega')).toBeInTheDocument()
    expect(screen.queryByText('Precio (opcional, $/kg)')).not.toBeInTheDocument()
  })
})

describe('ProviderVisitMerchBlock — «No se vende» recordado', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('ofrece el insumo que ese proveedor ya trajo, con el último precio y marcado', async () => {
    mockSuggestLayout()
    const onChange = vi.fn()
    render(
      <Modal open onClose={() => {}} title="Gasto">
        <ProviderVisitMerchBlock
          products={[]}
          memory={{
            'c:pan rallado': {
              unitCost: 1500, costUnit: 'kg', packContents: null, weighMode: null, name: 'Pan rallado', notForSale: true,
            },
            'p:vacio': { unitCost: 9000, costUnit: 'kg', packContents: null, weighMode: null, name: 'Vacío' },
          }}
          lines={[]}
          onChange={onChange}
        />
      </Modal>,
    )
    const user = userEvent.setup()
    await user.type(screen.getByPlaceholderText(/Buscar producto/), 'pan')
    const option = await screen.findByText(/No se vende: «Pan rallado» · /)
    await user.click(option)
    const line = onChange.mock.calls.at(-1)?.[0]?.[0] as MerchVisitFormLine
    expect(line).toMatchObject({ name: 'Pan rallado', notForSale: true, costUnit: 'kg', catalogUnit: 'kg' })
    expect(line.unitCostRaw).toMatch(/^1\.500/)
    expect(screen.queryByText(/Vacío/)).not.toBeInTheDocument()
  })
})

describe('ProviderVisitMerchBlock — envases con kilos', () => {
  const patitas: VisitCatalogProduct = { id: 'patitas', name: 'Patitas de pollo', unit: 'kg', pluNumber: 40 }
  const bolsaBlanca: VisitCatalogProduct = { id: 'blanca', name: 'Bolsa blanca', unit: 'unit', pluNumber: 901 }
  const memory = {
    unitCost: 12_000, costUnit: 'pack' as const, packContents: null, weighMode: null, packKg: 2.5, packLabel: 'Bolsa', name: 'Patitas de pollo',
  }

  /** Igual que el formulario real: lo que cambia vuelve a la pantalla. */
  function Form({ products, initial, onLines }: {
    products: VisitCatalogProduct[]; initial: MerchVisitFormLine; onLines?: (lines: MerchVisitFormLine[]) => void
  }) {
    const [lines, setLines] = useState([initial])
    return (
      <ProviderVisitMerchBlock products={products} memory={{}} lines={lines} onChange={next => { setLines(next); onLines?.(next) }} />
    )
  }

  it('patitas en bolsas: pide los kilos de cada una y muestra la cuenta', async () => {
    const user = userEvent.setup()
    const onLines = vi.fn()
    render(<Form products={[patitas]} initial={formLineFromProduct(patitas)} onLines={onLines} />)
    await user.click(screen.getByRole('button', { name: 'Bolsa' }))
    await user.type(screen.getByLabelText('Bolsas'), '3')
    await user.type(screen.getByRole('textbox', { name: 'Precio por bolsa' }), '12000')
    expect(screen.getByText('3 bolsas × $ 12.000 · Faltan los kilos')).toHaveClass('text-warning')
    await user.type(screen.getByLabelText('Kilos de cada bolsa'), '5')
    expect(screen.getByText('3 bolsas × 5 kg = 15 kg')).toBeInTheDocument()
    expect(screen.getByText('3 bolsas × $ 12.000 · 15 kg')).toHaveClass('text-muted')
    expect(screen.getAllByText(/\$\s?36\.000/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Todas iguales' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Una por una' })).toBeInTheDocument()

    // Cambiar el envase no borra lo cargado.
    await user.click(screen.getByRole('button', { name: 'Caja' }))
    expect(screen.getByText('3 cajas × 5 kg = 15 kg')).toBeInTheDocument()
    expect(onLines.mock.calls.at(-1)?.[0][0]).toMatchObject({ purchasePackLabel: 'Caja', packKgRaw: '5', packCountRaw: '3' })
  })

  it('lo recordado de ese proveedor viene puesto', () => {
    const line = formLineFromProduct(patitas, memory)
    expect(line).toMatchObject({ costUnit: 'pack', purchasePackLabel: 'Bolsa', packKgRaw: '2,5', packCountRaw: '' })
    render(<Form products={[patitas]} initial={line} />)
    expect(screen.getByLabelText('Kilos de cada bolsa')).toHaveValue('2,5')
  })

  it('el peso total reemplaza la cuenta', async () => {
    const user = userEvent.setup()
    render(<Form products={[patitas]} initial={{ ...formLineFromProduct(patitas, memory), packCountRaw: '3' }} />)
    await user.click(screen.getByRole('button', { name: 'Peso total' }))
    expect(screen.queryByText('3 bolsas × 2,5 kg = 7,5 kg')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('1 bolsa =')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Kilos de cada bolsa')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Peso total (kg)'), '7,2')
    expect(screen.getByText('3 bolsas × $ 12.000 · 7,2 kg')).toBeInTheDocument()
    // Al volver, los kilos recordados siguen puestos.
    await user.click(screen.getByRole('button', { name: 'Todas iguales' }))
    expect(screen.getByLabelText('Kilos de cada bolsa')).toHaveValue('2,5')
  })

  it('bolsas para clientes: el paquete se anota con sus unidades', async () => {
    const user = userEvent.setup()
    render(<Form products={[bolsaBlanca]} initial={formLineFromProduct(bolsaBlanca)} />)
    await user.click(screen.getByRole('button', { name: 'Paquete' }))
    expect(screen.getByLabelText('1 paquete =')).toHaveAttribute('placeholder', 'unidades')
    expect(screen.queryByLabelText(/Kilos de cada/)).not.toBeInTheDocument()
  })

  it('el pollo en cajones se carga como siempre', async () => {
    const user = userEvent.setup()
    render(<Form products={[]} initial={{ ...formLineFromProduct({ ...patitas, name: 'Pollo' }), productId: null }} />)
    await user.click(screen.getByRole('button', { name: 'Cajón' }))
    await user.type(screen.getByLabelText('Cajones'), '2')
    await user.type(screen.getByRole('textbox', { name: 'Precio por cajón' }), '45000')
    expect(screen.getByLabelText('1 cajón =')).toBeInTheDocument()
    expect(screen.getByText('2 cajones × $ 45.000')).toHaveClass('text-muted')
    expect(screen.getByRole('button', { name: 'Sin pesar' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Uno por uno' }))
    expect(screen.getByLabelText('Cajón 1 (kg)')).toBeInTheDocument()
    expect(screen.getByLabelText('Cajón 2 (kg)')).toBeInTheDocument()
  })
})
