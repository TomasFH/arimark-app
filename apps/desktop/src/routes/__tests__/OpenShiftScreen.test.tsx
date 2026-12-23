import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import OpenShiftScreen from '../OpenShiftScreen'
import type { CashHandoverSnapshot } from '../../types/hw-api'

const OWN_SHIFT = {
  id: 'shift-001',
  storeId: 'store-1',
  userId: 'user-1',
  shiftType: 'morning' as const,
  startedAt: '2026-01-01T08:00:00.000Z',
  openingCash: 500,
}

describe('OpenShiftScreen — retomar turno propio', () => {
  beforeEach(() => {
    window.hw = {
      getActiveShift: vi.fn(),
      getStoreOpenShift: vi.fn(),
      getCashHandover: vi.fn(),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      openShift: vi.fn(),
    } as unknown as typeof window.hw
  })

  it('si hay turno propio abierto llama onShiftOpened y no pide efectivo', async () => {
    vi.mocked(window.hw.getActiveShift).mockResolvedValue({ ok: true, data: OWN_SHIFT })
    const onShiftOpened = vi.fn()
    render(
      <OpenShiftScreen
        onShiftOpened={onShiftOpened}
        storeId="store-1"
        userId="user-1"
      />,
    )

    expect(screen.getByText('Comprobando turno abierto…')).toBeInTheDocument()
    await waitFor(() => expect(onShiftOpened).toHaveBeenCalledWith(OWN_SHIFT))
    expect(screen.queryByText('Cambio inicial en caja')).not.toBeInTheDocument()
    expect(window.hw.openShift).not.toHaveBeenCalled()
  })

  it('si no hay turno propio muestra el formulario de apertura', async () => {
    vi.mocked(window.hw.getActiveShift).mockResolvedValue({ ok: true, data: null })
    vi.mocked(window.hw.getStoreOpenShift).mockResolvedValue({ ok: true, data: null })
    vi.mocked(window.hw.getCashHandover).mockResolvedValue({ ok: true, data: null })

    render(
      <OpenShiftScreen
        onShiftOpened={vi.fn()}
        storeId="store-1"
        userId="user-1"
      />,
    )

    expect(await screen.findByText('Cambio inicial en caja')).toBeInTheDocument()
    expect(screen.getByText('Turno')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Abrir turno' })).toBeInTheDocument()

    // El contador no ocupa lugar hasta que se pide.
    expect(document.querySelector('[data-bill-columns]')).toBeNull()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Contar billetes' }))
    const denominations = document.querySelector('[data-bill-columns="2"]')
    expect(denominations).toHaveClass('grid-cols-2')

    const form = document.querySelector('form')
    expect(form).toHaveClass('items-stretch', 'md:grid-cols-[clamp(calc(16rem*var(--letter)),calc(100vw-42rem*var(--letter)),calc(22rem*var(--letter)))_minmax(0,1fr)]')

    const turno = screen.getByText('Turno')
    const conteo = screen.getByText('Lo que encontré en la registradora')
    const efectivo = screen.getByText('Cambio inicial en caja')
    const abrir = screen.getByRole('button', { name: 'Abrir turno' })
    expect(turno.compareDocumentPosition(conteo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(turno.compareDocumentPosition(efectivo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const turnoCard = efectivo.closest('div.rounded-xl')
    expect(turnoCard).toHaveClass('bg-raised', 'border-line', 'h-full')
    expect(conteo.closest('div.rounded-xl')).toHaveClass('h-full')
    expect(efectivo.compareDocumentPosition(abrir) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('precarga el efectivo con lo que quedó y la grilla si hay billetes', async () => {
    const handover: CashHandoverSnapshot = {
      fromShiftId: 'prev',
      fromUserId: 'user-9',
      fromCashierName: 'Ana',
      fromClosedAt: '2026-09-11T16:00:00.000Z',
      bills: [{ denomination: 1000, quantity: 3 }],
      counted: true,
      cashLeft: 12500,
    }
    vi.mocked(window.hw.getActiveShift).mockResolvedValue({ ok: true, data: null })
    vi.mocked(window.hw.getStoreOpenShift).mockResolvedValue({ ok: true, data: null })
    vi.mocked(window.hw.getCashHandover).mockResolvedValue({ ok: true, data: handover })

    render(
      <OpenShiftScreen
        onShiftOpened={vi.fn()}
        storeId="store-1"
        userId="user-1"
      />,
    )

    expect(await screen.findByLabelText('Cambio inicial en caja')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByLabelText('Cambio inicial en caja')).toHaveValue('12.500')
    })
    expect(screen.getByText('Ya está cargado lo que dejó Ana. Si no coincide, corregilo.')).toBeInTheDocument()
    expect(screen.getByText('Dejó Ana al cerrar')).toBeInTheDocument()
    expect(screen.getByText('$12.500')).toBeInTheDocument()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Contar billetes' }))
    expect(screen.getByDisplayValue('3')).toBeInTheDocument()
  })

  it('no pisa el efectivo si ya se tipeó antes de que llegue el handover', async () => {
    let resolveHandover: (value: { ok: true; data: CashHandoverSnapshot }) => void = () => {}
    const pending = new Promise<{ ok: true; data: CashHandoverSnapshot }>(resolve => {
      resolveHandover = resolve
    })
    vi.mocked(window.hw.getActiveShift).mockResolvedValue({ ok: true, data: null })
    vi.mocked(window.hw.getStoreOpenShift).mockResolvedValue({ ok: true, data: null })
    vi.mocked(window.hw.getCashHandover).mockReturnValue(pending)

    const user = userEvent.setup()
    render(
      <OpenShiftScreen
        onShiftOpened={vi.fn()}
        storeId="store-1"
        userId="user-1"
      />,
    )

    const cash = await screen.findByLabelText('Cambio inicial en caja')
    await user.type(cash, '9')

    resolveHandover({
      ok: true,
      data: {
        fromShiftId: 'prev',
        fromUserId: 'user-9',
        fromCashierName: 'Ana',
        fromClosedAt: '2026-09-11T16:00:00.000Z',
        bills: [{ denomination: 1000, quantity: 3 }],
        counted: true,
        cashLeft: 50000,
      },
    })

    await screen.findByText('Dejó Ana al cerrar')
    expect(cash).toHaveValue('9')
    await user.click(screen.getByRole('button', { name: 'Contar billetes' }))
    expect(screen.getByDisplayValue('3')).toBeInTheDocument()
    expect(cash).toHaveValue('9')
  })

  describe('qué se guarda al abrir', () => {
    async function openWith(handover: CashHandoverSnapshot | null) {
      vi.mocked(window.hw.getActiveShift).mockResolvedValue({ ok: true, data: null })
      vi.mocked(window.hw.getStoreOpenShift).mockResolvedValue({ ok: true, data: null })
      vi.mocked(window.hw.getCashHandover).mockResolvedValue({ ok: true, data: handover })
      vi.mocked(window.hw.openShift).mockResolvedValue({ ok: true, data: OWN_SHIFT })
      render(<OpenShiftScreen onShiftOpened={vi.fn()} storeId="store-1" userId="user-1" />)
      return screen.findByLabelText('Cambio inicial en caja')
    }
    const payload = () => vi.mocked(window.hw.openShift).mock.calls[0]?.[0]
    const handover: CashHandoverSnapshot = {
      fromShiftId: 'prev',
      fromUserId: 'user-9',
      fromCashierName: 'Ana',
      fromClosedAt: '2026-09-11T16:00:00.000Z',
      bills: [{ denomination: 1000, quantity: 3 }],
      counted: true,
      cashLeft: 3000,
    }

    it('sin contar abre con el monto, sin decir que se contaron billetes', async () => {
      const user = userEvent.setup()
      const cash = await openWith(handover)
      await waitFor(() => expect(cash).toHaveValue('3.000'))
      await user.click(screen.getByRole('button', { name: 'Abrir turno' }))
      expect(payload()).toMatchObject({ openingCash: 3000, handoverFromShiftId: 'prev', handoverExpectedBills: handover.bills })
      expect(payload()?.openingBillDenominations).toBeUndefined()
    })

    it('al contar, el total pasa al cambio inicial y se guarda el desglose', async () => {
      const user = userEvent.setup()
      const cash = await openWith(null)
      await user.click(screen.getByRole('button', { name: 'Contar billetes' }))
      await user.type(screen.getByLabelText('Cantidad de billetes de $1.000'), '2+3')
      expect(cash).toHaveValue('5.000')
      await user.click(screen.getByRole('button', { name: 'Abrir turno' }))
      expect(payload()).toMatchObject({ openingCash: 5000, openingBillDenominations: [{ denomination: 1000, quantity: 5 }] })
    })

    it('Enter resuelve la suma y recién el segundo abre el turno', async () => {
      const user = userEvent.setup()
      const cash = await openWith(null)
      await user.type(cash, '2000+500{Enter}')
      expect(cash).toHaveValue('2.500')
      expect(window.hw.openShift).not.toHaveBeenCalled()
      await user.keyboard('{Enter}')
      expect(payload()).toMatchObject({ openingCash: 2500 })
    })
  })
  describe('turno abierto de otra cajera', () => {
    const OTHER = { shiftId: 's-9', userId: 'user-9', userName: 'Amelie', shiftType: 'morning' as const, startedAt: '2026-12-15T11:00:00.000Z' }
    const older: CashHandoverSnapshot = {
      fromShiftId: 'old', fromUserId: 'u', fromCashierName: 'Jaz', fromClosedAt: '2026-12-14T23:00:00.000Z', bills: [], counted: false, cashLeft: 9000,
    }
    async function arrive() {
      window.hw.closeOtherShift = vi.fn().mockResolvedValue({ ok: true, data: undefined })
      vi.mocked(window.hw.getActiveShift).mockResolvedValue({ ok: true, data: null })
      vi.mocked(window.hw.getStoreOpenShift).mockResolvedValue({ ok: true, data: OTHER })
      vi.mocked(window.hw.getCashHandover).mockResolvedValueOnce({ ok: true, data: older })
        .mockResolvedValue({ ok: true, data: { ...older, fromShiftId: 's-9', fromCashierName: 'Amelie', cashLeft: null } })
      vi.mocked(window.hw.openShift).mockResolvedValue({ ok: true, data: OWN_SHIFT })
      render(<OpenShiftScreen onShiftOpened={vi.fn()} storeId="store-1" userId="user-1" />)
      return screen.findByRole('dialog', { name: 'El turno de Amelie quedó abierto' })
    }

    it('avisa al llegar y se cierra ahí, también sin montos', async () => {
      const user = userEvent.setup()
      await arrive()
      await waitFor(() => expect(screen.getByLabelText('Cambio inicial en caja')).toHaveValue('9.000'))
      await user.click(screen.getByRole('button', { name: 'Cerrar ese turno' }))
      expect(window.hw.closeOtherShift).toHaveBeenCalledWith({ shiftId: 's-9' })
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      // Amelie no anotó cuánto dejó: no queda lo del turno de antes.
      await waitFor(() => expect(screen.getByLabelText('Cambio inicial en caja')).toHaveValue(''))
      expect(screen.queryByText('El turno de Amelie sigue abierto.')).not.toBeInTheDocument()
    })

    it('si se deja para después, «Abrir turno» vuelve a avisar y no abre encima', async () => {
      const user = userEvent.setup()
      await arrive()
      await user.click(screen.getByRole('button', { name: 'Volver' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect(screen.getByText('El turno de Amelie sigue abierto.')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Abrir turno' }))
      expect(await screen.findByRole('dialog')).toBeInTheDocument()
      expect(window.hw.openShift).not.toHaveBeenCalled()
    })

    it('si no se pudo cerrar, la ventana queda con el error; si ya estaba cerrado, sigue', async () => {
      const user = userEvent.setup()
      await arrive()
      vi.mocked(window.hw.closeOtherShift)
        .mockResolvedValueOnce({ ok: false, error: 'Error al cerrar el turno.' })
        .mockResolvedValueOnce({ ok: false, error: 'Ese turno ya está cerrado.', code: 'ALREADY_CLOSED' })
      await user.type(screen.getByRole('textbox', { name: 'Quedó en la caja' }), '5000')
      await user.click(screen.getByRole('button', { name: 'Cerrar ese turno' }))
      expect(await screen.findByText('Error al cerrar el turno.')).toBeInTheDocument()
      expect(screen.getByRole('textbox', { name: 'Quedó en la caja' })).toHaveValue('5.000')
      await user.click(screen.getByRole('button', { name: 'Cerrar ese turno' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    })
  })
})
