import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BillCounterModal from '../BillCounterModal'
import { compareBillCount } from '../../lib/billCountUi'

describe('compareBillCount', () => {
  it('cuadra, sobra o falta', () => {
    expect(compareBillCount(50000, 50000)).toEqual({ kind: 'even' })
    expect(compareBillCount(52000, 50000)).toEqual({ kind: 'over', amount: 2000, beyondMargin: true })
    expect(compareBillCount(48000, 50000)).toEqual({ kind: 'short', amount: 2000, beyondMargin: true })
  })

  it('pasa del margen solo si lo supera: justo en el margen no alarma', () => {
    expect(compareBillCount(49000, 50000)).toMatchObject({ kind: 'short', amount: 1000, beyondMargin: false })
    expect(compareBillCount(49999, 50000)).toMatchObject({ beyondMargin: false })
    expect(compareBillCount(48999, 50000)).toMatchObject({ amount: 1001, beyondMargin: true })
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
    render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
    expect(screen.getByText(/Tiene que haber/)).toBeInTheDocument()
    expect(screen.queryByText(/Cuadra|Te sobran|Te faltan/)).toBeNull()
  })

  it('dice cuánto falta y sugiere qué revisar', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    expect(screen.getByText(/Te faltan \$\s?10\.000/)).toBeInTheDocument()
    expect(screen.getByText(/seña, un gasto, un ingreso o un cobro de fiado/)).toBeInTheDocument()
  })

  it('dentro del margen dice la diferencia sin alarmar ni sugerir nada', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal shiftId="turno-1" expectedCash={40500} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    const diff = screen.getByText(/Te faltan \$\s?500/)
    expect(diff).not.toHaveClass('text-danger')
    expect(screen.queryByText(/Revisá si falta anotar/)).toBeNull()
  })

  it('pasado el margen marca la diferencia', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    expect(screen.getByText(/Te faltan/)).toHaveClass('text-danger')
  })

  it('dice cuánto sobra', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '3')
    expect(screen.getByText(/Te sobran \$\s?10\.000/)).toBeInTheDocument()
  })

  it('dice que cuadra y no sugiere nada', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    await user.type(quantityInput('$10.000'), '1')
    expect(screen.getByText('Cuadra justo')).toBeInTheDocument()
    expect(screen.queryByText(/Revisá si falta anotar/)).toBeNull()
  })

  it('«Borrar conteo» deja la grilla vacía', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    await user.click(screen.getByRole('button', { name: 'Borrar conteo' }))
    expect(quantityInput('$20.000').value).toBe('')
    expect(screen.queryByText(/Te faltan/)).toBeNull()
  })

  it('en modo monto avisa si no es múltiplo y no compara', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: 'Por monto' }))
    await user.type(quantityInput('$20.000'), '25000')
    expect(screen.getByText(/Debe ser múltiplo de \$20\.000/)).toBeInTheDocument()
    expect(screen.queryByText(/Te sobran|Te faltan|Cuadra/)).toBeNull()
  })

  it('sin el esperado todavía, cuenta pero no compara', async () => {
    const user = userEvent.setup()
    render(<BillCounterModal shiftId="turno-1" expectedCash={null} onClose={vi.fn()} />)
    await user.type(quantityInput('$20.000'), '2')
    expect(screen.queryByText(/Tiene que haber/)).toBeNull()
    expect(screen.getByText(/Total contado en caja/)).toBeInTheDocument()
  })

  it('Cerrar llama onClose', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<BillCounterModal shiftId="turno-1" expectedCash={0} onClose={onClose} />)
    await user.click(screen.getByText('Cerrar', { selector: 'button' }))
    expect(onClose).toHaveBeenCalled()
  })

  describe('borrador del turno', () => {
    it('al cerrar y volver a abrir retoma lo contado', async () => {
      const user = userEvent.setup()
      const first = render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
      await user.type(quantityInput('$20.000'), '2')
      expect(screen.getByText(/Guardado a las/)).toBeInTheDocument()
      first.unmount()

      render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
      expect(quantityInput('$20.000').value).toBe('2')
      expect(screen.getByText(/Te faltan/)).toBeInTheDocument()
      expect(screen.getByText(/Guardado a las/)).toBeInTheDocument()
    })

    it('si la caja cambió, compara lo guardado con lo que hay que tener ahora', async () => {
      const user = userEvent.setup()
      const first = render(<BillCounterModal shiftId="turno-1" expectedCash={40000} onClose={vi.fn()} />)
      await user.type(quantityInput('$20.000'), '2')
      expect(screen.getByText('Cuadra justo')).toBeInTheDocument()
      first.unmount()

      render(<BillCounterModal shiftId="turno-1" expectedCash={46000} onClose={vi.fn()} />)
      expect(screen.getByText(/Te faltan \$\s?6\.000/)).toBeInTheDocument()
    })

    it('«Borrar conteo» también borra el borrador', async () => {
      const user = userEvent.setup()
      const first = render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
      await user.type(quantityInput('$20.000'), '2')
      await user.click(screen.getByRole('button', { name: 'Borrar conteo' }))
      expect(screen.queryByText(/Guardado a las/)).toBeNull()
      first.unmount()

      render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
      expect(quantityInput('$20.000').value).toBe('')
    })

    it('un turno nuevo no hereda el borrador del anterior', async () => {
      const user = userEvent.setup()
      const first = render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
      await user.type(quantityInput('$20.000'), '2')
      first.unmount()

      render(<BillCounterModal shiftId="turno-2" expectedCash={50000} onClose={vi.fn()} />)
      expect(quantityInput('$20.000').value).toBe('')
      expect(localStorage.getItem('bill-counter-draft:turno-1')).toBeNull()
    })

    it('un borrador ilegible se descarta', () => {
      localStorage.setItem('bill-counter-draft:turno-1', '{no es json')
      render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
      expect(quantityInput('$20.000').value).toBe('')
      expect(localStorage.getItem('bill-counter-draft:turno-1')).toBeNull()
    })

    it('avisa si lo guardado tiene más de una hora', () => {
      const old = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
      localStorage.setItem('bill-counter-draft:turno-1', JSON.stringify({
        savedAt: old,
        rows: [{ denomination: 20000, quantity: '2', total: '' }],
      }))
      render(<BillCounterModal shiftId="turno-1" expectedCash={50000} onClose={vi.fn()} />)
      expect(screen.getByText(/hace más de 1 hora/)).toBeInTheDocument()
    })
  })
})
