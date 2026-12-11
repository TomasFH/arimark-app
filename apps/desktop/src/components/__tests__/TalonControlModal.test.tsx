import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import TalonControlModal from '../TalonControlModal'

const startedAt = new Date(Date.now() - 6 * 3600_000).toISOString()
const closedAt = new Date(Date.now() - 1 * 3600_000).toISOString()

function saleRow(id: string, lines: Array<{ subtotal: number; scaleSource?: string }>, extra: Record<string, unknown> = {}) {
  const total = lines.reduce((sum, line) => sum + line.subtotal, 0)
  return {
    id,
    createdAt: startedAt,
    total,
    status: 'confirmed',
    manualEntry: false,
    isDebt: false,
    cashAmount: total,
    digitalAmount: 0,
    paymentMethods: ['cash'],
    payments: [{ method: 'cash', amount: total }],
    items: lines.map(line => ({ productName: 'Asado', quantity: 1, unitPrice: line.subtotal, subtotal: line.subtotal, scaleSource: line.scaleSource ?? 'kretz' })),
    ...extra,
  }
}

function setup(sales: unknown[]) {
  const hw = {
    getHistoryShiftDetail: vi.fn().mockResolvedValue({
      ok: true,
      data: {
        shift: { id: 'turno-1', shiftType: 'morning', startedAt, closedAt, cashierName: 'Ana', openingCash: 0, closingCash: 0, deliveredAmount: null, deliveredTo: null, notes: null },
        sales,
        expenses: [],
        debts: [],
        deposits: [],
        vales: [],
        summary: {},
      },
    }),
    getTalonControl: vi.fn().mockResolvedValue({ ok: true, data: null }),
    saveTalonControl: vi.fn().mockResolvedValue({ ok: true }),
    finishTalonControl: vi.fn().mockImplementation(async (payload: { counts: Record<string, number>; problems: unknown[] }) => ({
      ok: true,
      data: { doneBy: 'u1', doneByName: 'Ana', doneAt: new Date().toISOString(), ...payload.counts, problems: payload.problems },
    })),
    listTalonControlShifts: vi.fn().mockResolvedValue({ ok: true, data: [] }),
  }
  window.hw = hw as unknown as typeof window.hw
  render(<TalonControlModal shiftId="turno-1" onClose={() => {}} />)
  return hw
}

function typeManual(amount: string) {
  const input = screen.getByLabelText(/Escribí el monto del talón/)
  fireEvent.change(input, { target: { value: amount } })
  fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
}

function scan(digits: string) {
  act(() => {
    for (const ch of digits) document.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
}

describe('Control de talones', () => {
  it('verde, rojo y al terminar ofrece cargar el talón sin venta como venta olvidada', async () => {
    const hw = setup([saleRow('v1', [{ subtotal: 5000 }])])
    await screen.findByText(/Escaneá el código del total/)

    typeManual('5000')
    expect(await screen.findByTestId('talon-flash')).toHaveTextContent(/Verde/)
    typeManual('7000')
    expect(screen.getByTestId('talon-flash')).toHaveTextContent(/Rojo: no hay ninguna venta/)
    expect(hw.saveTalonControl).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Terminar' }))
    await screen.findByText('Talones sin venta')
    expect(hw.finishTalonControl).toHaveBeenCalledWith(expect.objectContaining({
      counts: expect.objectContaining({ talonCount: 2, green: 1, noSale: 1, salesWithoutTalon: 0 }),
    }))
    expect(screen.getByRole('button', { name: 'Cargar como venta olvidada' })).toBeInTheDocument()
  })

  it('el monto a mano vacío marca el campo en rojo y explica', async () => {
    setup([saleRow('v1', [{ subtotal: 5000 }])])
    await screen.findByText(/Escaneá el código del total/)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(screen.getByText('Escribí el monto del talón.')).toBeInTheDocument()
    expect(screen.getByLabelText(/Escribí el monto del talón/)).toHaveAttribute('aria-invalid', 'true')
  })

  it('amarillo: muestra la venta parecida y se confirma con la S', async () => {
    setup([saleRow('v1', [{ subtotal: 3000 }, { subtotal: 2000 }])])
    await screen.findByText(/Escaneá el código del total/)
    typeManual('3000')
    expect(await screen.findByTestId('talon-yellow')).toHaveTextContent(/dos tickets cobrados juntos/)
    expect(screen.getByTestId('talon-yellow')).toHaveTextContent(/escrito a mano/)
    expect(screen.getByTestId('talon-yellow')).toHaveTextContent(/2 productos/)
    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 's' })) })
    await waitFor(() => expect(screen.queryByTestId('talon-yellow')).not.toBeInTheDocument())
    expect(screen.getByTestId('talon-flash')).toHaveTextContent(/queda con esa venta/)
  })

  it('el mismo talón dos veces pregunta, y avisa lo escaneado mientras tanto', async () => {
    setup([saleRow('v1', [{ subtotal: 431516 }])])
    await screen.findByText(/Escaneá el código del total/)
    scan('2099904315165')
    expect(await screen.findByTestId('talon-flash')).toHaveTextContent(/Verde/)
    scan('2099904315165')
    expect(await screen.findByTestId('talon-double-question')).toHaveTextContent(/Ya está la venta de/)
    scan('2099904315165')
    fireEvent.click(screen.getByRole('button', { name: 'Sí, sacarlo' }))
    expect(screen.getByTestId('talon-flash')).toHaveTextContent(/escaneaste 1 talón y no se contó/)
  })
})
