import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DepositList, PartialDeliveryList, ValeList } from '../ShiftDetailLists'

const AT = '2026-12-20T15:00:00.000Z'

describe('listas del turno', () => {
  it('Vales: el total no cuenta los anulados y el detalle muestra productos, descuento y quién', async () => {
    const user = userEvent.setup()
    render(<ValeList vales={[
      { id: 'v1', employeeName: 'Mauri', amount: 9000, description: null, cancelledAt: null, createdAt: AT, recordedByName: 'Ana',
        items: [{ productId: 'p', productName: 'Milanesa', unit: 'kg', quantity: 1, unitPrice: 10000, subtotal: 10000 }] },
      { id: 'v2', employeeName: 'Nico', amount: 5000, description: null, items: null, cancelledAt: AT, createdAt: AT },
    ]} />)

    expect(screen.getByText('Total').parentElement).toHaveTextContent(/9\.000/)
    expect(screen.getByText('anulado')).toBeInTheDocument()
    const row = screen.getByRole('button', { name: /Mauri/ })
    expect(row).toHaveAttribute('aria-expanded', 'false')
    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Descuento').parentElement).toHaveTextContent(/1\.000/)
    expect(screen.getByText('Registrado por Ana')).toBeInTheDocument()
  })

  it('Señas: dice con qué se pagó y cuánto con cada medio', async () => {
    const user = userEvent.setup()
    render(<DepositList deposits={[{
      id: 's1', customerName: 'Marta', phone: null, items: 'Asado 5 kg', depositAmount: 7000, createdAt: AT, depositMethod: null, status: 'cancelled',
      depositPayments: [{ method: 'debit', amount: 5000 }, { method: 'cash', amount: 2000 }],
    }]} />)
    expect(screen.getByText('Débito')).toBeInTheDocument()
    expect(screen.getByText('pedido cancelado')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Marta/ }))
    expect(screen.getByText('Seña en débito').parentElement).toHaveTextContent(/5\.000/)
    expect(screen.getByText('Seña en efectivo').parentElement).toHaveTextContent(/2\.000/)
  })

  it('Entregas parciales: una anulada no suma y dice quién y por qué', async () => {
    const user = userEvent.setup()
    render(<PartialDeliveryList deliveries={[
      { id: 'e1', amount: 30000, notes: 'Se lo llevó Jorge', createdByName: 'Ana', createdAt: AT, voidedAt: null, voidedByName: null, voidedReason: null },
      { id: 'e2', amount: 10000, notes: null, createdByName: 'Ana', createdAt: AT, voidedAt: AT, voidedByName: 'Jaz', voidedReason: 'Monto equivocado' },
    ]} />)
    expect(screen.getByText('Total').parentElement).toHaveTextContent(/30\.000/)
    await user.click(screen.getByRole('button', { name: /10\.000/ }))
    expect(screen.getByText(/^Anulada por Jaz .*: Monto equivocado$/)).toBeInTheDocument()
  })

  it('una seña devuelta se ve tachada y no suma', () => {
    const dep = { phone: null, items: 'Asado', depositPayments: null, depositMethod: 'cash' as const, createdAt: '2026-12-05T14:00:00.000Z', status: 'cancelled' as const }
    render(<DepositList deposits={[
      { ...dep, id: 'a', customerName: 'Marta', depositAmount: 5000, refundedAt: '2026-12-05T15:00:00.000Z', refundedByName: 'Jaz' },
      { ...dep, id: 'b', customerName: 'Club', depositAmount: 7000 },
    ]} />)
    expect(screen.getByText('Marta')).toHaveClass('line-through')
    expect(screen.getByText('devuelta')).toBeInTheDocument()
    expect(screen.getByText('Club')).not.toHaveClass('line-through')
    expect(screen.getByText('Total').parentElement).toHaveTextContent(/7\.000/)
  })

  it('lo último va arriba, y una seña sin nada más para contar no se abre', () => {
    const dep = { phone: null, items: 'Asado', depositPayments: null, depositMethod: 'cash' as const, status: 'pending' as const, depositAmount: 5000 }
    render(<DepositList deposits={[
      { ...dep, id: 'a', customerName: 'Vieja', createdAt: '2026-12-05T10:00:00.000Z', phone: '1144556677' },
      { ...dep, id: 'b', customerName: 'Nueva', createdAt: '2026-12-05T14:00:00.000Z' },
    ]} />)
    const rows = screen.getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Nueva')
    expect(rows[1]).toHaveTextContent('Vieja')
    expect(screen.queryByRole('button', { name: /Nueva/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Vieja/ })).toBeInTheDocument()
  })

  it('una seña con el pedido cortado sí se abre, para leerlo entero', async () => {
    const width = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(900)
    const user = userEvent.setup()
    render(<DepositList deposits={[{
      id: 'a', customerName: 'Club', phone: null, items: 'Un pedido larguísimo', depositAmount: 5000, depositPayments: null, depositMethod: 'cash', createdAt: AT, status: 'pending',
    }]} />)
    const row = screen.getByRole('button', { name: /Club/ })
    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Un pedido larguísimo')).toHaveClass('break-words')
    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'false')
    width.mockRestore()
  })
})
