import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PaymentModal from '../PaymentModal'

describe('PaymentModal — recargo', () => {
  it('en débito suma el % al total y lo manda al confirmar', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<PaymentModal itemTotal={10000} onConfirm={onConfirm} onClose={() => {}} />)

    await user.click(screen.getByRole('checkbox', { name: 'Recargo' }))
    await user.type(screen.getByLabelText('Recargo en porcentaje'), '10')
    expect(screen.getByText('+$ 1.000')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Débito/ }))
    await user.click(screen.getByRole('button', { name: /Confirmar cobro/ }))
    expect(onConfirm.mock.calls[0]).toEqual([
      [{ paymentMethod: 'debit', amount: 11000 }],
      undefined,
      undefined,
      undefined,
      10,
    ])
  })

  it('en crédito, tildado sin %, no cobra: marca el campo y explica', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    render(<PaymentModal itemTotal={10000} onConfirm={onConfirm} onClose={() => {}} />)

    await user.click(screen.getByRole('button', { name: /Crédito/ }))
    await user.click(screen.getByRole('checkbox', { name: 'Recargo' }))
    await user.click(screen.getByRole('button', { name: 'Contado' }))
    await user.click(screen.getByRole('button', { name: /Confirmar cobro/ }))
    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.getByText('Escribí el % del recargo.')).toBeInTheDocument()
    expect(screen.getByLabelText('Recargo en porcentaje')).toHaveAttribute('aria-invalid', 'true')

    await user.type(screen.getByLabelText('Recargo en porcentaje'), '15')
    expect(screen.queryByText('Escribí el % del recargo.')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Confirmar cobro/ }))
    expect(onConfirm.mock.calls[0]?.[0]).toEqual([{ paymentMethod: 'credit', amount: 11500, installments: 1 }])
    expect(onConfirm.mock.calls[0]?.[4]).toBe(15)
  })

  it('con recargo tildado no se ofrece el descuento', async () => {
    const user = userEvent.setup()
    render(
      <PaymentModal
        itemTotal={50000}
        cashDiscountRule={{ minAmount: 40000, percent: 10 }}
        onConfirm={vi.fn()}
        onClose={() => {}}
      />,
    )
    await user.click(screen.getByRole('button', { name: /Crédito/ }))
    expect(screen.getByRole('checkbox', { name: 'Descuento en esta venta' })).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Recargo' }))
    expect(screen.queryByRole('checkbox', { name: 'Descuento en esta venta' })).not.toBeInTheDocument()
  })

  it('el fiado y a cuenta de proveedor se llevan el recargo', async () => {
    const user = userEvent.setup()
    const onFiado = vi.fn()
    const onProviderAccount = vi.fn()
    render(
      <PaymentModal
        itemTotal={10000}
        onConfirm={vi.fn()}
        onFiado={onFiado}
        onProviderAccount={onProviderAccount}
        onClose={() => {}}
      />,
    )
    await user.click(screen.getByRole('checkbox', { name: 'Recargo' }))
    await user.type(screen.getByLabelText('Recargo en porcentaje'), '5')
    await user.click(screen.getByRole('button', { name: 'Fiado' }))
    expect(onFiado).toHaveBeenCalledWith(5)
    await user.click(screen.getByRole('button', { name: 'A cuenta de proveedor' }))
    expect(onProviderAccount).toHaveBeenCalledWith(5)
  })

  it('sin recargo el fiado no lleva %', async () => {
    const user = userEvent.setup()
    const onFiado = vi.fn()
    render(<PaymentModal itemTotal={10000} onConfirm={vi.fn()} onFiado={onFiado} onClose={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Fiado' }))
    expect(onFiado).toHaveBeenCalledWith(undefined)
  })
})
