import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within, act, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OrdersScreen from '../OrdersScreen'
import { resetOrderCreateDraft } from '../../lib/orderCreateDraft'
import { loadOrderChargeDraft, resetOrderChargeDrafts } from '../../lib/orderChargeDraft'
import { CHARGE_LINE_FLASH_MS } from '../../lib/orderTicketMatch'
import type { OrderRow } from '../../types/hw-api'

function order(overrides: Partial<OrderRow> & Pick<OrderRow, 'id' | 'pickupDate' | 'status' | 'customerName'>): OrderRow {
  return {
    storeId: 's1',
    phone: null,
    items: 'Asado · 1 kg',
    timeSlot: 'morning',
    pickupTime: null,
    priority: false,
    notes: null,
    depositAmount: 0,
    depositPayments: null,
    depositMethod: null,
    createdAt: '2026-09-02T10:00:00.000Z',
    createdBy: 'Cajera Ana',
    updatedAt: null,
    updatedBy: null,
    readyAt: null,
    readyBy: null,
    readyByName: null,
    budgetItems: [{
      productId: 'p1',
      name: 'Asado',
      unit: 'kg',
      pluNumber: 1,
      estimatedQty: 1,
      unitPrice: 20000,
    }],
    ...overrides,
  }
}

describe('OrdersScreen — lista Listos / Pendientes', () => {
  beforeEach(() => {
    resetOrderCreateDraft()
    resetOrderChargeDrafts()
    window.hw = {
      listOrders: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          order({ id: 'ready-1', pickupDate: '2026-09-02', status: 'ready', customerName: 'Update 3', readyAt: '2026-09-02T12:00:00.000Z', readyByName: 'Carnicero' }),
          order({ id: 'pend-1', pickupDate: '2026-09-04', status: 'pending', customerName: 'Update 4' }),
          order({
            id: 'del-1',
            pickupDate: '2026-09-01',
            status: 'delivered',
            customerName: 'Cliente reclamo',
            phone: '1144445555',
            updatedAt: '2026-09-01T18:00:00.000Z',
            updatedBy: 'Cajera Beto',
          }),
        ],
      }),
      getProducts: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getPieceWeights: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      onOrderSyncUpdated: vi.fn(() => () => {}),
    } as unknown as typeof window.hw
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('muestra lo que hay por retirar sin etiquetas de estado, y oculta entregados hasta buscar', async () => {
    const user = userEvent.setup()
    render(
      <OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />,
    )

    expect(await screen.findByText('Update 3')).toBeInTheDocument()
    expect(screen.getByText('Update 4')).toBeInTheDocument()
    expect(screen.queryByText('Cliente reclamo')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Listos/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Pendientes/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Pendiente')).not.toBeInTheDocument()
    expect(screen.queryByText('Listo')).not.toBeInTheDocument()
    expect(screen.queryByText('Activos')).not.toBeInTheDocument()
    expect(screen.queryByText('Últimos 30 días')).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Entregados y cancelados' }))
    expect(await screen.findByText('Cliente reclamo')).toBeInTheDocument()
    expect(screen.queryByText('Update 3')).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Por retirar' }))
    expect(await screen.findByText('Update 3')).toBeInTheDocument()

    const searchBox = screen.getByPlaceholderText('Buscar cliente, teléfono o producto')
    await user.type(searchBox, 'reclamo')
    expect(await screen.findByText('Cliente reclamo')).toBeInTheDocument()
    expect(screen.getByText('Resultados')).toBeInTheDocument()
  })

  it('con el interruptor de Listo prendido, al llegar Listo remoto actualiza el detalle abierto', async () => {
    const user = userEvent.setup()
    let onSync: (() => void) | undefined
    const pending = order({ id: 'pend-1', pickupDate: '2026-09-04', status: 'pending', customerName: 'Update 4' })
    const ready = order({
      id: 'pend-1',
      pickupDate: '2026-09-04',
      status: 'ready',
      customerName: 'Update 4',
      readyAt: '2026-09-04T15:10:00.000Z',
      readyByName: 'Juan',
    })
    vi.mocked(window.hw.listOrders).mockResolvedValue({
      ok: true,
      data: [
        order({ id: 'ready-1', pickupDate: '2026-09-02', status: 'ready', customerName: 'Update 3', readyAt: '2026-09-02T12:00:00.000Z', readyByName: 'Carnicero' }),
        pending,
      ],
    })
    window.hw.onOrderSyncUpdated = vi.fn(cb => {
      onSync = cb
      return () => {}
    })

    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" showReadyState />)
    expect(await screen.findByText('Update 4')).toBeInTheDocument()

    await user.click(rowText('Update 4'))
    const pendingCard = document.getElementById('order-pend-1')
    if (!pendingCard) throw new Error('No está la tarjeta del pedido pendiente')
    expect(within(pendingCard).queryByText(/Listo por/)).not.toBeInTheDocument()

    vi.mocked(window.hw.listOrders).mockResolvedValue({
      ok: true,
      data: [
        order({ id: 'ready-1', pickupDate: '2026-09-02', status: 'ready', customerName: 'Update 3', readyAt: '2026-09-02T12:00:00.000Z', readyByName: 'Carnicero' }),
        ready,
      ],
    })
    onSync?.()

    expect(await screen.findByText('Juan')).toBeInTheDocument()
    const updated = document.getElementById('order-pend-1')
    if (!updated) throw new Error('No está la tarjeta del pedido pendiente')
    expect(within(updated).getByText(/Listo por/)).toBeInTheDocument()
  })

  it('el alta nueva comparte el borrador y editar no lo pisa', async () => {
    const user = userEvent.setup()
    const { unmount } = render(
      <OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />,
    )
    expect(await screen.findByText('Update 4')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '+ Nuevo pedido' }))
    await user.type(await screen.findByPlaceholderText('Nombre'), 'Borrador Ana')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    unmount()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    expect(await screen.findByText('Update 4')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '+ Nuevo pedido' }))
    expect(await screen.findByPlaceholderText('Nombre')).toHaveValue('Borrador Ana')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    await user.click(rowText('Update 4'))
    const card = document.getElementById('order-pend-1')
    if (!card) throw new Error('No está la tarjeta del pedido pendiente')
    await user.click(menuButton(card))
    await user.click(await screen.findByRole('menuitem', { name: 'Editar' }))
    expect(screen.getByRole('dialog', { name: 'Editar pedido' })).toBeInTheDocument()
    expect(screen.getByPlaceholderText('Nombre')).toHaveValue('Update 4')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    await user.click(screen.getByRole('button', { name: '+ Nuevo pedido' }))
    expect(await screen.findByPlaceholderText('Nombre')).toHaveValue('Borrador Ana')
  })

  it('al cobrar, la etiqueta del PLU completa el peso y otra agrega un extra', async () => {
    vi.mocked(window.hw.getProducts).mockResolvedValue({
      ok: true,
      data: [
        { id: 'p1', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, price: 22000 },
        { id: 'p5', name: 'Vacío', category: 'beef_cut', unit: 'kg', pluNumber: 5, price: 21000 },
      ],
    })
    const user = userEvent.setup()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    expect(await screen.findByText('Update 3')).toBeInTheDocument()

    await user.click(rowText('Update 3'))
    const card = document.getElementById('order-ready-1')
    if (!card) throw new Error('No está la tarjeta del pedido')
    await user.click(within(card).getByRole('button', { name: 'Cobrar' }))

    expect(await screen.findByRole('heading', { name: 'Cobrar pedido' })).toBeInTheDocument()
    expect(await screen.findByText(/lista de hoy/i)).toBeInTheDocument()

    scanBarcode(kretzBarcode(1, 10000))
    expect(await screen.findByDisplayValue('0,5')).toBeInTheDocument()

    scanBarcode(kretzBarcode(5, 17535))
    expect(await screen.findByText('Extra')).toBeInTheDocument()
    expect(screen.getByText('Vacío')).toBeInTheDocument()
  })

  it('al cobrar, lee etiquetas Systel (23) y no cobra el ticket de suma (22)', async () => {
    vi.mocked(window.hw.getProducts).mockResolvedValue({
      ok: true,
      data: [
        { id: 'p1', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, price: 22000 },
      ],
    })
    const user = userEvent.setup()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    expect(await screen.findByText('Update 3')).toBeInTheDocument()

    await user.click(rowText('Update 3'))
    const card = document.getElementById('order-ready-1')
    if (!card) throw new Error('No está la tarjeta del pedido')
    await user.click(within(card).getByRole('button', { name: 'Cobrar' }))
    expect(await screen.findByText(/lista de hoy/i)).toBeInTheDocument()

    scanBarcode(systelBarcode('22', 1, 10000))
    expect(await screen.findByText('Código inválido.')).toBeInTheDocument()

    // El pedido está a $20.000 el kilo: un ticket de $10.000 son 500 g.
    scanBarcode(systelBarcode('23', 1, 10000))
    expect(await screen.findByDisplayValue('0,5')).toBeInTheDocument()
  })

  it('pide el precio de una picada antes de pasarla a la caja', async () => {
    vi.mocked(window.hw.listOrders).mockResolvedValue({
      ok: true,
      data: [order({
        id: 'picada-1',
        pickupDate: '2026-09-02',
        status: 'ready',
        customerName: 'Picada',
        readyAt: '2026-09-02T12:00:00.000Z',
        items: 'Picada especial',
        budgetItems: [{
          productId: 'pic',
          name: 'Picada especial',
          unit: 'kg',
          pluNumber: null,
          estimatedQty: 1.2,
          unitPrice: 0,
        }],
      })],
    })
    const inject = vi.fn()
    const user = userEvent.setup()
    render(
      <OrdersScreen
        isAdmin={false}
        onBack={() => {}}
        currentShiftId="shift-1"
        onInjectOrderCart={inject}
      />,
    )
    expect(await screen.findByText('Picada')).toBeInTheDocument()
    await user.click(screen.getByText('Picada'))
    const card = document.getElementById('order-picada-1')
    if (!card) throw new Error('No está la tarjeta del pedido')
    await user.click(within(card).getByRole('button', { name: 'Cobrar' }))
    expect(await screen.findByRole('heading', { name: 'Cobrar pedido' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(screen.getByText('Ingresá el precio de Picada especial.')).toBeInTheDocument()
    expect(inject).not.toHaveBeenCalled()
  })

  it('el borrador de cobro sobrevive al desmonte y no se mezcla entre pedidos', async () => {
    const user = userEvent.setup()
    const view = render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    expect(await screen.findByText('Update 3')).toBeInTheDocument()

    await openCharge(user, 'Update 3', 'order-ready-1')
    await user.type(screen.getByLabelText('Peso de Asado'), '2,5')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('heading', { name: 'Cobrar pedido' })).not.toBeInTheDocument()

    view.unmount()
    expect(loadOrderChargeDraft('ready-1')?.[0]?.qtyRaw).toBe('2,5')
    expect(loadOrderChargeDraft('pend-1')).toBeNull()

    const again = render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    expect(await screen.findByText('Update 4')).toBeInTheDocument()
    await openCharge(user, 'Update 4', 'order-pend-1')
    expect(screen.getByLabelText('Peso de Asado')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    await openCharge(user, 'Update 3', 'order-ready-1')
    expect(screen.getByLabelText('Peso de Asado')).toHaveValue('2,5')
    const weight = screen.getByLabelText('Peso de Asado')
    await user.clear(weight)
    await user.type(weight, '3')
    again.unmount()
    expect(loadOrderChargeDraft('ready-1')?.[0]?.qtyRaw).toBe('3')
  })

  it('pasar al POS conserva el borrador; cancelar el cobro ahí no lo borra', async () => {
    const user = userEvent.setup()
    render(
      <OrdersScreen
        isAdmin={false}
        onBack={() => {}}
        currentShiftId="shift-1"
        onInjectOrderCart={() => {}}
      />,
    )
    expect(await screen.findByText('Update 3')).toBeInTheDocument()

    await openCharge(user, 'Update 3', 'order-ready-1')
    await user.type(screen.getByLabelText('Peso de Asado'), '2,5')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))

    await openCharge(user, 'Update 3', 'order-ready-1')
    expect(screen.getByLabelText('Peso de Asado')).toHaveValue('2,5')
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))
    expect(loadOrderChargeDraft('ready-1')?.[0]?.qtyRaw).toBe('2,5')

    await openCharge(user, 'Update 3', 'order-ready-1')
    expect(screen.getByLabelText('Peso de Asado')).toHaveValue('2,5')
  })

  it('resalta una sola fila 1,5 s y corta el tiempo de la anterior', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.mocked(window.hw.getProducts).mockResolvedValue({
      ok: true,
      data: [
        { id: 'p1', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, price: 20000 },
        { id: 'p9', name: 'Ala', category: 'beef_cut', unit: 'kg', pluNumber: 9, price: 8000 },
      ],
    })
    const user = userEvent.setup({ delay: null, advanceTimers: vi.advanceTimersByTime })
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    expect(await screen.findByText('Update 3')).toBeInTheDocument()

    await openCharge(user, 'Update 3', 'order-ready-1')
    scanBarcode(kretzBarcode(1, 10000))
    expect(document.querySelector('[data-charge-line="0"] [data-charge-flash]')).toBeTruthy()
    expect(document.querySelectorAll('[data-charge-flash]')).toHaveLength(1)

    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    scanBarcode(kretzBarcode(9, 8000))
    expect(document.querySelector('[data-charge-line="0"] [data-charge-flash]')).toBeNull()
    expect(document.querySelector('[data-charge-line="1"] [data-charge-flash]')).toBeTruthy()
    expect(document.querySelectorAll('[data-charge-flash]')).toHaveLength(1)

    const rows = [...document.querySelectorAll('[data-charge-line]')].map(row => row.textContent ?? '')
    expect(rows[0]).toMatch(/Asado/)
    expect(rows[1]).toMatch(/Ala/)
    expect(rows[1]).toMatch(/Extra/)
    expect(rows[0]).not.toMatch(/Extra/)

    await act(async () => {
      vi.advanceTimersByTime(1400)
    })
    expect(document.querySelector('[data-charge-line="1"] [data-charge-flash]')).toBeTruthy()

    await act(async () => {
      vi.advanceTimersByTime(100)
    })
    expect(document.querySelector('[data-charge-flash]')).toBeNull()
    expect(CHARGE_LINE_FLASH_MS).toBe(1500)
  })

  it('al cambiar la variante muestra el nombre nuevo y debajo el del pedido', async () => {
    vi.mocked(window.hw.listOrders).mockResolvedValue({
      ok: true,
      data: [
        order({
          id: 'ready-1',
          pickupDate: '2026-09-02',
          status: 'ready',
          customerName: 'Update 3',
          readyAt: '2026-09-02T12:00:00.000Z',
          readyByName: 'Carnicero',
          budgetItems: [{
            productId: 'pack',
            name: 'Asado x2kg',
            unit: 'kg',
            pluNumber: 301,
            estimatedQty: 2,
            unitPrice: 14000,
          }],
        }),
      ],
    })
    vi.mocked(window.hw.getProducts).mockResolvedValue({
      ok: true,
      data: [
        { id: 'asado', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, price: 20000, baseProductId: null },
        { id: 'pack', name: 'Asado x2kg', category: 'beef_cut', unit: 'kg', pluNumber: 301, price: 15000, baseProductId: 'asado' },
      ],
    })
    const user = userEvent.setup()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    expect(await screen.findByText('Update 3')).toBeInTheDocument()

    await openCharge(user, 'Update 3', 'order-ready-1')
    expect(await screen.findByText(/lista de hoy/i)).toBeInTheDocument()
    expect(screen.queryByText(/Pedido:/)).not.toBeInTheDocument()

    scanBarcode(kretzBarcode(1, 10000))

    expect(await screen.findByText('Pedido: Asado x2kg')).toBeInTheDocument()
    expect(screen.getByText('Asado')).toBeInTheDocument()
    expect(screen.queryByText('Extra')).not.toBeInTheDocument()
    expect(screen.queryByText(/lista de hoy/i)).not.toBeInTheDocument()
  })

  it('cambia el precio al salir del campo o con Enter, sin botón Listo', async () => {
    const user = userEvent.setup()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    expect(await screen.findByText('Update 3')).toBeInTheDocument()
    await openCharge(user, 'Update 3', 'order-ready-1')

    await user.click(screen.getByRole('button', { name: 'Cambiar precio' }))
    expect(screen.queryByRole('button', { name: /^Listo$/ })).not.toBeInTheDocument()
    const price = screen.getByLabelText('Precio de Asado')
    fireEvent.change(price, { target: { value: '18000', selectionStart: 5 } })
    expect(price).toHaveValue('18.000')
    fireEvent.blur(price)
    expect(screen.getByRole('heading', { name: 'Cobrar pedido' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Precio de Asado')).not.toBeInTheDocument()
    expect(screen.getByTitle(/18\.000/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Cambiar precio' }))
    await user.clear(screen.getByLabelText('Precio de Asado'))
    await user.keyboard('{Enter}')
    expect(screen.queryByLabelText('Precio de Asado')).not.toBeInTheDocument()
    expect(screen.getByTitle(/18\.000/)).toBeInTheDocument()
    expect(screen.queryByText('Ingresá un precio.')).not.toBeInTheDocument()
  })
})

async function openCharge(
  user: ReturnType<typeof userEvent.setup>,
  customerName: string,
  orderDomId: string,
) {
  await user.click(rowText(customerName))
  const card = document.getElementById(orderDomId)
  if (!card) throw new Error(`No está el panel ${orderDomId}`)
  await user.click(within(card).getByRole('button', { name: 'Cobrar' }))
  expect(await screen.findByRole('heading', { name: 'Cobrar pedido' })).toBeInTheDocument()
}

/** El nombre del cliente dentro de la lista (el panel de detalle lo repite). */
function rowText(name: string): HTMLElement {
  return within(screen.getByRole('listbox')).getByText(name)
}

function kretzBarcode(plu: number, pesos: number): string {
  const body = `20${String(plu).padStart(3, '0')}${String(pesos).padStart(7, '0')}`
  let sum = 0
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[i])
    sum += i % 2 === 0 ? digit : digit * 3
  }
  return `${body}${(10 - (sum % 10)) % 10}`
}

/** Etiqueta Systel: prefijo, PLU de 4 y pesos de 6. */
function systelBarcode(prefix: '21' | '22' | '23', plu: number, pesos: number): string {
  const body = `${prefix}${String(plu).padStart(4, '0')}${String(pesos).padStart(6, '0')}`
  let sum = 0
  for (let i = 0; i < body.length; i++) {
    const digit = Number(body[i])
    sum += i % 2 === 0 ? digit : digit * 3
  }
  return `${body}${(10 - (sum % 10)) % 10}`
}

function scanBarcode(digits: string) {
  act(() => {
    for (const key of digits) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    }
  })
}

