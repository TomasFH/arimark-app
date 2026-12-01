import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CashInjectModal from '../CashInjectModal'

describe('CashInjectModal', () => {
  let registerCashInject: ReturnType<typeof vi.fn>

  beforeEach(() => {
    registerCashInject = vi.fn().mockResolvedValue({ ok: true, data: { id: 'x' } })
    window.hw = { registerCashInject } as unknown as typeof window.hw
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
    await user.type(screen.getByPlaceholderText('0'), '20000')
    await user.click(screen.getByRole('button', { name: 'Registrar' }))
    await waitFor(() => expect(registerCashInject).toHaveBeenCalledWith(expect.objectContaining({
      amount: 20000, injectReason: 'sobre_aparte',
    })))
  })
})
