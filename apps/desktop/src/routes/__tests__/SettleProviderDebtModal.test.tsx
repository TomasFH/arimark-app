import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SettleProviderDebtModal from '../SettleProviderDebtModal'

describe('SettleProviderDebtModal', () => {
  let debtSyncListener: (() => void) | null = null

  beforeEach(() => {
    debtSyncListener = null
    window.hw = {
      listOwedProviders: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { id: 'guido', name: 'Guido', debt: 120_000, ownDebt: 120_000, others: [], confirmed: true },
          { id: 'oso', name: 'Oso', debt: 45_000, ownDebt: 45_000, others: [], confirmed: true },
          // Solo lo debe el otro local: no aparece hasta que se lo busca.
          {
            id: 'fredes', name: 'Fredes', debt: 80_000, ownDebt: 0,
            others: [{ storeId: 'store-cam', storeName: 'Camarones', debt: 80_000 }],
            confirmed: true,
          },
        ],
      }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [{ id: 'store-001', name: 'San Martín' }] }),
      getInitStatus: vi.fn().mockResolvedValue({ ok: true, data: { businessName: 'Carnicería' } }),
      getProviderDebt: vi.fn().mockResolvedValue({ ok: true, data: { balance: 45_000, lastEventNotes: null, confirmed: true } }),
      onDebtSyncUpdated: vi.fn((cb: () => void) => {
        debtSyncListener = cb
        return () => { debtSyncListener = null }
      }),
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

  it('sin internet avisa, deja pagar más de lo que muestra y el comprobante no inventa un saldo', async () => {
    const user = userEvent.setup()
    window.hw.payProviderFromShift = vi.fn().mockResolvedValue({ ok: true, data: { expenseId: 'x' } })
    vi.mocked(window.hw.getProviderDebt).mockResolvedValue({
      ok: true,
      data: { balance: 0, lastEventNotes: null, confirmed: false },
    } as Awaited<ReturnType<typeof window.hw.getProviderDebt>>)
    render(<SettleProviderDebtModal onClose={() => {}} />)
    await screen.findByRole('list', { name: 'Proveedores con deuda' })
    await user.keyboard('{ArrowDown}{Enter}')

    expect(await screen.findByText(/El pago se guarda igual y se sube cuando vuelva/)).toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('0'), '1000000')
    const pay = screen.getByRole('button', { name: 'Registrar pago' })
    expect(pay).toBeEnabled()
    await user.click(pay)
    expect(window.hw.payProviderFromShift).toHaveBeenCalledWith(expect.objectContaining({
      providerId: 'oso',
      allocations: [{ storeId: 'store-001', amount: 1_000_000 }],
    }))
    expect(await screen.findByText('Pago guardado')).toBeInTheDocument()
    expect(screen.queryByText('Saldo del local')).not.toBeInTheDocument()
  })

  it('con el saldo sin confirmar avisa; al volver internet el aviso se va solo', async () => {
    const user = userEvent.setup()
    vi.mocked(window.hw.getProviderDebt).mockResolvedValue({
      ok: true,
      data: { balance: 1_780_914, lastEventNotes: null, confirmed: false },
    } as Awaited<ReturnType<typeof window.hw.getProviderDebt>>)
    render(<SettleProviderDebtModal onClose={() => {}} />)
    await screen.findByRole('list', { name: 'Proveedores con deuda' })
    await user.keyboard('{ArrowDown}{Enter}')

    expect(await screen.findByText(/El pago se guarda igual/)).toBeInTheDocument()

    vi.mocked(window.hw.getProviderDebt).mockResolvedValue({
      ok: true,
      data: { balance: 0, lastEventNotes: null, confirmed: true },
    } as Awaited<ReturnType<typeof window.hw.getProviderDebt>>)
    await act(async () => { debtSyncListener?.() })
    await waitFor(() => expect(screen.queryByText(/Saldo sin confirmar/)).not.toBeInTheDocument())
  })

  it('si la lista no está confirmada lo avisa', async () => {
    vi.mocked(window.hw.listOwedProviders).mockResolvedValue({
      ok: true,
      data: [{ id: 'oso', name: 'Oso', debt: 45_000, ownDebt: 45_000, others: [], confirmed: false }],
    } as Awaited<ReturnType<typeof window.hw.listOwedProviders>>)
    render(<SettleProviderDebtModal onClose={() => {}} />)
    expect(await screen.findByText('Saldo sin confirmar: falta internet.')).toBeInTheDocument()
  })
})
