import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import PaymentModal from '../PaymentModal'

const RULE = { minAmount: 60000, percent: 10 }

function open(props: Partial<Parameters<typeof PaymentModal>[0]> = {}) {
  const onConfirm = vi.fn()
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(
    <PaymentModal itemTotal={300000} cashDiscountRule={RULE} initialSplit onConfirm={onConfirm} onClose={onClose} {...props} />,
  )
  return { user, onConfirm, onClose }
}

const amounts = () => screen.getAllByPlaceholderText('0')
const manual = () => screen.getByRole('checkbox', { name: 'Descuento en esta venta' })
const grayLine = () => screen.queryByText(/de descuento desde/)
const warning = () => screen.queryByRole('dialog', { name: '¿Cobrar con 10% de descuento?' })
/** Lo que se lee, con un espacio común en lugar del que separa el $. */
const textOf = (element: Element | null) => (element?.textContent ?? '').replace(/\s+/g, ' ')

describe('PaymentModal — línea del descuento en cobro dividido', () => {
  it('dice desde cuánto efectivo sale solo, y no «Si cobrás con efectivo»', async () => {
    const { user } = open()
    expect(textOf(grayLine())).toBe('10% de descuento desde $ 54.000 en efectivo')
    expect(screen.queryByText(/Si cobrás con efectivo/)).not.toBeInTheDocument()

    await user.type(amounts()[0], '53999')
    expect(grayLine()).toBeInTheDocument()
    expect(screen.queryByText(/es solo sobre lo que se paga en efectivo/)).not.toBeInTheDocument()
  })

  it('justo en el mínimo pasa al texto verde y cobra $294.000', async () => {
    const { user, onConfirm } = open()
    await user.type(amounts()[0], '54000')
    expect(grayLine()).not.toBeInTheDocument()
    expect(screen.getByText(/Desc\. efectivo: 10%/)).toHaveClass('text-success-ink')

    await user.type(amounts()[1], '240000')
    await user.click(screen.getByRole('button', { name: /Confirmar cobro/ }))
    expect(onConfirm.mock.calls[0]).toEqual([
      [{ paymentMethod: 'cash', amount: 54000 }, { paymentMethod: 'debit', amount: 240000 }],
      undefined,
      10,
    ])
  })

  it.each([
    ['la venta no llega al mínimo', { itemTotal: 59999 }],
    ['la seña fue digital', { depositAmount: 20000, depositDigitalAmount: 20000 }],
    ['queda por cobrar menos que ese efectivo', { itemTotal: 100000, depositAmount: 50000 }],
    ['no hay descuento cargado', { cashDiscountRule: { minAmount: 60000, percent: 0 } }],
  ])('no aparece si %s', (_case, props) => {
    open(props)
    expect(grayLine()).not.toBeInTheDocument()
    expect(screen.queryByText(/Si cobrás con efectivo/)).not.toBeInTheDocument()
  })

  it('en «Cobrar venta» sigue el texto de siempre', () => {
    open({ initialSplit: false })
    expect(screen.getByText(/Si cobrás con efectivo: 10%/)).toBeInTheDocument()
    expect(grayLine()).not.toBeInTheDocument()
  })

  it('no aparece con recargo', async () => {
    const { user } = open()
    await user.click(screen.getByRole('checkbox', { name: /Recargo/ }))
    expect(grayLine()).not.toBeInTheDocument()
  })
})

