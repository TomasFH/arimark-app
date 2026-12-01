import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SettleProviderDebtModal from '../SettleProviderDebtModal'

/** La lista se ancla al campo: en las pruebas no hay medidas, se inventan. */
function mockRects(): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function mockRect(this: HTMLElement) {
    if (this instanceof HTMLInputElement) {
      return { x: 16, y: 80, top: 80, bottom: 120, left: 16, right: 320, width: 304, height: 40, toJSON() { return {} } } as DOMRect
    }
    return { x: 0, y: 0, top: 0, bottom: 520, left: 0, right: 360, width: 360, height: 520, toJSON() { return {} } } as DOMRect
  })
}

describe('SettleProviderDebtModal', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  beforeEach(() => {
    mockRects()
    window.hw = {
      listOwedProviders: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { id: 'guido', name: 'Guido', debt: 120_000 },
          { id: 'oso', name: 'Oso', debt: 45_000 },
        ],
      }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [{ id: 'store-001', name: 'San Martín' }] }),
      getInitStatus: vi.fn().mockResolvedValue({ ok: true, data: { businessName: 'Carnicería' } }),
      getProviderDebt: vi.fn().mockResolvedValue({ ok: true, data: { balance: 45_000, lastEventNotes: null } }),
    } as unknown as typeof window.hw
  })

  it('lista a quién se le debe, con cuánto, y se elige con flechas y Enter', async () => {
    const user = userEvent.setup()
    render(<SettleProviderDebtModal onClose={() => {}} />)
    const field = await screen.findByLabelText('Proveedor')
    await waitFor(() => expect(window.hw.listOwedProviders).toHaveBeenCalled())

    await user.click(field)
    const list = await screen.findByRole('list', { name: 'Proveedores con deuda' })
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
})
