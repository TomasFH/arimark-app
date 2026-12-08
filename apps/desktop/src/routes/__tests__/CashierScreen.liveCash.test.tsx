import { describe, it, expect, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CashierScreen from '../CashierScreen'
import type { SessionInfo, ShiftInfo } from '../../types/hw-api'

// El formulario de pedido real tiene muchos campos: acá solo importa que avise al guardar.
vi.mock('../../components/OrderFormModal', () => ({
  default: ({ onSaved }: { onSaved: (order: unknown, mode: 'create') => void }) => (
    <button type="button" onClick={() => onSaved({ id: 'o1' }, 'create')}>Guardar pedido de prueba</button>
  ),
}))

const session: SessionInfo = {
  role: 'cashier', userId: 'u1', storeId: 's1', expiresAt: '2099-01-01T00:00:00.000Z', displayName: 'Ana',
}
const shift: ShiftInfo = {
  id: 'sh1', storeId: 's1', userId: 'u1', shiftType: 'morning', startedAt: '2026-10-16T12:00:00.000Z', openingCash: 0,
}

describe('CashierScreen — «en caja» en vivo', () => {
  it('al guardar un pedido con seña, «en caja» se vuelve a pedir en el momento', async () => {
    const getShiftSummary = vi.fn().mockResolvedValue({ ok: true, data: { cashInHand: 0 } })
    const known: Record<string, unknown> = {
      getShiftSummary,
      getProducts: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      getMerchVisitDraft: vi.fn().mockResolvedValue({ ok: true, data: null }),
      getUiSettings: vi.fn().mockResolvedValue({ ok: true, data: { colorScheme: 'light', zoomFactor: 1 } }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    }
    window.hw = new Proxy({} as Record<PropertyKey, unknown>, {
      get(_t, prop) {
        if (typeof prop !== 'string') return undefined
        if (prop in known) return known[prop]
        if (prop.startsWith('on')) return () => () => {}
        return vi.fn().mockResolvedValue({ ok: false, error: 'mock' })
      },
    }) as unknown as typeof window.hw

    render(<CashierScreen session={session} shift={shift} onLogout={() => {}} onCloseShift={() => {}} />)
    expect(await screen.findByText('Sin productos')).toBeInTheDocument()
    await act(async () => { await Promise.resolve() })

    fireEvent.keyDown(document, { key: '2', code: 'Digit2', altKey: true })
    const save = await screen.findByRole('button', { name: 'Guardar pedido de prueba' })
    const before = getShiftSummary.mock.calls.length
    await userEvent.setup().click(save)

    expect(getShiftSummary.mock.calls.length).toBe(before + 1)
    expect(screen.queryByRole('button', { name: 'Guardar pedido de prueba' })).not.toBeInTheDocument()
  })
})
