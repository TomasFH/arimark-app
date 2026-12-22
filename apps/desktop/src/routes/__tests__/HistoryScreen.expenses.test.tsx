import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { clearHistoryDetailCache } from '../../lib/historyDetailCache'
import { clearHistoryVisitReturn } from '../../lib/historyVisitReturn'
import HistoryScreen from '../HistoryScreen'
import { todayLocalYmd } from '../../lib/datetime'
import type { HistoryShiftDetail, HistoryShiftRow } from '../../types/hw-api'

const day = todayLocalYmd()

const ROW: HistoryShiftRow = {
  id: 'shift-1',
  shiftType: 'morning',
  startedAt: `${day}T12:00:00.000Z`,
  closedAt: null,
  cashierName: 'Ana',
  salesCount: null,
  totalRevenue: null,
  totalCashSales: null,
  totalExpenses: null,
  cashInHand: null,
  totalDeposits: null,
  totalsSealed: false,
}

const DETAIL: HistoryShiftDetail = {
  shift: {
    id: 'shift-1',
    shiftType: 'morning',
    startedAt: ROW.startedAt,
    closedAt: null,
    cashierName: 'Ana',
    openingCash: 0,
    closingCash: null,
    deliveredAmount: null,
    deliveredTo: null,
    notes: null,
  },
  sales: [],
  debts: [],
  deposits: [],
  vales: [],
  expenses: [{
    id: 'exp-1',
    createdAt: ROW.startedAt,
    provider: 'Guido',
    concept: 'Mercadería: Asado, Vacío, Matambre…',
    amount: 1000,
    notes: 'Dejó el cuarto corte en el renglón',
    createdBy: 'Ana',
    lineNames: ['Asado', 'Vacío', 'Matambre', 'Falda'],
    visitLines: [
      { name: 'Asado', quantityLabel: '2,500 kg', unitPrice: 4000, subtotal: 10000 },
      { name: 'Vacío', quantityLabel: '1 kg', unitPrice: 0, subtotal: 0 },
      { name: 'Matambre', quantityLabel: '1 kg', unitPrice: 0, subtotal: 0 },
      { name: 'Falda', quantityLabel: '1 kg', unitPrice: 0, subtotal: 0 },
    ],
    intakeId: 'visita-1',
    intakeCreatedAt: ROW.startedAt,
  }, {
    id: 'inj-1',
    createdAt: ROW.startedAt,
    concept: 'Aporte',
    amount: 500,
    notes: 'De la dueña',
    createdBy: 'Ana',
    kind: 'inject',
    injectReason: 'aporte',
  }],
  summary: {
    salesCount: 0,
    totalRevenue: 0,
    totalCashSales: 0,
    totalDebitSales: 0,
    totalWalletSales: 0,
    totalCreditSales: 0,
    totalExpenses: 1000,
    totalCashInjects: 0,
    cashDeposits: 0,
    digitalDeposits: 0,
    cashInHand: 0,
    debtsCount: 0,
    totalDebts: 0,
  },
}

