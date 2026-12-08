import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PaymentModal from '../PaymentModal'

describe('PaymentModal — precio cambiado', () => {
  it('con un precio fuera de la lista pregunta por qué, sin obligar', async () => {
    const onConfirm = vi.fn()
    render(<PaymentModal itemTotal={13500} priceChanged onConfirm={onConfirm} onClose={() => {}} />)

    expect(screen.getByText(/precio distinto al de la lista/)).toBeInTheDocument()
    expect(screen.getByLabelText(/¿Por qué cambió el precio\?/)).toBeInTheDocument()
    // Sin escribir nada, el cobro sigue igual.
    await userEvent.setup().click(screen.getByRole('button', { name: /Efectivo/ }))
    await userEvent.setup().keyboard('{Enter}')
    expect(screen.queryByText(/es obligatori/i)).toBeNull()
  })

  it('a precio de lista la nota sigue siendo «Notas de la venta»', () => {
    render(<PaymentModal itemTotal={15000} onConfirm={() => {}} onClose={() => {}} />)
    expect(screen.getByLabelText(/Notas de la venta/)).toBeInTheDocument()
    expect(screen.queryByText(/precio distinto al de la lista/)).toBeNull()
  })
})
