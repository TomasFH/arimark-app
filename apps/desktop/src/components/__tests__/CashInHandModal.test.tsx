import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CashInHandModal from '../CashInHandModal'
import SobreModal from '../SobreModal'
import type { ShiftInjectRow } from '../../types/hw-api'

const ROWS: ShiftInjectRow[] = [
  { id: 'aporte-1', amount: 5_000, injectReason: 'aporte', notes: 'Dueño', createdAt: '2026-12-04T12:10:00.000Z', voidedAt: null, voidedByName: null, voidedReason: null },
  { id: 'sobre-1', amount: 570_000, injectReason: 'sobre_aparte', notes: 'clienta', createdAt: '2026-12-04T13:42:00.000Z', voidedAt: null, voidedByName: null, voidedReason: null },
]

const BASE = {
  openingCash: 50_000,
  totalCashSales: 300_000,
  totalCashDebtPayments: 20_000,
  totalCashDeposits: 0,
  totalCashInjects: 0,
  totalExpenses: 70_000,
  cashInHand: 300_000,
}

describe('CashInHandModal', () => {
  let listShiftInjects: ReturnType<typeof vi.fn>
  let correctShiftInject: ReturnType<typeof vi.fn>

  beforeEach(() => {
    listShiftInjects = vi.fn().mockResolvedValue({ ok: true, data: [] })
    correctShiftInject = vi.fn().mockResolvedValue({ ok: true, data: { id: 'nuevo' } })
    window.hw = {
      listShiftInjects,
      correctShiftInject,
      voidShiftInject: vi.fn(),
    } as unknown as typeof window.hw
  })

  it('muestra la cuenta de la caja y esconde lo que está en cero', async () => {
    await act(async () => { render(<CashInHandModal summary={BASE} onClose={() => {}} onChanged={() => {}} />) })
    expect(screen.getByText('Cambio inicial')).toBeInTheDocument()
    expect(screen.getByText('Ventas en efectivo')).toBeInTheDocument()
    expect(screen.getByText('Cobros de fiado en efectivo')).toBeInTheDocument()
    expect(screen.queryByText('Señas en efectivo')).not.toBeInTheDocument()
    expect(screen.getByText(/−\s\$\s?70\.000/)).toBeInTheDocument()
    expect(screen.getByText('Tiene que haber en la caja')).toBeInTheDocument()
    expect(screen.queryByText('Ingresos de efectivo')).not.toBeInTheDocument()
  })

  it('muestra cada aporte (no el sobre) y deja corregirlo con motivo', async () => {
    listShiftInjects.mockResolvedValue({ ok: true, data: ROWS })
    const onChanged = vi.fn()
    const user = userEvent.setup()
    render(<CashInHandModal summary={{ ...BASE, totalCashInjects: 5_000 }} onClose={() => {}} onChanged={onChanged} />)

    expect(await screen.findByRole('button', { name: /Dueño/ })).toBeInTheDocument()
    expect(screen.getByText('Ingresos de efectivo')).toBeInTheDocument()
    expect(screen.queryByText('clienta')).not.toBeInTheDocument()

    const fila = screen.getByRole('button', { name: /Dueño/ })
    expect(fila).toHaveAttribute('aria-expanded', 'false')
    await user.click(fila)
    expect(fila).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('button', { name: 'Corregir' }))
    expect(screen.getByRole('dialog', { name: 'Corregir importe' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar importe' }))
    expect(screen.getByLabelText('Importe correcto ($)')).toHaveAttribute('aria-invalid', 'true')
    expect(correctShiftInject).not.toHaveBeenCalled()

    await user.type(screen.getByLabelText('Importe correcto ($)'), '3000')
    await user.type(screen.getByLabelText('Motivo de la corrección'), 'Eran tres mil')
    await user.click(screen.getByRole('button', { name: 'Guardar importe' }))
    expect(correctShiftInject).toHaveBeenCalledWith({ id: 'aporte-1', amount: 3_000, reason: 'Eran tres mil' })
    await vi.waitFor(() => expect(onChanged).toHaveBeenCalled())
  })
})

describe('SobreModal', () => {
  it('muestra solo el Efectivo por digital y el total del sobre', async () => {
    window.hw = {
      listShiftInjects: vi.fn().mockResolvedValue({ ok: true, data: ROWS }),
    } as unknown as typeof window.hw
    render(<SobreModal total={570_000} onClose={() => {}} onChanged={() => {}} />)
    expect(await screen.findByRole('button', { name: /clienta/ })).toBeInTheDocument()
    expect(screen.queryByText('Dueño')).not.toBeInTheDocument()
    expect(screen.getByText('En el sobre')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /clienta/ })).toHaveAttribute('aria-expanded', 'false')
  })
})
