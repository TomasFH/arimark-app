import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ShiftCorrectionModal, ShiftRevisionsCard } from '../ShiftCorrectionsPanel'

const REVISION = {
  id: 'rev-1', shiftId: 'shift-1', kind: 'close', reason: 'Se contó mal un billete',
  before: 'Quedó $ 1.000', after: 'Quedó $ 900', createdByName: 'Beto', createdAt: '2026-11-29T10:00:00.000Z',
}

describe('ShiftRevisionsCard', () => {
  it('sin correcciones no muestra nada', async () => {
    window.hw = {
      listShiftRevisions: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    } as unknown as typeof window.hw
    const { container } = render(<ShiftRevisionsCard shiftId="shift-1" version={0} />)
    await waitFor(() => expect(window.hw.listShiftRevisions).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  it('muestra cada corrección con quién, el antes y después y el motivo', async () => {
    window.hw = {
      listShiftRevisions: vi.fn().mockResolvedValue({ ok: true, data: [REVISION] }),
    } as unknown as typeof window.hw
    const user = userEvent.setup()
    render(<ShiftRevisionsCard shiftId="shift-1" version={0} />)
    const toggle = await screen.findByRole('button', { name: /Correcciones \(1\)/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    expect(screen.getByText(/Corrigió el cierre · Beto/)).toBeInTheDocument()
    expect(screen.getByText('Quedó $ 1.000 → Quedó $ 900')).toBeInTheDocument()
    expect(screen.getByText('Motivo: Se contó mal un billete')).toBeInTheDocument()
  })
})

describe('ShiftCorrectionModal', () => {
  let voidSale: ReturnType<typeof vi.fn>
  let addSale: ReturnType<typeof vi.fn>
  let addExpense: ReturnType<typeof vi.fn>

  beforeEach(() => {
    voidSale = vi.fn().mockResolvedValue({ ok: true, data: undefined })
    addSale = vi.fn().mockResolvedValue({ ok: true, data: { id: 'nueva' } })
    addExpense = vi.fn().mockResolvedValue({ ok: true, data: { id: 'nuevo' } })
    window.hw = {
      voidClosedShiftSale: voidSale,
      addClosedShiftSale: addSale,
      addClosedShiftExpense: addExpense,
      voidClosedShiftExpense: vi.fn().mockResolvedValue({ ok: true, data: undefined }),
    } as unknown as typeof window.hw
  })

  it('anular la venta elegida pide el motivo y la manda', async () => {
    const onDone = vi.fn()
    const user = userEvent.setup()
    render(
      <ShiftCorrectionModal
        action="void_sale"
        shiftId="shift-1"
        target={{ id: 'venta-1', label: '12:00 · $ 5.000 · Efectivo' }}
        onClose={() => {}}
        onDone={onDone}
      />,
    )
    expect(screen.getByText('12:00 · $ 5.000 · Efectivo')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Anular venta' }))
    const reason = screen.getByLabelText(/Motivo/)
    expect(reason).toHaveFocus()
    expect(reason).toHaveAttribute('aria-invalid', 'true')
    expect(voidSale).not.toHaveBeenCalled()

    await user.type(reason, 'Se cobró dos veces')
    await user.click(screen.getByRole('button', { name: 'Anular venta' }))
    await waitFor(() => expect(voidSale).toHaveBeenCalledWith({
      shiftId: 'shift-1', saleId: 'venta-1', reason: 'Se cobró dos veces',
    }))
    expect(onDone).toHaveBeenCalled()
  })

  it('agregar una venta olvidada pide el total, cómo se cobró y el motivo', async () => {
    const user = userEvent.setup()
    render(<ShiftCorrectionModal action="add_sale" shiftId="shift-1" onClose={() => {}} onDone={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Agregar venta' }))
    expect(screen.getByLabelText(/Total del ticket/)).toHaveFocus()
    await user.type(screen.getByLabelText(/Total del ticket/), '12500')
    await user.click(screen.getByRole('button', { name: 'Débito' }))
    await user.type(screen.getByLabelText(/Motivo/), 'No se cargó el ticket')
    await user.click(screen.getByRole('button', { name: 'Agregar venta' }))
    await waitFor(() => expect(addSale).toHaveBeenCalledWith({
      shiftId: 'shift-1', amount: 12500, method: 'debit', reason: 'No se cargó el ticket',
    }))
  })

  it('agregar un gasto olvidado pide qué, cuánto y por qué', async () => {
    const user = userEvent.setup()
    render(<ShiftCorrectionModal action="add_expense" shiftId="shift-1" onClose={() => {}} onDone={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Agregar gasto' }))
    expect(screen.getByLabelText(/Qué se pagó/)).toHaveFocus()
    await user.type(screen.getByLabelText(/Qué se pagó/), 'Supermercado')
    await user.click(screen.getByRole('button', { name: 'Agregar gasto' }))
    expect(screen.getByLabelText(/Monto/)).toHaveFocus()
    await user.type(screen.getByLabelText(/Monto/), '3000')
    await user.type(screen.getByLabelText(/Motivo/), 'Se olvidó de cargarlo')
    await user.click(screen.getByRole('button', { name: 'Agregar gasto' }))
    await waitFor(() => expect(addExpense).toHaveBeenCalledWith({
      shiftId: 'shift-1', concept: 'Supermercado', amount: 3000, reason: 'Se olvidó de cargarlo',
    }))
  })
})
