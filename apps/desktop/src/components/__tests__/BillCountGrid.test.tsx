import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BillCountGrid from '../BillCountGrid'
import { billRowsCountedTotal, billRowsToLines, emptyBillRows, updateBillRows } from '../../lib/billCountUi'

function renderGrid(columns?: 1 | 2) {
  return render(
    <BillCountGrid
      rows={emptyBillRows()}
      onUpdate={vi.fn()}
      countedTotal={0}
      columns={columns}
    />,
  )
}

describe('BillCountGrid — columnas de denominaciones', () => {
  it('queda en una columna si no se pide otra cosa', () => {
    const { container } = renderGrid()
    const grid = container.querySelector('[data-bill-columns="1"]')
    expect(grid).not.toBeNull()
    expect(grid).toHaveClass('grid-cols-1')
    expect(grid).not.toHaveClass('grid-cols-2')
  })

  it('reparte las denominaciones en dos columnas al abrirlo así', () => {
    const { container } = renderGrid(2)
    const grid = container.querySelector('[data-bill-columns="2"]')
    expect(grid).not.toBeNull()
    expect(grid).toHaveClass('grid-cols-2')
    expect(grid).not.toHaveClass('grid-cols-1')
  })
})

describe('BillCountGrid — cantidad y monto unidos', () => {
  function Counter() {
    const [rows, setRows] = useState(emptyBillRows)
    return (
      <>
        <BillCountGrid
          rows={rows}
          onUpdate={(denomination, field, value) => setRows(prev => updateBillRows(prev, denomination, field, value))}
          countedTotal={billRowsCountedTotal(rows)}
        />
        <output>{JSON.stringify(billRowsToLines(rows))}</output>
      </>
    )
  }
  const quantity = (bill: string) => screen.getByLabelText(`Cantidad de billetes de ${bill}`)
  const amount = (bill: string) => screen.getByLabelText(`Monto en billetes de ${bill}`)

  it('escribir la cantidad completa el monto, y al revés', async () => {
    const user = userEvent.setup()
    render(<Counter />)
    await user.type(quantity('$10.000'), '10')
    expect(amount('$10.000')).toHaveValue('100.000')
    await user.type(amount('$2.000'), '6000')
    expect(quantity('$2.000')).toHaveValue('3')
    expect(screen.getByText('$106.000')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('[{"denomination":10000,"quantity":10},{"denomination":2000,"quantity":3}]')

    // Corregir uno reemplaza: no se suman entre sí.
    await user.clear(quantity('$10.000'))
    expect(amount('$10.000')).toHaveValue('')
    await user.type(quantity('$10.000'), '2')
    expect(screen.getByText('$26.000')).toBeInTheDocument()
  })

  it('suma mientras se escribe y Enter la resuelve y pasa al billete siguiente', async () => {
    const user = userEvent.setup()
    render(<Counter />)
    await user.type(quantity('$1.000'), '10+2')
    expect(quantity('$1.000')).toHaveValue('10+2')
    expect(amount('$1.000')).toHaveValue('12.000')
    await user.keyboard('{Enter}')
    expect(quantity('$1.000')).toHaveValue('12')
    expect(quantity('$500')).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(quantity('$1.000')).toHaveFocus()
  })

  it('un monto que no es múltiplo avisa y no inventa una cantidad', async () => {
    const user = userEvent.setup()
    render(<Counter />)
    await user.type(amount('$20.000'), '25000')
    expect(screen.getByText('Debe ser múltiplo de $20.000')).toBeInTheDocument()
    expect(quantity('$20.000')).toHaveValue('')
    expect(screen.getByRole('status')).toHaveTextContent('[]')
  })
})
