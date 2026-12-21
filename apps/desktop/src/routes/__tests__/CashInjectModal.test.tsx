import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CashInjectModal from '../CashInjectModal'

function rule(digitalCashSurchargePercent: number) {
  return {
    ok: true,
    data: {
      minAmount: 0,
      percent: 0,
      schedule: [],
      butcherVale: { minAmount: 0, percentAbove: 0, percentBelow: 0 },
      digitalCashSurchargePercent,
      audits: [],
    },
  }
}

describe('CashInjectModal', () => {
  let registerCashInject: ReturnType<typeof vi.fn>
  let getCashDiscountRule: ReturnType<typeof vi.fn>

  beforeEach(() => {
    registerCashInject = vi.fn().mockResolvedValue({ ok: true, data: { id: 'x' } })
    getCashDiscountRule = vi.fn().mockResolvedValue(rule(0))
    window.hw = { registerCashInject, getCashDiscountRule } as unknown as typeof window.hw
  })

  it('ofrece Aporte y Efectivo por digital, y este último va al sobre aparte', async () => {
    const user = userEvent.setup()
    render(<CashInjectModal onCancel={() => {}} onSaved={() => {}} />)
    const options = screen.getAllByRole('radio')
    expect(options).toHaveLength(2)
    expect(screen.getByText('Aporte')).toBeInTheDocument()
    expect(screen.queryByText('Sobre aparte')).not.toBeInTheDocument()

    await user.click(screen.getByText('Efectivo por digital'))
    expect(screen.getByText(/El cliente deja efectivo y la acreditación es afuera\. El efectivo se va en el sobre/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Efectivo que deja ($)'), '20000')
    await user.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(registerCashInject).toHaveBeenCalledWith(expect.objectContaining({
      amount: 20000, injectReason: 'sobre_aparte', surchargePercent: 0,
    })))
  })

  it('trae el % del local y muestra cuánto acreditar', async () => {
    getCashDiscountRule.mockResolvedValue(rule(5))
    const user = userEvent.setup()
    render(<CashInjectModal onCancel={() => {}} onSaved={() => {}} />)
    await user.click(screen.getByText('Efectivo por digital'))
    await waitFor(() => expect(screen.getByLabelText('Recargo %')).toHaveValue('5'))

    await user.type(screen.getByLabelText('Efectivo que deja ($)'), '100000')
    expect(screen.getByText(/Acreditar/)).toHaveTextContent(/Acreditar\s*\$\s*95\.000\s*·\s*recargo\s*\$\s*5\.000/)

    await user.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(registerCashInject).toHaveBeenCalledWith(expect.objectContaining({
      amount: 100000, injectReason: 'sobre_aparte', surchargePercent: 5,
    })))
  })

  it('la cajera pone 0 para esa vez: no hay recargo', async () => {
    getCashDiscountRule.mockResolvedValue(rule(5))
    const user = userEvent.setup()
    render(<CashInjectModal onCancel={() => {}} onSaved={() => {}} />)
    await user.click(screen.getByText('Efectivo por digital'))
    const percent = screen.getByLabelText('Recargo %')
    await waitFor(() => expect(percent).toHaveValue('5'))
    await user.clear(percent)
    await user.type(screen.getByLabelText('Efectivo que deja ($)'), '100000')
    expect(screen.queryByText(/Acreditar/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(registerCashInject).toHaveBeenCalledWith(expect.objectContaining({ surchargePercent: 0 })))
  })

  it('un recargo de más de 100 marca el campo y no guarda', async () => {
    const user = userEvent.setup()
    render(<CashInjectModal onCancel={() => {}} onSaved={() => {}} />)
    await user.click(screen.getByText('Efectivo por digital'))
    await user.type(screen.getByLabelText('Efectivo que deja ($)'), '1000')
    await user.type(screen.getByLabelText('Recargo %'), '150')
    await user.click(screen.getByRole('button', { name: 'Registrar' }))
    expect(screen.getByText(/El recargo va de 0 a 100/)).toBeInTheDocument()
    expect(screen.getByLabelText('Recargo %')).toHaveAttribute('aria-invalid', 'true')
    expect(registerCashInject).not.toHaveBeenCalled()
  })

  it('un aporte no manda recargo', async () => {
    getCashDiscountRule.mockResolvedValue(rule(5))
    const user = userEvent.setup()
    render(<CashInjectModal onCancel={() => {}} onSaved={() => {}} />)
    expect(screen.queryByLabelText('Recargo %')).not.toBeInTheDocument()
    await user.type(screen.getByLabelText('Monto ($)'), '5000')
    await user.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(registerCashInject).toHaveBeenCalled())
    expect(registerCashInject.mock.calls[0]![0]).not.toHaveProperty('surchargePercent')
  })
})
