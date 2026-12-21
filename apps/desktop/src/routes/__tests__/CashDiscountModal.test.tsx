import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CashDiscountModal from '../CashDiscountModal'

const RULE = {
  minAmount: 0,
  percent: 0,
  schedule: [],
  butcherVale: { minAmount: 0, percentAbove: 0, percentBelow: 0 },
  digitalCashSurchargePercent: 0,
  audits: [{
    id: 'a1',
    createdAt: '2026-12-21T12:00:00.000Z',
    actorName: 'Ana',
    previousMinAmount: 0,
    previousPercent: 0,
    nextMinAmount: 0,
    nextPercent: 5,
    kind: 'digital_surcharge' as const,
    previousPercentBelow: null,
    nextPercentBelow: null,
  }],
}

describe('CashDiscountModal', () => {
  let setCashDiscountRule: ReturnType<typeof vi.fn>

  beforeEach(() => {
    setCashDiscountRule = vi.fn().mockResolvedValue({ ok: true, data: RULE })
    window.hw = {
      getCashDiscountRule: vi.fn().mockResolvedValue({ ok: true, data: RULE }),
      setCashDiscountRule,
    } as unknown as typeof window.hw
  })

  it('se llama «Descuentos y recargos» y anota quién cambió el recargo', async () => {
    render(<CashDiscountModal onClose={() => {}} />)
    expect(screen.getByText('Descuentos y recargos')).toBeInTheDocument()
    expect(await screen.findByText('Ana')).toBeInTheDocument()
    expect(screen.getByText(/5% \(antes: sin recargo\)/)).toBeInTheDocument()
  })

  it('guarda el recargo del Efectivo por digital y muestra un ejemplo', async () => {
    const user = userEvent.setup()
    render(<CashDiscountModal onClose={() => {}} />)
    const field = await screen.findByLabelText('Recargo %')
    expect(screen.getByText('Sin recargo.')).toBeInTheDocument()
    await user.type(field, '5')
    expect(screen.getByText(/Deja \$\s*100\.000, se acreditan \$\s*95\.000\./)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(setCashDiscountRule).toHaveBeenCalledWith(expect.objectContaining({
      digitalCashSurchargePercent: 5,
    })))
  })

  it('un recargo de más de 100 marca el campo y no guarda', async () => {
    const user = userEvent.setup()
    render(<CashDiscountModal onClose={() => {}} />)
    await user.type(await screen.findByLabelText('Recargo %'), '120')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('El recargo va de 0 a 100')
    expect(screen.getByLabelText('Recargo %')).toHaveAttribute('aria-invalid', 'true')
    expect(setCashDiscountRule).not.toHaveBeenCalled()
  })
})
