import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PaymentModal from '../PaymentModal'

describe('PaymentModal — precio cambiado', () => {
  it('con un precio fuera de la lista pregunta por qué, sin obligar', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<PaymentModal itemTotal={13500} priceChanged onConfirm={onConfirm} onClose={() => {}} />)

    expect(screen.getByText(/precio distinto al de la lista/)).toBeInTheDocument()
    const ask = screen.getByRole('button', { name: /¿Por qué cambió el precio\?/ })
    expect(ask).toHaveClass('text-danger-ink')
    // Sin escribir nada, el cobro sigue igual.
    await user.click(screen.getByRole('button', { name: /Efectivo/ }))
    await user.keyboard('{Enter}')
    expect(onConfirm).toHaveBeenCalledWith([{ paymentMethod: 'cash', amount: 13500 }], undefined)
  })

  it('a precio de lista la nota arranca cerrada y se abre al tocarla', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<PaymentModal itemTotal={15000} onConfirm={onConfirm} onClose={() => {}} />)
    expect(screen.queryByRole('textbox', { name: 'Notas de la venta' })).toBeNull()
    expect(screen.queryByText(/precio distinto al de la lista/)).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Nota' }))
    const field = screen.getByRole('textbox', { name: 'Notas de la venta' })
    expect(field).toHaveFocus()
    await user.type(field, 'retira Juan')
    // Cerrarla no borra lo escrito: viaja con el cobro.
    await user.click(screen.getByRole('button', { name: 'Nota' }))
    expect(screen.queryByRole('textbox', { name: 'Notas de la venta' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Débito' }))
    await user.click(screen.getByRole('button', { name: /Confirmar cobro/ }))
    expect(onConfirm).toHaveBeenCalledWith([{ paymentMethod: 'debit', amount: 15000 }], 'retira Juan')
  })
})