describe('HistoryScreen — gastos del turno', () => {
  beforeEach(() => {
    clearHistoryVisitReturn()
    clearHistoryDetailCache()
    window.hw = {
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getHistoryShifts: vi.fn().mockResolvedValue({ ok: true, data: [ROW] }),
      getHistoryShiftDetail: vi.fn().mockResolvedValue({ ok: true, data: DETAIL }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { zoomFactor: 1, colorScheme: 'light' } }),
      setUiSettings: vi.fn().mockResolvedValue({ ok: true }),
      onUiSettingsChanged: vi.fn(() => () => undefined),
      listShiftRevisions: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    } as unknown as typeof window.hw
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('abre el gasto y muestra el renglón que el concepto no guardó', async () => {
    const user = userEvent.setup()
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} onOpenVisit={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /Ana/ }))
    await user.click(await screen.findByRole('button', { name: /Gastos \(1\)/ }))

    expect(screen.queryByText('Falda')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Guido/ }))
    expect(screen.getByText('Falda')).toBeInTheDocument()
    expect(screen.getAllByText('sin precio').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Ver visita' })).toBeInTheDocument()
    const notes = screen.getAllByText('Dejó el cuarto corte en el renglón')
    expect(notes.some(node => node.classList.contains('break-words'))).toBe(true)
    expect(screen.queryByText('De la dueña')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Ingresos \(1\)/ }))
    expect(screen.getByText('De la dueña')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Gastos \(1\)/ }))
    await user.click(screen.getByRole('button', { name: /Guido/ }))
    expect(screen.queryByText('Falda')).not.toBeInTheDocument()
  })

  it('desde el POS abre en el local del turno y se puede pasar a Todos', async () => {
    const user = userEvent.setup()
    window.hw.getStores = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        { id: 'store-sm', name: 'San Martín' },
        { id: 'store-cam', name: 'Camarones' },
      ],
    })
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} initialStoreId="store-sm" />)

    const storeButton = await screen.findByRole('button', { name: 'Local' })
    expect(storeButton).toHaveTextContent('San Martín')
    expect(window.hw.getHistoryShifts).toHaveBeenCalledWith(expect.objectContaining({ storeIdFilter: 'store-sm' }))

    await user.click(storeButton)
    await user.click(screen.getByRole('option', { name: 'Todos los locales' }))
    expect(window.hw.getHistoryShifts).toHaveBeenCalledWith(expect.objectContaining({ storeIdFilter: 'all' }))
  })

  it('desde el hub abre en Todos los locales', async () => {
    window.hw.getStores = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        { id: 'store-sm', name: 'San Martín' },
        { id: 'store-cam', name: 'Camarones' },
      ],
    })
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    expect(await screen.findByRole('button', { name: 'Local' })).toHaveTextContent('Todos los locales')
    expect(window.hw.getHistoryShifts).toHaveBeenCalledWith(expect.objectContaining({ storeIdFilter: 'all' }))
  })

  it('la cajera corrige un turno cerrado de esta semana desde cada pestaña', async () => {
    window.hw.listShiftRevisions = vi.fn().mockResolvedValue({ ok: true, data: [] })
    window.hw.getHistoryShiftDetail = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        ...DETAIL,
        shift: { ...DETAIL.shift, closedAt: `${day}T23:59:00.000Z` },
        sales: [{
          id: 'venta-1', createdAt: ROW.startedAt, total: 5000, status: 'confirmed', cashAmount: 5000, digitalAmount: 0,
          paymentMethods: ['cash'], payments: [{ method: 'cash', amount: 5000 }], isDebt: false, manualEntry: false, items: [],
        }],
      },
    })
    const user = userEvent.setup()
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} limitedToRecentWeeks />)
    await user.click(await screen.findByRole('button', { name: /Ana/ }))
    await user.click(await screen.findByRole('button', { name: 'Ver detalle' }))
    expect(await screen.findByRole('button', { name: 'Corregir cierre' })).toBeInTheDocument()
    // Sin correcciones no hay bloque aparte.
    expect(screen.queryByText(/Correcciones/)).not.toBeInTheDocument()

    // Ventas: agregar arriba; «Anular venta» aparece una sola vez, al tocar la venta.
    expect(screen.getByRole('button', { name: 'Agregar venta olvidada' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Anular venta' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Venta de las .* por/ }))
    expect(screen.getAllByRole('button', { name: 'Anular venta' })).toHaveLength(1)

    // Gastos: agregar arriba; corregir o anular la visita al abrir la fila.
    await user.click(screen.getByRole('button', { name: /Gastos \(1\)/ }))
    expect(screen.getByRole('button', { name: 'Agregar gasto olvidado' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Corregir visita' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Guido/ }))
    expect(screen.getByRole('button', { name: 'Corregir visita' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Anular visita' })).toBeInTheDocument()
  })

  it('un turno abierto en otra PC no se corrige acá', async () => {
    window.hw.listShiftRevisions = vi.fn().mockResolvedValue({ ok: true, data: [] })
    window.hw.getHistoryShiftDetail = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        ...DETAIL,
        shift: { ...DETAIL.shift, closedAt: `${day}T23:59:00.000Z`, openedHere: false },
      },
    })
    const user = userEvent.setup()
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} limitedToRecentWeeks />)
    await user.click(await screen.findByRole('button', { name: /Ana/ }))
    await user.click(await screen.findByRole('button', { name: 'Ver detalle' }))
    expect(await screen.findByTestId('correct-elsewhere-note')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Corregir cierre' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Agregar venta olvidada' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Gastos \(1\)/ }))
    expect(screen.queryByRole('button', { name: 'Agregar gasto olvidado' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Guido/ }))
    expect(screen.queryByRole('button', { name: 'Corregir visita' })).not.toBeInTheDocument()
  })

  it('la cajera no ve el formulario de corrección de un turno cerrado', async () => {
    window.hw.getHistoryShiftDetail = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        ...DETAIL,
        shift: { ...DETAIL.shift, closedAt: `${day}T20:00:00.000Z` },
      },
    })
    const user = userEvent.setup()
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} limitedToRecentWeeks />)
    await user.click(await screen.findByRole('button', { name: /Ana/ }))
    expect(screen.queryByRole('button', { name: 'Acciones del cierre' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Corregir cierre' })).not.toBeInTheDocument()
  })

  it('el admin ve la acción de corregir el cierre', async () => {
    window.hw.getHistoryShiftDetail = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        ...DETAIL,
        shift: { ...DETAIL.shift, closedAt: `${day}T20:00:00.000Z` },
      },
    })
    const user = userEvent.setup()
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /Ana/ }))
    await user.click(await screen.findByRole('button', { name: 'Ver detalle' }))
    expect(screen.getByRole('button', { name: 'Corregir cierre' })).toBeInTheDocument()
  })

  it('volver de ver visita deja abierto el mismo gasto', async () => {
    const user = userEvent.setup()
    const onOpenVisit = vi.fn()
    const view = render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} onOpenVisit={onOpenVisit} />)
    await user.click(await screen.findByRole('button', { name: /Ana/ }))
    await user.click(await screen.findByRole('button', { name: /Gastos \(1\)/ }))
    await user.click(screen.getByRole('button', { name: /Guido/ }))
    await user.click(screen.getByRole('button', { name: 'Ver visita' }))
    view.unmount()

    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} onOpenVisit={onOpenVisit} resumeAfterVisit />)
    expect(await screen.findByText('Falda')).toBeInTheDocument()
    expect(screen.getByText('Producto').closest('div')).toHaveClass('w-full')
  })

  it('muestra la media res y el delantero que no se pagaron acá', async () => {
    window.hw.getHistoryShiftDetail = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        ...DETAIL,
        unpaidArrivals: [{
          intakeId: 'visita-media',
          createdAt: ROW.startedAt,
          providerName: 'Frigorífico',
          lines: [
            { name: 'Media res', quantityLabel: '2 u · 130 kg' },
            { name: 'Delantero', quantityLabel: '1 u · 65 kg' },
          ],
        }],
      },
    })
    const user = userEvent.setup()
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /Ana/ }))
    expect(await screen.findByText('Entró y no se pagó acá')).toBeInTheDocument()
    expect(screen.getByText('Media res')).toBeInTheDocument()
    expect(screen.getByText('Delantero')).toBeInTheDocument()
    expect(screen.getByText(/No entra en la caja/)).toBeInTheDocument()
  })

  it('muestra hoy un turno que empezó después de las 21', async () => {
    // 22:05 en Argentina del 12/12 es 01:05 del 13/12 en la hora de la nube.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-13T01:30:00.000Z') })
    window.hw.getHistoryShifts = vi.fn().mockResolvedValue({
      ok: true,
      data: [{ ...ROW, id: 's-noche', cashierName: 'Turno de la noche', startedAt: '2026-12-13T01:05:36.088Z' }],
    })
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} onOpenVisit={vi.fn()} />)
    expect(await screen.findByRole('button', { name: /Turno de la noche/ })).toBeInTheDocument()
  })

  it('agrupa por día y muestra el local sin cortar el texto', async () => {
    // Los títulos de día dependen de hoy: se fija la fecha para que no venza.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-27T15:00:00.000Z') })
    window.hw.getStores = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        { id: 'store-a', name: 'Camarones' },
        { id: 'store-b', name: 'San Martín' },
      ],
    })
    window.hw.getHistoryShifts = vi.fn().mockResolvedValue({
      ok: true,
      data: [
        {
          ...ROW,
          id: 's1',
          storeId: 'store-a',
          startedAt: '2026-11-25T12:00:00.000Z',
          closedAt: '2026-11-25T16:00:00.000Z',
          cashierName: 'Ana María del turno largo',
          totalsSealed: true,
          totalRevenue: 1_250_000,
        },
        {
          ...ROW,
          id: 's2',
          storeId: 'store-b',
          shiftType: 'evening',
          startedAt: '2026-11-24T21:00:00.000Z',
          closedAt: '2026-11-24T23:00:00.000Z',
          cashierName: 'Luis',
        },
      ],
    })
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: 'Miércoles 25/11' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Martes 24/11' })).toBeInTheDocument()
    const row = await screen.findByRole('button', { name: /Ana María del turno largo/ })
    expect(row).toHaveTextContent('Mañana')
    expect(row).toHaveTextContent('Camarones')
    expect(row).not.toHaveTextContent('25/11')
    expect(row.querySelector('.truncate')).toBeNull()
    expect(screen.getByRole('button', { name: /Luis/ })).toHaveTextContent('San Martín')
  })

  it('un turno abierto dice En curso', async () => {
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    expect(await screen.findByText('En curso')).toBeInTheDocument()
    expect(screen.queryByText('Sin dato')).not.toBeInTheDocument()
  })

  it('un turno cerrado sin ficha dice Sin dato', async () => {
    window.hw.getHistoryShifts = vi.fn().mockResolvedValue({
      ok: true,
      data: [{ ...ROW, closedAt: `${day}T20:00:00.000Z` }],
    })
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    expect(await screen.findByText('Sin dato')).toBeInTheDocument()
    expect(screen.queryByText('En curso')).not.toBeInTheDocument()
  })

  it('arriba muestra lo vendido, la caja y los talones; las correcciones se abren ahí mismo', async () => {
    window.hw.listShiftRevisions = vi.fn().mockResolvedValue({
      ok: true,
      data: [{
        id: 'rev-1', shiftId: 'shift-1', kind: 'close', reason: 'Se contó mal un billete',
        before: 'Quedó $ 1.000', after: 'Quedó $ 900', createdByName: 'Beto', createdAt: `${day}T21:00:00.000Z`,
      }],
    })
    window.hw.getHistoryShiftDetail = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        ...DETAIL,
        shift: { ...DETAIL.shift, closedAt: `${day}T20:00:00.000Z`, openingCash: 10000, cashLeft: 5000, deliveredAmount: 20000, closingCash: 25000 },
        summary: { ...DETAIL.summary, salesCount: 1, totalRevenue: 28000, totalCashSales: 28000, totalExpenses: 1000, cashInHand: 40000 },
      },
    })
    const user = userEvent.setup()
    render(<HistoryScreen onBack={vi.fn()} onLogout={vi.fn()} />)
    await user.click(await screen.findByRole('button', { name: /Ana/ }))
    const card = within(await screen.findByRole('region', { name: 'Resumen del turno' }))
    expect(card.getByText(/Faltó \$\s15\.000/)).toBeInTheDocument()
    expect(card.getByText('Sin controlar')).toBeInTheDocument()
    expect(card.getByRole('button', { name: 'Controlar talones' })).toBeInTheDocument()
    // El detalle está plegado: existe para la animación, pero no se ve ni se alcanza.
    expect(card.getByText('Efectivo esperado').closest('[aria-hidden="true"]')).not.toBeNull()

    await user.click(await card.findByRole('button', { name: 'Correcciones (1)' }))
    expect(card.getByText('Motivo: Se contó mal un billete')).toBeInTheDocument()

    await user.click(card.getByRole('button', { name: 'Ver detalle' }))
    expect(card.getByText('Efectivo esperado').closest('[aria-hidden="true"]')).toBeNull()
    expect(card.getByText('Cobros de fiado en efectivo').nextSibling).toHaveTextContent('+ $ 3.000')
    expect(card.getByText('Efectivo esperado').nextSibling).toHaveTextContent('$ 40.000')
    expect(card.getByText('Faltaron').nextSibling).toHaveTextContent('$ 15.000')
  })
})
