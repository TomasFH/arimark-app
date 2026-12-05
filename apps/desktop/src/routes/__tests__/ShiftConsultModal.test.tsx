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

function installHw(debts: HistoryDebtRow[] = []) {
  window.hw = {
    getShiftSales: vi.fn().mockResolvedValue({ ok: true, data: [] }),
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
})
