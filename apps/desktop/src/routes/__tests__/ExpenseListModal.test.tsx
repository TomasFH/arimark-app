import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ExpenseListModal from '../ExpenseListModal'
import type { ExpenseRow } from '../../types/hw-api'

const HIELO: ExpenseRow = {
  id: 'exp-hielo',
  concept: 'Hielo',
  amount: 5000,
  createdAt: '2026-10-20T18:00:00.000Z',
  createdBy: 'Ana',
}

function installHw(overrides: Record<string, unknown> = {}): void {
  window.hw = {
    getShiftExpenses: vi.fn().mockResolvedValue({ ok: true, data: [HIELO] }),
    deleteExpense: vi.fn().mockResolvedValue({ ok: true }),
    updateExpense: vi.fn().mockResolvedValue({ ok: true }),
    listProviders: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getExpenseCategories: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    getInitStatus: vi.fn().mockResolvedValue({ ok: true, data: { businessName: 'Nombre del negocio' } }),
    getUserOpenShift: vi.fn().mockResolvedValue({ ok: false }),
    getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
    ...overrides,
  } as unknown as typeof window.hw
}

describe('ExpenseListModal — aviso al efectivo en caja', () => {
  beforeEach(() => {
    installHw()
  })

  it('avisa al borrar un gasto', async () => {
    const user = userEvent.setup()
    const onChanged = vi.fn()
    render(<ExpenseListModal onClose={() => {}} onChanged={onChanged} />)

    await user.click(await screen.findByRole('button', { name: /Hielo/ }))
    await user.click(screen.getByRole('button', { name: 'Eliminar' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))

    expect(window.hw.deleteExpense).toHaveBeenCalledWith('exp-hielo')
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('no avisa si el borrado falla', async () => {
    installHw({
      deleteExpense: vi.fn().mockResolvedValue({ ok: false, error: 'No se pudo eliminar.' }),
    })
    const user = userEvent.setup()
    const onChanged = vi.fn()
    render(<ExpenseListModal onClose={() => {}} onChanged={onChanged} />)

    await user.click(await screen.findByRole('button', { name: /Hielo/ }))
    await user.click(screen.getByRole('button', { name: 'Eliminar' }))
    await user.click(screen.getByRole('button', { name: 'Confirmar' }))

    expect(await screen.findByText('No se pudo eliminar.')).toBeInTheDocument()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('avisa al guardar una edición', async () => {
    const user = userEvent.setup()
    const onChanged = vi.fn()
    render(<ExpenseListModal onClose={() => {}} onChanged={onChanged} />)

    await user.click(await screen.findByRole('button', { name: /Hielo/ }))
    await user.click(screen.getByRole('button', { name: 'Editar' }))
    expect(await screen.findByRole('dialog', { name: 'Editar gasto' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Actualizar' }))

    expect(window.hw.updateExpense).toHaveBeenCalledWith(expect.objectContaining({
      id: 'exp-hielo',
      concept: 'Hielo',
      amount: 5000,
    }))
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('no deja eliminar el gasto de una visita y dice por qué', async () => {
    const visitExpense: ExpenseRow = {
      id: 'exp-visita',
      provider: 'Guido',
      providerId: 'guido',
      amount: 0,
      newDebtAmount: 1_563_693,
      createdAt: '2026-11-26T11:20:49.286Z',
      createdBy: 'Ana',
      visit: { intakeId: 'visita-guido', paidAmount: 0, debtAmount: 1_563_693, overpaidAmount: 0, voided: false },
    }
    installHw({
      getShiftExpenses: vi.fn().mockResolvedValue({ ok: true, data: [visitExpense] }),
      getProviderDebt: vi.fn().mockResolvedValue({ ok: true, data: null }),
    })
    const user = userEvent.setup()
    render(<ExpenseListModal onClose={() => {}} />)

    await user.click(await screen.findByRole('button', { name: /Guido/ }))

    expect(screen.queryByRole('button', { name: 'Eliminar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Corregir visita' })).toBeInTheDocument()
    expect(screen.getByText(/No se puede eliminar/)).toBeInTheDocument()
    expect(window.hw.deleteExpense).not.toHaveBeenCalled()
  })

  it('un gasto de visita anulada se ve apagado, tachado y sin botones para corregir', async () => {
    const voidedExpense: ExpenseRow = {
      id: 'exp-anulada',
      provider: 'Prueba',
      providerId: 'prueba',
      concept: 'Mercadería: Precio especial',
      amount: 0,
      createdAt: '2026-11-29T22:36:00.000Z',
      createdBy: 'Ana',
      visit: { intakeId: 'visita-anulada', paidAmount: 0, debtAmount: 0, overpaidAmount: 0, voided: true },
    }
    installHw({
      getShiftExpenses: vi.fn().mockResolvedValue({ ok: true, data: [voidedExpense] }),
      getProviderDebt: vi.fn().mockResolvedValue({ ok: true, data: null }),
    })
    const user = userEvent.setup()
    render(<ExpenseListModal onClose={() => {}} />)

    const name = await screen.findByText('Prueba', { selector: 'p' })
    expect(name).toHaveClass('line-through')
    expect(screen.getByText('anulada')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Prueba/ }))
    expect(screen.queryByRole('button', { name: 'Corregir visita' })).not.toBeInTheDocument()
    expect(screen.getByText(/Visita anulada/)).toBeInTheDocument()
  })
})
