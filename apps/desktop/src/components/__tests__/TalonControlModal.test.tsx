import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  const onClose = vi.fn()
  render(<TalonControlModal shiftId="turno-1" onClose={onClose} />)
  return Object.assign(hw, { onClose })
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
    await screen.findByText(/Escaneá el total de cada talón/)

    typeManual('5000')
    expect(await screen.findByTestId('talon-flash')).toHaveTextContent(/Verde/)
    typeManual('7000')
    expect(screen.getByTestId('talon-flash')).toHaveTextContent(/no hay ninguna venta/)
    // La venta queda pintada de verde y el talón sin venta va a su lista, arriba, resaltado.
    expect(document.querySelector('[data-sale-state="green"]')).not.toBeNull()
    const red = screen.getByRole('region', { name: 'Talones sin venta' })
    expect(red).toHaveTextContent(/7\.000/)
    expect(red).toHaveTextContent('Último talón')
    expect(hw.saveTalonControl).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Terminar' }))
    await screen.findByText('Talones sin venta')
    expect(hw.finishTalonControl).toHaveBeenCalledWith(expect.objectContaining({
      counts: expect.objectContaining({ talonCount: 2, green: 1, noSale: 1, salesWithoutTalon: 0 }),
    }))
    expect(screen.getByRole('button', { name: 'Cargar como venta olvidada' })).toBeInTheDocument()
  })

  it('cada talón guarda lo revisado y «Pausar» lo sube sin terminar', async () => {
    const hw = setup([saleRow('v1', [{ subtotal: 5000 }]), saleRow('v2', [{ subtotal: 8000 }])])
    await screen.findByText(/Escaneá el total de cada talón/)
    typeManual('5000')
    await screen.findByTestId('talon-flash')
    expect(hw.saveTalonControl).toHaveBeenLastCalledWith(expect.objectContaining({
      counts: expect.objectContaining({ talonCount: 1, green: 1, salesWithoutTalon: 1 }),
    }))
    fireEvent.click(screen.getByRole('button', { name: 'Pausar' }))
    expect(hw.saveTalonControl).toHaveBeenLastCalledWith(expect.objectContaining({ pause: true }))
    expect(hw.onClose).toHaveBeenCalled()
    expect(hw.finishTalonControl).not.toHaveBeenCalled()
  })

  it('un talón sin venta se explica con motivo, queda aparte con quién y se puede quitar', async () => {
    const hw = setup([saleRow('v1', [{ subtotal: 5000 }])])
    hw.saveTalonControl.mockImplementation(async (payload: { entries: Array<{ id: string; explained?: unknown }> }) => ({
      ok: true,
      data: { explainedBy: Object.fromEntries(payload.entries.filter(item => item.explained).map(item => [item.id, 'Ana'])) },
    }))
    await screen.findByText(/Escaneá el total de cada talón/)
    typeManual('7000')
    const red = await screen.findByRole('region', { name: 'Talones sin venta' })

    fireEvent.click(within(red).getByRole('button', { name: 'Explicar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Elegí un motivo.')
    expect(screen.getByRole('radiogroup', { name: 'Motivo' })).toHaveAttribute('aria-invalid', 'true')

    fireEvent.click(screen.getByRole('radio', { name: 'Ticket anulado' }))
    fireEvent.change(screen.getByPlaceholderText(/lo anuló el carnicero/), { target: { value: 'Lo anuló Mauri' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    const explained = await screen.findByRole('region', { name: 'Talones explicados' })
    await waitFor(() => expect(explained).toHaveTextContent('Ticket anulado · Lo anuló Mauri · Ana'))
    expect(screen.queryByRole('region', { name: 'Talones sin venta' })).not.toBeInTheDocument()
    expect(hw.saveTalonControl).toHaveBeenLastCalledWith(expect.objectContaining({
      counts: expect.objectContaining({ noSale: 0, explained: 1 }),
      entries: [expect.objectContaining({ amount: 7000, explained: expect.objectContaining({ reason: 'cancelled', note: 'Lo anuló Mauri' }) })],
    }))

    fireEvent.click(within(explained).getByRole('button', { name: 'Quitar explicación' }))
    expect(await screen.findByRole('region', { name: 'Talones sin venta' })).toHaveTextContent(/7\.000/)
    expect(screen.queryByRole('region', { name: 'Talones explicados' })).not.toBeInTheDocument()
  })

  it('un control empezado sigue donde quedó, sin tocar ningún botón', async () => {
    const hw = {
      getHistoryShiftDetail: vi.fn().mockResolvedValue({
        ok: true,
        data: {
          shift: { id: 'turno-1', shiftType: 'morning', startedAt, closedAt, cashierName: 'Ana', openingCash: 0, closingCash: 0, deliveredAmount: null, deliveredTo: null, notes: null },
          sales: [saleRow('v1', [{ subtotal: 5000 }]), saleRow('v2', [{ subtotal: 8000 }])],
          expenses: [], debts: [], deposits: [], vales: [], summary: {},
        },
      }),
      getTalonControl: vi.fn().mockResolvedValue({
        ok: true,
        data: { status: 'draft', entries: [{ id: 't1', scannedAt: startedAt, code: null, brand: null, amount: 5000, articles: null }], summary: { talonCount: 1 } },
      }),
      saveTalonControl: vi.fn().mockResolvedValue({ ok: true }),
      finishTalonControl: vi.fn(),
      listTalonControlShifts: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    }
    window.hw = hw as unknown as typeof window.hw
    render(<TalonControlModal shiftId="turno-1" onClose={vi.fn()} />)

    expect(await screen.findByText('Seguí escaneando: 1 talón revisado.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Deshacer el último' })).toBeEnabled()
    expect(document.querySelector('[data-sale-state="green"]')).not.toBeNull()
    typeManual('8000')
    expect(await screen.findByTestId('talon-flash')).toHaveTextContent(/Verde/)
  })

  it('muestra las ventas de la última a la primera y abre los productos', async () => {
    setup([
      saleRow('temprana', [{ subtotal: 1111 }], { createdAt: '2026-12-11T11:00:00.000Z' }),
      saleRow('tarde', [{ subtotal: 2222 }], { createdAt: '2026-12-11T15:00:00.000Z' }),
    ])
    await screen.findByText(/Escaneá el total de cada talón/)
    const rows = screen.getByRole('region', { name: 'Ventas del turno' }).querySelectorAll('li[data-sale-state]')
    expect(rows[0]).toHaveTextContent(/2\.222/)
    expect(rows[1]).toHaveTextContent(/1\.111/)
    fireEvent.click(within(rows[0] as HTMLElement).getAllByRole('button')[0]!)
    expect(rows[0]).toHaveTextContent('Asado')
  })

  it('el monto a mano vacío marca el campo en rojo y explica', async () => {
    setup([saleRow('v1', [{ subtotal: 5000 }])])
    await screen.findByText(/Escaneá el total de cada talón/)
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }))
    expect(screen.getByText('Escribí el monto del talón.')).toBeInTheDocument()
    expect(screen.getByLabelText(/Escribí el monto del talón/)).toHaveAttribute('aria-invalid', 'true')
  })

  it('amarillo: muestra la venta parecida y se confirma con la S', async () => {
    setup([saleRow('v1', [{ subtotal: 3000 }, { subtotal: 2000 }])])
    await screen.findByText(/Escaneá el total de cada talón/)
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
    await screen.findByText(/Escaneá el total de cada talón/)
    scan('2099904315165')
    expect(await screen.findByTestId('talon-flash')).toHaveTextContent(/Verde/)
    scan('2099904315165')
    expect(await screen.findByTestId('talon-double-question')).toHaveTextContent(/Ya está la venta de/)
    scan('2099904315165')
    fireEvent.click(screen.getByRole('button', { name: 'Sí, sacarlo' }))
    expect(screen.getByTestId('talon-flash')).toHaveTextContent(/escaneaste 1 talón y no se contó/)
  })
})
