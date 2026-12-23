import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ShiftConsultModal from '../ShiftConsultModal'
import { clearShiftConsultCache, refreshShiftConsult } from '../../lib/shiftConsultCache'
import type { HistoryDebtRow } from '../../types/hw-api'

function debt(overrides: Partial<HistoryDebtRow> & Pick<HistoryDebtRow, 'id' | 'eventType' | 'amount'>): HistoryDebtRow {
  return {
    createdAt: '2026-12-05T14:00:00.000Z',
    customerName: 'María López',
    notes: null,
    ...overrides,
  }
}

function installHw(debts: HistoryDebtRow[] = [], sales: unknown[] = []) {
  window.hw = {
    getShiftSales: vi.fn().mockResolvedValue({ ok: true, data: sales }),
    voidDebtPayment: vi.fn().mockResolvedValue({ ok: true, data: { voidedIds: ['d2'] } }),
    cancelSale: vi.fn().mockResolvedValue({ ok: true }),
    listShiftInjects: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getShiftExpenses: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getHistoryShiftDetail: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        shift: { id: 'turno-1', partialDeliveries: [] },
        sales: [],
        expenses: [],
        debts,
        deposits: [],
        vales: [],
        summary: {},
      },
    }),
  } as unknown as typeof window.hw
}

function renderConsult() {
  return render(<ShiftConsultModal shiftId="turno-1" onClose={() => {}} onChanged={() => {}} />)
}

