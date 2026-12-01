import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SettleProviderDebtModal from '../SettleProviderDebtModal'

describe('SettleProviderDebtModal', () => {
  beforeEach(() => {
    window.hw = {
      listOwedProviders: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { id: 'guido', name: 'Guido', debt: 120_000, ownDebt: 120_000, others: [] },
          { id: 'oso', name: 'Oso', debt: 45_000, ownDebt: 45_000, others: [] },
          // Solo lo debe el otro local: no aparece hasta que se lo busca.
          {
            id: 'fredes', name: 'Fredes', debt: 80_000, ownDebt: 0,
            others: [{ storeId: 'store-cam', storeName: 'Camarones', debt: 80_000 }],
          },
        ],
      }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [{ id: 'store-001', name: 'San Martín' }] }),
      getInitStatus: vi.fn().mockResolvedValue({ ok: true, data: { businessName: 'Carnicería' } }),
      getProviderDebt: vi.fn().mockResolvedValue({ ok: true, data: { balance: 45_000, lastEventNotes: null } }),
    } as unknown as typeof window.hw
  })

  it('de entrada muestra a quién se le debe, con cuánto, y se elige con flechas y Enter', async () => {
    const user = userEvent.setup()
    render(<SettleProviderDebtModal onClose={() => {}} />)
    const field = await screen.findByLabelText('Proveedor')
    // Sin tocar el campo, la lista ya está a la vista.
    const list = await screen.findByRole('list', { name: 'Proveedores con deuda' })
    expect(field).toHaveFocus()
    expect(list).toHaveTextContent('Guido')
    expect(list).toHaveTextContent('Oso')
    expect(list).toHaveTextContent(/45\.000/)

    // La primera ya está marcada; la flecha baja a la segunda y Enter la elige.
    await user.keyboard('{ArrowDown}{Enter}')
    expect(field).toHaveValue('Oso')
    await waitFor(() => expect(window.hw.getProviderDebt).toHaveBeenCalledWith({ providerId: 'oso', storeId: 'store-001' }))
  })

  it('al escribir filtra la lista', async () => {
    const user = userEvent.setup()
    render(<SettleProviderDebtModal onClose={() => {}} />)
    const field = await screen.findByLabelText('Proveedor')
    await waitFor(() => expect(window.hw.listOwedProviders).toHaveBeenCalled())
    await user.type(field, 'gu')
    const list = await screen.findByRole('list', { name: 'Proveedores con deuda' })
    expect(list).toHaveTextContent('Guido')
    expect(list).not.toHaveTextContent('Oso')
  })

  it('de entrada solo lo de este local; al escribir busca también en los otros locales', async () => {
    const user = userEvent.setup()
    render(<SettleProviderDebtModal onClose={() => {}} />)
    const list = await screen.findByRole('list', { name: 'Proveedores con deuda' })
    expect(list).not.toHaveTextContent('Fredes')
    expect(screen.getByText('Este local les debe')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Proveedor'), 'fre')
    const found = await screen.findByRole('list', { name: 'Proveedores con deuda' })
    expect(found).toHaveTextContent('Fredes')
    expect(found).toHaveTextContent(/Camarones · \$\s?80\.000/)
    expect(screen.getByText('Se les debe (todos los locales)')).toBeInTheDocument()
  })
})