describe('PaymentModal — aviso del descuento a mano en cobro dividido', () => {
  it('muestra cómo quedaría y recién descuenta con «Con descuento»', async () => {
    const { user, onConfirm } = open()
    await user.type(amounts()[0], '53500')
    await user.click(manual())

    const dialog = warning()!
    expect(manual()).not.toBeChecked()
    expect(within(dialog).getAllByRole('button').map(textOf)).toEqual([
      '?',
      '',
      'Sin descuento$ 300.000',
      'Con descuento$ 270.000$ 30.000 menos',
    ])
    expect(textOf(dialog)).toContain('O pedile $ 500 más en efectivo: el total queda en $ 294.000')

    await user.click(within(dialog).getByRole('button', { name: /^Con descuento/ }))
    expect(warning()).not.toBeInTheDocument()
    expect(manual()).toBeChecked()
    const line = screen.getByText('toda la venta, también lo digital').closest('p')
    expect(line).toHaveClass('text-danger-ink')
    expect(textOf(line)).toContain('A cobrar $ 270.000')

    // Los importes son los mismos que antes de este aviso.
    await user.type(amounts()[1], '216500')
    await user.click(screen.getByRole('button', { name: /Confirmar cobro/ }))
    expect(onConfirm.mock.calls[0]).toEqual([
      [{ paymentMethod: 'cash', amount: 53500 }, { paymentMethod: 'debit', amount: 216500 }],
      undefined,
      10,
      true,
    ])
  })

  it('sin efectivo cargado dice cuánto hace falta en total', async () => {
    const { user } = open()
    await user.click(manual())
    expect(textOf(warning())).toContain('O pedile que pague $ 54.000 en efectivo: el total queda en $ 294.000')
  })

  it('si no se puede alcanzar, no promete que salga solo', async () => {
    const { user } = open({ itemTotal: 50000 })
    await user.type(amounts()[0], '48000')
    await user.click(manual())
    expect(textOf(warning())).not.toContain('O pedile')
    expect(textOf(warning())).toContain('Con descuento$ 45.000$ 5.000 menos')
  })

  it.each([/^Sin descuento/, 'Cerrar'])('«%s» no aplica y deja el cobro abierto', async name => {
    const { user, onClose } = open()
    await user.click(manual())
    await user.click(within(warning()!).getByRole('button', { name }))
    expect(warning()).not.toBeInTheDocument()
    expect(manual()).not.toBeChecked()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Esc no aplica y sigue en cobro dividido', async () => {
    const { user, onClose } = open()
    await user.click(manual())
    await user.keyboard('{Escape}')
    expect(warning()).not.toBeInTheDocument()
    expect(manual()).not.toBeChecked()
    expect(screen.getByRole('heading', { name: 'Cobro dividido' })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Enter y las teclas F no aplican ni confirman el cobro de atrás', async () => {
    const { user, onConfirm } = open()
    await user.type(amounts()[1], '300000')
    await user.click(manual())
    await user.keyboard('{Enter}{F1}')
    fireEvent.keyDown(document.body, { key: 'Enter' })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(warning()).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Cobro dividido' })).toBeInTheDocument()

    await user.click(within(warning()!).getByRole('button', { name: /^Sin descuento/ }))
    expect(manual()).not.toBeChecked()
  })

  it('no vuelve a preguntar si después cambian el % o los montos', async () => {
    const { user } = open()
    await user.click(manual())
    await user.click(screen.getByRole('button', { name: /^Con descuento/ }))
    const percent = screen.getByLabelText('Descuento de esta venta')
    await user.clear(percent)
    await user.type(percent, '5')
    await user.type(amounts()[0], '1000')
    expect(warning()).not.toBeInTheDocument()
    expect(textOf(screen.getByText('toda la venta, también lo digital').closest('p'))).toContain('A cobrar $ 285.000')
  })

  it('en otros modos no pregunta, y al pasar a dividido queda la línea', async () => {
    const { user } = open({ initialSplit: false, initialMethod: 'debit' })
    await user.click(manual())
    expect(warning()).not.toBeInTheDocument()
    expect(manual()).toBeChecked()

    await user.keyboard('{F5}')
    expect(warning()).not.toBeInTheDocument()
    expect(screen.getByText('toda la venta, también lo digital')).toBeInTheDocument()
  })

  it('si el efectivo cubre todo, la línea no habla de lo digital', async () => {
    const { user } = open({ itemTotal: 50000 })
    await user.click(manual())
    await user.click(screen.getByRole('button', { name: /^Con descuento/ }))
    await user.type(amounts()[0], '45000')
    expect(screen.queryByText('toda la venta, también lo digital')).not.toBeInTheDocument()
    expect(screen.getByText(/Descuento: 10%/)).toHaveClass('text-success-ink')
  })
})

describe('PaymentModal — «?» del aviso: por qué cambia el precio', () => {
  const why = () => screen.queryByRole('dialog', { name: '¿Por qué cambia el precio?' })
  async function openWhy(props: Parameters<typeof open>[0], cash?: string) {
    const all = open(props)
    if (cash) await all.user.type(amounts()[0], cash)
    await all.user.click(manual())
    await all.user.click(screen.getByRole('button', { name: '¿Por qué cambia el precio?' }))
    return all
  }
  const table = () => within(why()!).getAllByRole('row').map(row => [...row.children].map(textOf))

  it('compara las tres opciones de la pregunta, con los números de la venta', async () => {
    await openWhy({}, '53500')
    expect(textOf(why())).toContain('El descuento es para quien paga en efectivo, desde $ 54.000. Faltan $ 500.')
    expect(textOf(why())).toContain('Con descuento: 10% de toda la venta, también lo digital.')
    expect(textOf(why())).toContain('Con $ 54.000 en efectivo: 10% de $ 60.000, lo que cubre ese efectivo.')
    expect(table()).toEqual([
      ['', 'Sin descuento', 'Con descuento', '$ 54.000 en efectivo'],
      ['Compra', '$ 300.000', '$ 300.000', '$ 300.000'],
      ['Descuento', '—', '−$ 30.000', '−$ 6.000'],
      ['A cobrar', '$ 300.000', '$ 270.000', '$ 294.000'],
      ['Efectivo', '$ 53.500', '$ 53.500', '$ 54.000'],
      ['Digital', '$ 246.500', '$ 216.500', '$ 240.000'],
    ])
  })

  it('con seña la muestra, y sin efectivo no reparte el cobro', async () => {
    await openWhy({ depositAmount: 20000 })
    expect(textOf(why())).toContain('Todavía no hay efectivo cargado.')
    expect(table().slice(1)).toEqual([
      ['Compra', '$ 300.000', '$ 300.000', '$ 300.000'],
      ['Descuento', '—', '−$ 30.000', '−$ 6.000'],
      ['Seña', '−$ 20.000', '−$ 20.000', '−$ 20.000'],
      ['A cobrar', '$ 280.000', '$ 250.000', '$ 274.000'],
    ])
  })

  it.each([
    ['la venta no llega', { itemTotal: 50000 }, 'Esta es de $ 50.000: no llega.'],
    ['la seña fue digital', { depositAmount: 20000, depositDigitalAmount: 20000 }, 'la seña no fue en efectivo.'],
    ['la seña deja poco por cobrar', { itemTotal: 100000, depositAmount: 50000 }, 'con la seña, queda poco por cobrar.'],
  ])('explica por qué no sale solo: %s', async (_case, props, text) => {
    await openWhy(props)
    expect(textOf(why())).toContain(text)
    expect(table()[0]).toEqual(['', 'Sin descuento', 'Con descuento'])
  })

  it('Esc y «Volver» vuelven a la pregunta sin aplicar nada, y Enter no hace nada', async () => {
    const { user, onConfirm, onClose } = await openWhy({})
    await user.keyboard('{Enter}')
    expect(why()).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(why()).not.toBeInTheDocument()
    expect(warning()).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '¿Por qué cambia el precio?' }))
    await user.click(within(why()!).getByRole('button', { name: 'Volver' }))
    expect(warning()).toBeInTheDocument()
    expect(manual()).not.toBeChecked()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })
})
