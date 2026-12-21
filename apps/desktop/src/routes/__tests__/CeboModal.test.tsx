import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CeboModal from '../CeboModal'

function delivery(index: number) {
  return {
    id: `cebo-${index}`,
    quantityKg: 10,
    bonesKg: 2,
    notes: index === 0 ? 'pasa el viernes' : null,
    createdByName: 'Ana',
    createdAt: new Date(Date.UTC(2026, 11, 21, 12, index)).toISOString(),
    updatedByName: null,
    updatedAt: null,
    canEdit: true,
    amount: null,
    paymentMethod: null,
  }
}

describe('CeboModal', () => {
  beforeEach(() => {
    const rows = Array.from({ length: 30 }, (_, index) => delivery(index))
    window.hw = {
      listShiftCebo: vi.fn().mockResolvedValue({ ok: true, data: rows }),
    } as unknown as typeof window.hw
  })

  it('con muchas entregas suma la semana y deja la carga a la vista', async () => {
    render(<CeboModal onClose={() => {}} />)
    const list = screen.getByRole('region', { name: 'Entregas de la semana' })
    expect(await within(list).findByText('30 entregas')).toBeInTheDocument()
    expect(within(list).getAllByRole('listitem')).toHaveLength(30)
    expect(within(list).getByTestId('sebo-week-total').textContent).toMatch(/Sebo 300.*Huesos 60/)
    const form = screen.getByRole('region', { name: 'Carga' })
    expect(within(form).getByRole('button', { name: 'Registrar' })).toBeInTheDocument()
  })

  it('«Editar» pasa la entrega al panel de carga', async () => {
    const user = userEvent.setup()
    render(<CeboModal onClose={() => {}} />)
    const edit = await screen.findAllByRole('button', { name: 'Editar' })
    await user.click(edit[edit.length - 1]!)
    const form = screen.getByRole('region', { name: 'Carga' })
    expect(within(form).getByText('Editar entrega')).toBeInTheDocument()
    expect(within(form).getByLabelText('Nota (opcional)')).toHaveValue('pasa el viernes')
    await user.click(within(form).getByRole('button', { name: 'Cancelar edición' }))
    expect(within(form).getByText('Nueva entrega')).toBeInTheDocument()
  })
})