describe('Consultar turno', () => {
  beforeEach(() => { clearShiftConsultCache() })

  it('si la caja ya guardó el turno, abre con los números listos, sin «…»', async () => {
    installHw([debt({ id: 'd1', eventType: 'created', amount: 30000 })])
    await refreshShiftConsult('turno-1')

    renderConsult()

    // Sin esperar: ya está.
    expect(screen.getByRole('tab', { name: 'Fiados (1)' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Gastos (0)' })).toBeInTheDocument()
    expect(screen.queryByText(/…/)).toBeNull()
  })

  it('el número de cada pestaña no cuenta lo anulado', async () => {
    installHw()
    const at = '2026-12-05T14:00:00.000Z'
    const inject = { concept: 'Aporte', amount: 100, notes: null, injectReason: 'aporte', createdAt: at, voidedAt: null, voidedByName: null, voidedReason: null }
    window.hw.listShiftInjects = vi.fn().mockResolvedValue({ ok: true, data: [
      { ...inject, id: 'a1' }, { ...inject, id: 'a2', voidedAt: at, voidedReason: 'Repetido' },
    ] })
    window.hw.getShiftExpenses = vi.fn().mockResolvedValue({ ok: true, data: [
      { id: 'g1', concept: 'Hielo', amount: 100, createdAt: at, createdBy: 'Ana' },
      { id: 'g2', concept: 'Hielo', amount: 100, createdAt: at, createdBy: 'Ana', voidedAt: at },
    ] })
    renderConsult()
    expect(await screen.findByRole('tab', { name: 'Aportes (1)' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Gastos (1)' })).toBeInTheDocument()
  })

  it('muestra las 8 pestañas en el orden del historial, vacías incluidas, y arranca en Ventas', async () => {
    installHw()
    renderConsult()

    const tabs = await screen.findAllByRole('tab')
    expect(tabs.map(t => t.textContent?.replace(/\s*\(.*\)$/, ''))).toEqual([
      'Ventas', 'Gastos', 'Aportes', 'Efectivo por digital', 'Fiados', 'Señas', 'Vales', 'Entregas parciales',
    ])
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    expect(await screen.findByRole('tab', { name: 'Fiados (0)' })).toBeInTheDocument()
    expect(screen.getByText('Todavía no hay ventas en este turno.')).toBeInTheDocument()
  })

  it('pide el detalle una sola vez y solo a la base de esta PC, sin Firestore', async () => {
    installHw()
    renderConsult()
    await screen.findByRole('tab', { name: 'Fiados (0)' })
    expect(window.hw.getHistoryShiftDetail).toHaveBeenCalledTimes(1)
    expect(window.hw.getHistoryShiftDetail).toHaveBeenCalledWith({ shiftId: 'turno-1', localOnly: true })
  })

  it('Fiados: separa los creados de los cobros y dice con qué se cobró', async () => {
    installHw([
      debt({ id: 'd1', eventType: 'created', amount: 30000, customerName: 'Ana Pérez' }),
      debt({ id: 'd2', eventType: 'partial_payment', amount: -12000, customerName: 'Tomas Deudor', paymentMethod: 'wallet' }),
      debt({ id: 'd3', eventType: 'paid', amount: -5000, customerName: 'Rosa Díaz', paymentMethod: 'cash' }),
    ])
    const user = userEvent.setup()
    renderConsult()

    await user.click(await screen.findByRole('tab', { name: 'Fiados (3)' }))

    const created = screen.getByRole('region', { name: 'Fiados creados' })
    expect(within(created).getByText('Ana Pérez')).toBeInTheDocument()
    expect(within(created).queryByText('Tomas Deudor')).toBeNull()

    const payments = screen.getByRole('region', { name: 'Cobros de fiado' })
    expect(within(payments).getByText('Tomas Deudor')).toBeInTheDocument()
    expect(within(payments).getByText('Billetera virtual')).toBeInTheDocument()
    expect(within(payments).getByText('Rosa Díaz')).toBeInTheDocument()
    expect(within(payments).getByText('Efectivo')).toBeInTheDocument()
    expect(within(payments).queryByText('Ana Pérez')).toBeNull()
    // Los cobros se muestran en positivo, aunque en la base estén en negativo.
    expect(within(payments).queryByText(/-/)).toBeNull()
  })

  it('Fiados vacío: los dos bloques se ven igual, con su aviso', async () => {
    installHw()
    const user = userEvent.setup()
    renderConsult()

    await user.click(await screen.findByRole('tab', { name: 'Fiados (0)' }))
    expect(screen.getByText('No se fió nada en este turno.')).toBeInTheDocument()
    expect(screen.getByText('No se cobró ningún fiado en este turno.')).toBeInTheDocument()
  })

  it('Gastos se ve dentro de la ventana', async () => {
    installHw()
    const user = userEvent.setup()
    renderConsult()

    await user.click(await screen.findByRole('tab', { name: 'Gastos (0)' }))
    expect(await screen.findByText('No hay gastos registrados en este turno.')).toBeInTheDocument()
  })

  it('Fiados: un cobro se anula con motivo desde su renglón', async () => {
    installHw([
      debt({ id: 'd2', eventType: 'partial_payment', amount: -12000, customerName: 'Tomas Deudor', paymentMethod: 'cash' }),
    ])
    const onChanged = vi.fn()
    const user = userEvent.setup()
    render(<ShiftConsultModal shiftId="turno-1" onClose={() => {}} onChanged={onChanged} />)

    await user.click(await screen.findByRole('tab', { name: 'Fiados (1)' }))
    await user.click(screen.getByRole('button', { name: /Tomas Deudor/ }))
    await user.click(screen.getByRole('button', { name: 'Anular cobro' }))

    const dialog = await screen.findByRole('dialog', { name: 'Anular cobro' })
    expect(within(dialog).getByText(/la caja deja de contarlos/)).toBeInTheDocument()
    // Sin motivo no anula: lleva al campo y explica.
    await user.click(within(dialog).getByRole('button', { name: 'Anular cobro' }))
    expect(window.hw.voidDebtPayment).not.toHaveBeenCalled()
    expect(within(dialog).getByLabelText('Motivo de la anulación')).toHaveAttribute('aria-invalid', 'true')

    await user.type(within(dialog).getByLabelText('Motivo de la anulación'), 'Lo cargué dos veces')
    await user.click(within(dialog).getByRole('button', { name: 'Anular cobro' }))
    expect(window.hw.voidDebtPayment).toHaveBeenCalledWith({ eventId: 'd2', reason: 'Lo cargué dos veces' })
    expect(onChanged).toHaveBeenCalled()
  })

  it('Fiados: un cobro anulado se ve tachado con el motivo y sin botón', async () => {
    installHw([
      debt({ id: 'd2', eventType: 'partial_payment', amount: -12000, customerName: 'Tomas Deudor', paymentMethod: 'cash' }),
      debt({ id: 'r2', eventType: 'reopened', amount: 12000, customerName: 'Tomas Deudor', paymentMethod: 'cash', voidsEventId: 'd2', notes: 'Lo cargué dos veces', createdByName: 'Ana' }),
    ])
    const user = userEvent.setup()
    renderConsult()

    await user.click(await screen.findByRole('tab', { name: 'Fiados (0)' }))
    const payments = screen.getByRole('region', { name: 'Cobros de fiado' })
    expect(within(payments).getByText('Anulado')).toBeInTheDocument()
    expect(within(payments).getByText(/Anulado por Ana .*: Lo cargué dos veces/)).toBeInTheDocument()
    expect(within(payments).queryByRole('button', { name: /Tomas Deudor/ })).toBeNull()
  })

  it('Fiados: un fiado creado se anula con la misma ventana que Ventas', async () => {
    installHw(
      [debt({ id: 'd1', eventType: 'created', amount: 30000, customerName: 'Ana Pérez', saleId: 'v1' })],
      [{
        id: 'v1', createdAt: '2026-12-05T14:00:00.000Z', status: 'confirmed', total: 30000, cashAmount: 0, digitalAmount: 0,
        paymentMethods: [], payments: [], isDebt: true, customerName: 'Ana Pérez', manualEntry: false, discountAmount: 0, items: [],
      }],
    )
    const user = userEvent.setup()
    renderConsult()

    await user.click(await screen.findByRole('tab', { name: 'Fiados (1)' }))
    await user.click(screen.getByRole('button', { name: /Ana Pérez/ }))
    await user.click(screen.getByRole('button', { name: 'Anular fiado' }))

    const dialog = await screen.findByRole('dialog', { name: '¿Seguro que querés anular esta venta?' })
    await user.click(within(dialog).getByRole('button', { name: 'Anular' }))
    expect(window.hw.cancelSale).toHaveBeenCalledWith('v1')
  })
})
