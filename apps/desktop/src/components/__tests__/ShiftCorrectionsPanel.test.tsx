import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ShiftCorrectionsPanel from '../ShiftCorrectionsPanel'
import type { HistoryExpenseRow, HistorySaleRow } from '../../types/hw-api'

const SALE: HistorySaleRow = {
  id: 'venta-1',
  createdAt: '2026-11-28T15:00:00.000Z',
  total: 5000,
  status: 'confirmed',
  cashAmount: 5000,
  digitalAmount: 0,
  paymentMethods: ['cash'],
  manualEntry: false,
} as HistorySaleRow

const EXPENSE: HistoryExpenseRow = {
  id: 'gasto-1', createdAt: '2026-11-28T16:00:00.000Z', concept: 'Bolsas', amount: 3000, notes: null, createdBy: 'Ana',
}

describe('ShiftCorrectionsPanel', () => {
  let voidSale: ReturnType<typeof vi.fn>
  let addExpense: ReturnType<typeof vi.fn>

  beforeEach(() => {
    voidSale = vi.fn().mockResolvedValue({ ok: true, data: undefined })
    addExpense = vi.fn().mockResolvedValue({ ok: true, data: { id: 'nuevo' } })
    window.hw = {
      listShiftRevisions: vi.fn().mockResolvedValue({
        ok: true,
        data: [{
          id: 'rev-1', shiftId: 'shift-1', kind: 'close', reason: 'Se contó mal un billete',
          before: 'Quedó $ 1.000', after: 'Quedó $ 900', createdByName: 'Beto', createdAt: '2026-11-29T10:00:00.000Z',
        }],
      }),
      voidClosedShiftSale: voidSale,
      addClosedShiftExpense: addExpense,
      voidClosedShiftExpense: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
    } as unknown as typeof window.hw
  })

  it('muestra cada corrección con quién, el antes y después y el motivo', async () => {
    render(<ShiftCorrectionsPanel shiftId="shift-1" sales={[SALE]} expenses={[EXPENSE]} canCorrect={false} onChanged={() => {}} />)
    expect(await screen.findByText(/Corrigió el cierre · Beto/)).toBeInTheDocument()
    expect(screen.getByText('Quedó $ 1.000 → Quedó $ 900')).toBeInTheDocument()
    expect(screen.getByText('Motivo: Se contó mal un billete')).toBeInTheDocument()
    // Fuera de la ventana de corrección no hay botones.
    expect(screen.queryByRole('button', { name: 'Anular una venta' })).not.toBeInTheDocument()
  })

  it('anular una venta pide elegirla y el motivo, y manda lo elegido', async () => {
    const onChanged = vi.fn()
    const user = userEvent.setup()
    render(<ShiftCorrectionsPanel shiftId="shift-1" sales={[SALE]} expenses={[EXPENSE]} canCorrect onChanged={onChanged} />)
    await user.click(await screen.findByRole('button', { name: 'Anular una venta' }))
    await user.click(screen.getByRole('button', { name: 'Anular' }))
    expect(screen.getByLabelText(/Venta/)).toHaveAttribute('aria-invalid', 'true')
    expect(voidSale).not.toHaveBeenCalled()

    await user.selectOptions(screen.getByLabelText(/Venta/), 'venta-1')
    await user.click(screen.getByRole('button', { name: 'Anular' }))
    const reason = screen.getByLabelText(/Motivo/)
    expect(reason).toHaveFocus()
    expect(reason).toHaveAttribute('aria-invalid', 'true')

    await user.type(reason, 'Se cobró dos veces')
    await user.click(screen.getByRole('button', { name: 'Anular' }))
    await waitFor(() => expect(voidSale).toHaveBeenCalledWith({
      shiftId: 'shift-1', saleId: 'venta-1', reason: 'Se cobró dos veces',
    }))
    expect(onChanged).toHaveBeenCalled()
  })

  it('agregar un gasto olvidado pide qué, cuánto y por qué', async () => {
    const user = userEvent.setup()
    render(<ShiftCorrectionsPanel shiftId="shift-1" sales={[]} expenses={[]} canCorrect onChanged={() => {}} />)
    await user.click(await screen.findByRole('button', { name: 'Agregar gasto olvidado' }))
    await user.click(screen.getByRole('button', { name: 'Agregar gasto' }))
    expect(screen.getByLabelText(/Qué se pagó/)).toHaveFocus()
    await user.type(screen.getByLabelText(/Qué se pagó/), 'Bolsas')
    await user.click(screen.getByRole('button', { name: 'Agregar gasto' }))
    expect(screen.getByLabelText(/Monto/)).toHaveFocus()
    await user.type(screen.getByLabelText(/Monto/), '3000')
    await user.type(screen.getByLabelText(/Motivo/), 'Se olvidó de cargarlo')
    await user.click(screen.getByRole('button', { name: 'Agregar gasto' }))
    await waitFor(() => expect(addExpense).toHaveBeenCalledWith({
      shiftId: 'shift-1', concept: 'Bolsas', amount: 3000, reason: 'Se olvidó de cargarlo',
    }))
  })
})
