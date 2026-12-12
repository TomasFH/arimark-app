import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BillCounterModal from '../BillCounterModal'
import { compareBillCount } from '../../lib/billCountUi'

describe('compareBillCount', () => {
  it('cuadra, sobra o falta', () => {
    expect(compareBillCount(50000, 50000)).toEqual({ kind: 'even' })
    expect(compareBillCount(52000, 50000)).toEqual({ kind: 'over', amount: 2000 })
    expect(compareBillCount(48000, 50000)).toEqual({ kind: 'short', amount: 2000 })
  })
})

describe('BillCounterModal', () => {
  beforeEach(() => localStorage.clear())

  function quantityInput(denomination: string): HTMLInputElement {
    const label = screen.getByText(denomination, { selector: 'span' })
    const row = label.parentElement as HTMLElement
    return row.querySelector('input') as HTMLInputElement
  }

  it('no compara hasta que se escribe algún billete', () => {
    render(<BillCounterModal expectedCash={50000} onClose={vi.fn()} />)
    expect(screen.getByText(/Tiene que haber/)).toBeInTheDocument()
    expect(screen.queryByText(/Cuadra|Te sobran|Te faltan/)).toBeNull()
  })

  it('dice cuánto falta y sugiere qué revisar', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal expectedCash={50000} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    expect(screen.getByText(/Te faltan \$\s?10\.000/)).toBeInTheDocument()
    expect(screen.getByText(/seña, un gasto, un ingreso o un cobro de fiado/)).toBeInTheDocument()
  })

  it('dice cuánto sobra', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal expectedCash={50000} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '3')
    expect(screen.getByText(/Te sobran \$\s?10\.000/)).toBeInTheDocument()
  })

  it('dice que cuadra y no sugiere nada', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal expectedCash={50000} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    await user.type(quantityInput('$10.000'), '1')
    expect(screen.getByText('Cuadra')).toBeInTheDocument()
    expect(screen.queryByText(/Revisá si falta anotar/)).toBeNull()
  })

  it('«Borrar conteo» deja la grilla vacía', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal expectedCash={50000} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    await user.click(screen.getByRole('button', { name: 'Borrar conteo' }))
    expect(quantityInput('$20.000').value).toBe('')
    expect(screen.queryByText(/Te faltan/)).toBeNull()
  })

  it('en modo monto avisa si no es múltiplo y no compara', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal expectedCash={50000} onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Por monto' }))
    await user.type(quantityInput('$20.000'), '25000')
    expect(screen.getByText(/Debe ser múltiplo de \$20\.000/)).toBeInTheDocument()
    expect(screen.queryByText(/Te sobran|Te faltan|Cuadra/)).toBeNull()
  })

  it('sin el esperado todavía, cuenta pero no compara', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal expectedCash={null} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    expect(screen.queryByText(/Tiene que haber/)).toBeNull()
    expect(screen.getByText(/Total contado en caja/)).toBeInTheDocument()
  })

  it('Cerrar llama onClose', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<BillCounterModal expectedCash={0} onClose={onClose} />)
    await user.click(screen.getByText('Cerrar', { selector: 'button' }))
    expect(onClose).toHaveBeenCalled()
  })
})