function menuButton(card: HTMLElement): HTMLElement {
  const button = card.querySelector('button[aria-label="Más acciones"]')
  if (!(button instanceof HTMLElement)) throw new Error('No está el menú del pedido')
  return button
}

const DEPOSIT_CUSTOMER = 'Restaurante La Esquina del Barrio Norte'

function depositOrder(overrides: Partial<OrderRow> = {}): OrderRow {
  return order({
    id: 'dep-1',
    pickupDate: '2026-09-04',
    status: 'pending',
    customerName: DEPOSIT_CUSTOMER,
    depositAmount: 18500,
    depositPayments: [
      { method: 'debit', amount: 5000 },
      { method: 'credit', amount: 13500 },
    ],
    ...overrides,
  })
}

describe('OrdersScreen — cancelar pedido con seña', () => {
  beforeEach(() => {
    resetOrderCreateDraft()
    resetOrderChargeDrafts()
    window.hw = {
      listOrders: vi.fn().mockResolvedValue({ ok: true, data: [depositOrder()] }),
      deleteOrder: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
      registerExpense: vi.fn().mockResolvedValue({ ok: true, data: { id: 'exp-1' } }),
      getProducts: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getPieceWeights: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      onOrderSyncUpdated: vi.fn(() => () => {}),
    } as unknown as typeof window.hw
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function openCancel(user: ReturnType<typeof userEvent.setup>, shiftId: string | null) {
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId={shiftId} />)
    expect(await screen.findByText(DEPOSIT_CUSTOMER)).toBeInTheDocument()
    await user.click(rowText(DEPOSIT_CUSTOMER))
    const card = document.getElementById('order-dep-1')
    if (!card) throw new Error('No está la tarjeta del pedido')
    await user.click(menuButton(card))
    await user.click(await screen.findByRole('menuitem', { name: 'Cancelar pedido' }))
    return screen.findByRole('dialog', { name: '¿Cancelar pedido?' })
  }

  async function cancelAndOpenRefund(user: ReturnType<typeof userEvent.setup>) {
    const dialog = await openCancel(user, 'shift-1')
    await user.click(within(dialog).getByRole('button', { name: 'Sí, cancelar pedido' }))
    return screen.findByRole('dialog', { name: '¿Devolver la seña?' })
  }

  it('el primer modal solo cancela y después pregunta si devolver el total de la seña', async () => {
    const user = userEvent.setup()
    const dialog = await openCancel(user, 'shift-1')

    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument()
    expect(within(dialog).queryByText(/Registrar devolución/)).not.toBeInTheDocument()
    expect(within(dialog).getByTitle(DEPOSIT_CUSTOMER)).toHaveClass('truncate')
    expect(within(dialog).getByText(/18\.500/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Sí, cancelar pedido' }).className).toMatch(/bg-danger/)

    await user.click(within(dialog).getByRole('button', { name: 'Sí, cancelar pedido' }))

    const refund = await screen.findByRole('dialog', { name: '¿Devolver la seña?' })
    expect(screen.queryByRole('dialog', { name: '¿Cancelar pedido?' })).not.toBeInTheDocument()
    expect(window.hw.registerExpense).not.toHaveBeenCalled()
    expect(within(refund).getByTitle(DEPOSIT_CUSTOMER)).toHaveClass('truncate')

    const refundButton = within(refund).getByRole('button', { name: 'Devolver la seña' })
    expect(refundButton).toHaveAttribute('type', 'button')
    expect(refundButton.className).not.toMatch(/bg-accent|bg-danger/)
    expect(refundButton).not.toHaveFocus()

    await user.click(refundButton)

    await waitFor(() => {
      expect(window.hw.registerExpense).toHaveBeenCalledWith({
        concept: 'Devolución de seña',
        amount: 18500,
        notes: `Seña devuelta al cliente: ${DEPOSIT_CUSTOMER}`,
      })
    })
    expect(window.hw.deleteOrder).toHaveBeenCalledWith({ id: 'dep-1' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '¿Devolver la seña?' })).not.toBeInTheDocument()
    })
    await user.click(screen.getByRole('tab', { name: 'Entregados y cancelados' }))
    expect(await within(screen.getByRole('listbox')).findByText(DEPOSIT_CUSTOMER)).toBeInTheDocument()
  })

  it('la seña en efectivo de este mismo turno se anula, sin anotar un gasto', async () => {
    vi.mocked(window.hw.listOrders).mockResolvedValue({
      ok: true,
      data: [depositOrder({ depositShiftId: 'shift-1', depositPayments: [{ method: 'cash', amount: 18500 }] })],
    })
    window.hw.refundOrderDeposit = vi.fn().mockResolvedValue({ ok: true, data: undefined })
    const user = userEvent.setup()
    const refund = await cancelAndOpenRefund(user)
    expect(within(refund).getByText(/queda anulada/)).toBeInTheDocument()
    await user.click(within(refund).getByRole('button', { name: 'Devolver la seña' }))
    expect(window.hw.refundOrderDeposit).toHaveBeenCalledWith({ id: 'dep-1' })
    expect(window.hw.registerExpense).not.toHaveBeenCalled()
  })

  it('Enter no devuelve la seña si el botón no está enfocado', async () => {
    const user = userEvent.setup()
    const refund = await cancelAndOpenRefund(user)
    const refundButton = within(refund).getByRole('button', { name: 'Devolver la seña' })
    expect(refundButton).not.toHaveFocus()

    await user.keyboard('{Enter}')

    expect(window.hw.registerExpense).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '¿Devolver la seña?' })).toBeInTheDocument()
  })

  it.each(['Escape', 'Cerrar', 'No devolver'] as const)('%s cierra sin registrar el gasto', async (action) => {
    const user = userEvent.setup()
    const refund = await cancelAndOpenRefund(user)

    if (action === 'Escape') await user.keyboard('{Escape}')
    else await user.click(within(refund).getByRole('button', { name: action }))

    expect(window.hw.registerExpense).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: '¿Devolver la seña?' })).not.toBeInTheDocument()
    expect(window.hw.deleteOrder).toHaveBeenCalledWith({ id: 'dep-1' })
  })

  it('sin seña no abre el segundo modal', async () => {
    vi.mocked(window.hw.listOrders).mockResolvedValue({
      ok: true,
      data: [depositOrder({ depositAmount: 0, depositPayments: null })],
    })
    const user = userEvent.setup()
    const dialog = await openCancel(user, 'shift-1')
    expect(within(dialog).queryByText(/seña/i)).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Sí, cancelar pedido' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(window.hw.deleteOrder).toHaveBeenCalledWith({ id: 'dep-1' })
    expect(window.hw.registerExpense).not.toHaveBeenCalled()
  })

  it('sin turno avisa que hay que anotar la seña a mano y no abre el segundo modal', async () => {
    const user = userEvent.setup()
    const dialog = await openCancel(user, null)
    expect(within(dialog).getByText(/No hay turno activo/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Devolución de seña/)).toBeInTheDocument()
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Sí, cancelar pedido' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '¿Cancelar pedido?' })).not.toBeInTheDocument()
    })
    expect(window.hw.registerExpense).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog', { name: '¿Devolver la seña?' })).not.toBeInTheDocument()
  })

  it('si cancelar falla no pregunta por la seña', async () => {
    vi.mocked(window.hw.deleteOrder).mockResolvedValue({ ok: false, error: 'No se pudo cancelar' })
    const user = userEvent.setup()
    const dialog = await openCancel(user, 'shift-1')
    await user.click(within(dialog).getByRole('button', { name: 'Sí, cancelar pedido' }))

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    expect(window.hw.registerExpense).not.toHaveBeenCalled()
    expect(rowText(DEPOSIT_CUSTOMER)).toBeInTheDocument()
  })

  it('si el gasto falla muestra el error y el pedido queda cancelado', async () => {
    vi.mocked(window.hw.registerExpense).mockResolvedValue({ ok: false, error: 'La caja no tiene ese efectivo.' })
    const user = userEvent.setup()
    const refund = await cancelAndOpenRefund(user)
    await user.click(within(refund).getByRole('button', { name: 'Devolver la seña' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('La caja no tiene ese efectivo.')
    expect(alert).toHaveTextContent('El pedido quedó cancelado.')
    expect(screen.getByRole('dialog', { name: '¿Devolver la seña?' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'No devolver' }))
    await user.click(screen.getByRole('tab', { name: 'Entregados y cancelados' }))
    expect(await within(screen.getByRole('listbox')).findByText(DEPOSIT_CUSTOMER)).toBeInTheDocument()
  })

  it('si el gasto lanza una excepción muestra el mensaje y el pedido sigue cancelado', async () => {
    vi.mocked(window.hw.registerExpense).mockRejectedValue(new Error('Sin conexión con la caja'))
    const user = userEvent.setup()
    const refund = await cancelAndOpenRefund(user)
    await user.click(within(refund).getByRole('button', { name: 'Devolver la seña' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Sin conexión con la caja')
    expect(alert).toHaveTextContent('El pedido quedó cancelado.')
    expect(window.hw.deleteOrder).toHaveBeenCalledWith({ id: 'dep-1' })
  })
})

describe('OrdersScreen — por día, panel y teclado', () => {
  const line = (name: string, qty: number) => ({
    productId: name, name, unit: 'kg' as const, pluNumber: 1, estimatedQty: qty, unitPrice: 10000,
  })

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 11, 15, 0, 0))
    resetOrderCreateDraft()
    resetOrderChargeDrafts()
    window.hw = {
      listOrders: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          order({ id: 'late', pickupDate: '2026-12-09', status: 'pending', customerName: 'Vencida Vera', timeSlot: 'afternoon' }),
          order({
            id: 'today', pickupDate: '2026-12-11', status: 'pending', customerName: 'Hoy Hugo',
            timeSlot: 'specific', pickupTime: '10:30',
            budgetItems: [line('Asado de tira especial', 2), line('Chorizo', 1), line('Vacío', 3)],
          }),
          order({ id: 'tom', pickupDate: '2026-12-12', status: 'pending', customerName: 'Mañana Marta', timeSlot: 'morning' }),
          order({ id: 'later', pickupDate: '2026-12-14', status: 'ready', customerName: 'Lunes Lalo', timeSlot: 'afternoon' }),
        ],
      }),
      getProducts: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getPieceWeights: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      onOrderSyncUpdated: vi.fn(() => () => {}),
    } as unknown as typeof window.hw
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('agrupa por día y arma los botones para saltar', async () => {
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    expect(await screen.findByText('Hoy Hugo')).toBeInTheDocument()

    const chips = [...document.querySelectorAll('[data-day-chip]')].map(c => c.textContent)
    expect(chips).toEqual(['Vencidos1 pedido', 'Hoy1 pedido', 'Mañana1 pedido', 'Lun 14 dic1 pedido'])
    const late = document.querySelector('[data-day-rows="late"]')
    expect(late).toHaveTextContent('Vencida Vera')
    expect(document.querySelector('[data-day-rows="2026-12-14"]')).toHaveTextContent('Lunes Lalo')
    expect(screen.queryByRole('button', { name: /Más adelante/ })).not.toBeInTheDocument()
  })

  it('lo que pasa de 7 días va a «Más adelante», y el día elegido se muestra en ese mismo botón', async () => {
    const list = vi.mocked(window.hw.listOrders)
    const base = ((await list()) as { data: OrderRow[] }).data
    list.mockResolvedValue({
      ok: true,
      data: [
        ...base,
        order({ id: 'xmas', pickupDate: '2026-12-24', status: 'pending', customerName: 'Noche Buena', timeSlot: 'morning' }),
        order({ id: 'xmas2', pickupDate: '2026-12-24', status: 'pending', customerName: 'Otra Buena', timeSlot: 'afternoon' }),
        order({ id: 'jan', pickupDate: '2027-01-09', status: 'pending', customerName: 'Enero Ema', timeSlot: 'morning' }),
      ],
    })
    const user = userEvent.setup()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    await screen.findByText('Hoy Hugo')

    const chipKeys = () => [...document.querySelectorAll('[data-day-chip]')].map(c => c.getAttribute('data-day-chip'))
    expect(chipKeys()).toEqual(['late', '2026-12-11', '2026-12-12', '2026-12-14'])
    const later = screen.getByRole('button', { name: /Más adelante/ })
    expect(later).toHaveTextContent('3 pedidos')

    await user.click(later)
    const calendar = screen.getByRole('dialog', { name: 'Días con pedidos más adelante' })
    expect(within(calendar).getByText('Diciembre 2026')).toBeInTheDocument()
    await user.click(within(calendar).getByRole('button', { name: 'Mes siguiente' }))
    expect(within(calendar).getByRole('button', { name: /9 de enero, 1 pedido/ })).toBeInTheDocument()
    await user.click(within(calendar).getByRole('button', { name: 'Mes anterior' }))
    await user.click(within(calendar).getByRole('button', { name: /24 de diciembre, 2 pedidos/ }))

    expect(screen.queryByRole('dialog', { name: 'Días con pedidos más adelante' })).not.toBeInTheDocument()
    expect(chipKeys()).toEqual(['late', '2026-12-11', '2026-12-12', '2026-12-14'])
    const laterNow = screen.getByRole('button', { name: /Más adelante/ })
    expect(laterNow).toHaveAttribute('aria-pressed', 'true')
    expect(laterNow).toHaveTextContent('Jue 24 · 2 pedidos')
    expect(document.querySelector('[data-day-chip][aria-pressed="true"]')).toBeNull()

    // Tocar un pedido no cambia el día resaltado.
    await user.click(screen.getByRole('button', { name: /^Hoy/ }))
    expect(document.querySelector('[data-day-chip="2026-12-11"]')).toHaveAttribute('aria-pressed', 'true')
    await user.click(rowText('Mañana Marta'))
    expect(document.querySelector('[data-day-chip="2026-12-11"]')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /Más adelante/ })).toHaveTextContent('3 pedidos')
  })

  it('el renglón muestra el primer producto completo y «+N más», y el turno si no hay hora', async () => {
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    const row = (await screen.findByText('Hoy Hugo')).closest('[data-order-row]') as HTMLElement
    expect(within(row).getByText(/Asado de tira especial 2 kg/)).toBeInTheDocument()
    expect(within(row).getByText('+2 más')).toBeInTheDocument()
    expect(within(row).getByText('10:30')).toBeInTheDocument()

    const tomorrow = screen.getByText('Mañana Marta').closest('[data-order-row]') as HTMLElement
    expect(within(tomorrow).getByText('Turno mañana')).toBeInTheDocument()
    expect(within(tomorrow).queryByText('+1 más')).not.toBeInTheDocument()
    expect(within(tomorrow).queryByText(/más/)).not.toBeInTheDocument()
  })

  it('el panel arranca vacío, y al tocar un vencido dice Vencido con la fecha', async () => {
    const user = userEvent.setup()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    await screen.findByText('Hoy Hugo')
    expect(screen.getByText('Elegí un pedido')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cobrar' })).not.toBeInTheDocument()

    await user.click(rowText('Vencida Vera'))
    expect(screen.queryByText('Elegí un pedido')).not.toBeInTheDocument()
    const panel = document.getElementById('order-late')!
    expect(within(panel).getByText(/^Vencido · mié 9 dic/)).toHaveClass('text-danger-ink')
    expect(within(panel).getByText(/turno tarde/)).toBeInTheDocument()
    expect(within(panel).getByRole('button', { name: 'Cobrar' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Listo' })).not.toBeInTheDocument()
  })

  it('las flechas cambian de pedido y Enter abre el cobro del elegido', async () => {
    const user = userEvent.setup()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    await screen.findByText('Hoy Hugo')

    await user.keyboard('{ArrowDown}')
    expect(document.getElementById('order-late')).toBeInTheDocument()
    await user.keyboard('{ArrowDown}')
    expect(document.getElementById('order-today')).toBeInTheDocument()
    await user.keyboard('{ArrowUp}')
    expect(document.getElementById('order-late')).toBeInTheDocument()

    await user.keyboard('{Enter}')
    expect(await screen.findByRole('heading', { name: 'Cobrar pedido' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Cobrar pedido' }).parentElement).toHaveTextContent('Vencida Vera')
  })

  it('Enter no hace nada con el foco en el buscador, ni con una ventana abierta', async () => {
    const user = userEvent.setup()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" />)
    await screen.findByText('Hoy Hugo')
    await user.click(rowText('Hoy Hugo'))

    await user.click(screen.getByPlaceholderText('Buscar cliente, teléfono o producto'))
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('heading', { name: 'Cobrar pedido' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '+ Nuevo pedido' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    ;(document.activeElement as HTMLElement | null)?.blur()
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('heading', { name: 'Cobrar pedido' })).not.toBeInTheDocument()
  })

  it('con el interruptor de Listo prendido vuelve a agrupar por estado y mostrar el botón', async () => {
    const user = userEvent.setup()
    render(<OrdersScreen isAdmin={false} onBack={() => {}} currentShiftId="shift-1" showReadyState />)
    await screen.findByText('Hoy Hugo')
    expect(screen.getByText('Listos')).toBeInTheDocument()
    expect(screen.getByText('Pendientes')).toBeInTheDocument()
    expect(document.querySelector('[data-day-chip]')).toBeNull()

    await user.click(rowText('Hoy Hugo'))
    const panel = document.getElementById('order-today')!
    expect(within(panel).getByRole('button', { name: 'Listo' })).toBeInTheDocument()
  })
})
