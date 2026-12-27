import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ExpenseModal from '../ExpenseModal'

function mockRects(): void {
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

describe('ExpenseModal — teclado de las listas', () => {
  const onCancel = vi.fn()

  beforeEach(() => {
    onCancel.mockReset()
    mockRects()
    window.hw = {
      listProviders: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { id: 'guido', name: 'Guido', intakeKind: null },
          { id: 'gustavo', name: 'Gustavo', intakeKind: null },
        ],
      }),
      getExpenseCategories: vi.fn().mockResolvedValue({ ok: true, data: ['Bolsas', 'Limpieza'] }),
      getInitStatus: vi.fn().mockResolvedValue({ ok: true, data: { businessName: 'Nombre del negocio' } }),
      getUserOpenShift: vi.fn().mockResolvedValue({ ok: false }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getMerchVisitDraft: vi.fn().mockResolvedValue({ ok: true, data: null }),
      getProviderDebt: vi.fn().mockResolvedValue({ ok: true, data: { balance: 0 } }),
      getProviderPurchasePrices: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getAllProducts: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      discardMerchVisitDraft: vi.fn().mockResolvedValue({ ok: true }),
    } as unknown as typeof window.hw
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('elige el proveedor con flechas y Enter, y Escape cierra la lista', async () => {
    const user = userEvent.setup()
    render(<ExpenseModal onRegistered={vi.fn()} onCancel={onCancel} />)
    const field = await screen.findByPlaceholderText('Nombre del proveedor…')
    await user.type(field, 'g')

    expect(await screen.findByText('Guido')).toBeInTheDocument()
    expect(document.querySelector('[data-suggest-marked="true"]')).toHaveTextContent('Guido')
    expect(fireEvent.keyDown(field, { key: 'ArrowDown' })).toBe(false)
    expect(document.querySelector('[data-suggest-marked="true"]')).toHaveTextContent('Gustavo')
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false)
    expect(field).toHaveValue('Gustavo')
    expect(screen.queryByText('Guido')).not.toBeInTheDocument()

    await user.clear(field)
    await user.type(field, 'g')
    expect(await screen.findByText('Guido')).toBeInTheDocument()
    fireEvent.keyDown(field, { key: 'Escape' })
    expect(screen.queryByText('Guido')).not.toBeInTheDocument()
    expect(onCancel).not.toHaveBeenCalled()
    fireEvent.keyDown(field, { key: 'Escape' })
    await waitFor(() => expect(onCancel).toHaveBeenCalledTimes(1))
  })

  it('media res y delantero se cargan en Mercadería, sin pestaña aparte', async () => {
    // jsdom no tiene scrollIntoView y el renglón nuevo se muestra con eso.
    Element.prototype.scrollIntoView = vi.fn()
    const user = userEvent.setup()
    render(<ExpenseModal onRegistered={vi.fn()} onCancel={onCancel} />)
    const field = await screen.findByPlaceholderText('Nombre del proveedor…')
    await user.type(field, 'g')
    expect(await screen.findByText('Guido')).toBeInTheDocument()
    fireEvent.keyDown(field, { key: 'Enter' })

    expect(screen.queryByRole('tab', { name: 'Entró y no se pagó acá' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delantero' }))
    expect(screen.getByText('Monto pagado por la entrega')).toBeInTheDocument()
    expect(screen.queryByText('Precio (opcional, $/kg)')).not.toBeInTheDocument()
  })

  it('muestra la cuenta sin signos menos, y lo pagado al otro local no queda a favor de este', async () => {
    Element.prototype.scrollIntoView = vi.fn()
    const user = userEvent.setup()
    vi.mocked(window.hw.getUserOpenShift).mockResolvedValue({ ok: true, data: { storeId: 'norte' } } as never)
    vi.mocked(window.hw.getStores).mockResolvedValue({ ok: true, data: [{ id: 'norte', name: 'Norte' }, { id: 'sur', name: 'Sur' }] } as never)
    vi.mocked(window.hw.getProviderDebt).mockImplementation(async query => ({
      ok: true, data: { balance: query.storeId === 'sur' ? 5000 : 2000 },
    }) as never)
    render(<ExpenseModal onRegistered={vi.fn()} onCancel={onCancel} />)
    const field = await screen.findByPlaceholderText('Nombre del proveedor…')
    await user.type(field, 'Guido')
    await user.click(await screen.findByRole('tab', { name: 'Solo insumos' }))
    await user.type(screen.getByLabelText('Total de la visita'), '10000')
    await user.type(screen.getByLabelText('Entregado al proveedor'), '9000')
    const row = (label: string) => screen.getByText(label).parentElement
    await waitFor(() => expect(row('Total a pagar')).toHaveTextContent(/12\.000/))
    expect(row('Entregado')).toHaveTextContent(/^Entregado\$\s?9\.000$/)
    expect(row('Queda debiendo')).toHaveTextContent(/3\.000/)

    // 12.000 cierran este local; los otros 4.000 van al otro.
    await user.clear(screen.getByLabelText('Entregado al proveedor'))
    await user.type(screen.getByLabelText('Entregado al proveedor'), '16000')
    expect(row('Queda a favor')).toHaveTextContent(/4\.000/)
    await user.click(screen.getByLabelText('El pago corresponde a deuda de otro local'))
    expect(await screen.findByText('Este local queda sin deuda')).toBeInTheDocument()
    expect(row('De eso, al otro local')).toHaveTextContent(/4\.000/)
    expect(row('El otro local queda debiendo')).toHaveTextContent(/1\.000/)
  })

  it('bolsas con otros kilos: avisa qué cambió y manda los kilos de cada bolsa', async () => {
    Element.prototype.scrollIntoView = vi.fn()
    const user = userEvent.setup()
    const confirmMerchVisit = vi.fn().mockResolvedValue({ ok: false, error: 'corte del test' })
    Object.assign(window.hw, { confirmMerchVisit })
    vi.mocked(window.hw.getUserOpenShift).mockResolvedValue({ ok: true, data: { storeId: 'norte' } } as never)
    vi.mocked(window.hw.getAllProducts).mockResolvedValue({
      ok: true, data: [{ id: 'patitas', name: 'Patitas', unit: 'kg', pluNumber: 40, category: 'chicken', active: true, available: true }],
    } as never)
    vi.mocked(window.hw.getProviderPurchasePrices).mockResolvedValue({
      ok: true,
      data: [{
        productKey: 'p:patitas', name: 'Patitas', costUnit: 'pack', unitCost: 12_000, packContents: null,
        packKg: 4, packLabel: 'Bolsa', weighMode: null, notForSale: false,
      }],
    } as never)
    render(<ExpenseModal onRegistered={vi.fn()} onCancel={onCancel} />)
    const field = await screen.findByPlaceholderText('Nombre del proveedor…')
    await user.type(field, 'g')
    expect(await screen.findByText('Guido')).toBeInTheDocument()
    fireEvent.keyDown(field, { key: 'Enter' })
    const search = await screen.findByPlaceholderText('Buscar producto…')
    await user.type(search, 'Patitas')
    await screen.findByText('PLU 40')
    fireEvent.keyDown(search, { key: 'Enter' })
    await user.type(screen.getByLabelText('Bolsas'), '3')
    const kilos = screen.getByLabelText('Kilos de cada bolsa')
    expect(kilos).toHaveValue('4')
    await user.clear(kilos)
    await user.type(kilos, '5')
    await user.click(screen.getByRole('button', { name: 'Registrar' }))
    expect(await screen.findByText('1 bolsa = 4 kg → 5 kg')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Recordar los nuevos' }))
    await user.click(await screen.findByRole('button', { name: 'Confirmar' }))
    expect(confirmMerchVisit).toHaveBeenCalledWith(expect.objectContaining({
      acceptPriceUpdates: true,
      lines: [expect.objectContaining({ packCount: 3, packKg: 5, purchasePackLabel: 'Bolsa', costUnit: 'pack', unitCost: 12_000 })],
    }))
  })

  it('al faltar un dato abre ese producto y lleva al campo', async () => {
    Element.prototype.scrollIntoView = vi.fn()
    const user = userEvent.setup()
    render(<ExpenseModal onRegistered={vi.fn()} onCancel={onCancel} />)
    await user.type(await screen.findByPlaceholderText('Nombre del proveedor…'), 'Guido')
    const search = await screen.findByPlaceholderText('Buscar producto…')
    await user.type(search, 'Pechuga')
    fireEvent.keyDown(search, { key: 'Enter' })
    await user.type(screen.getByLabelText('Kilos'), '10')
    await user.type(search, 'Alitas')
    fireEvent.keyDown(search, { key: 'Enter' })
    await user.type(screen.getByLabelText('Kilos'), '5')
    await user.type(screen.getByRole('textbox', { name: 'Precio por kilo' }), '2000')
    // Solo un producto abierto por vez; el otro dice qué le falta.
    expect(screen.getAllByLabelText('Kilos')).toHaveLength(1)
    expect(screen.getByRole('button', { name: /Pechuga.*Falta el precio/ })).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', { name: 'Registrar' }))
    expect(screen.getByRole('button', { name: /Pechuga/ , expanded: true })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Precio por kilo' })).toHaveFocus()
    expect(screen.getByLabelText('Kilos')).toHaveValue('10')
  })

  it('elige el concepto de Otros con el teclado', async () => {
    const user = userEvent.setup()
    render(<ExpenseModal onRegistered={vi.fn()} onCancel={onCancel} />)
    await screen.findByPlaceholderText('Nombre del proveedor…')
    await user.click(screen.getByRole('tab', { name: 'Otros' }))
    const field = screen.getByPlaceholderText('Supermercado, seguro, devolución a un cliente…')
    await user.type(field, 'bol')
    expect(await screen.findByText('Bolsas')).toBeInTheDocument()
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false)
    expect(field).toHaveValue('Bolsas')
  })

  it('elige el concepto de insumos con el teclado', async () => {
    const user = userEvent.setup()
    vi.mocked(window.hw.listProviders).mockResolvedValue({
      ok: true,
      data: [{ id: 'papel', name: 'Papelera', intakeKind: 'insumos' }],
    })
    render(<ExpenseModal onRegistered={vi.fn()} onCancel={onCancel} />)
    const provider = await screen.findByPlaceholderText('Nombre del proveedor…')
    await user.type(provider, 'pap')
    expect(await screen.findByText('Papelera')).toBeInTheDocument()
    fireEvent.keyDown(provider, { key: 'Enter' })
    expect(provider).toHaveValue('Papelera')

    const concept = screen.getAllByPlaceholderText('Bolsas, limpieza…')
      .find(field => field.closest('[aria-hidden="true"]') == null)
    expect(concept).toBeTruthy()
    await user.type(concept!, 'bol')
    expect(await screen.findByText('Bolsas')).toBeInTheDocument()
    fireEvent.keyDown(concept!, { key: 'Enter' })
    expect(concept).toHaveValue('Bolsas')
  })
})
