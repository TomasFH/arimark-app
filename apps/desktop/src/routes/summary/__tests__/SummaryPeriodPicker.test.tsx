import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { SummaryPeriodPick } from '@carniceria/shared'
import { SummaryPeriodPicker } from '../SummaryPeriodPicker'

// Martes 8 de diciembre de 2026, a la tarde en Argentina.
const NOW = new Date('2026-12-08T15:00:00.000-03:00')

function setup(pick: SummaryPeriodPick = { kind: 'week', offset: 0 }) {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(<SummaryPeriodPicker pick={pick} onChange={onChange} caption="07/12 al 13/12" />)
  return { onChange, user }
}

async function openCalendar(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
  await user.click(screen.getByRole('button', { name: /elegir en el calendario/i }))
  return screen.getByRole('dialog', { name: 'Elegir período' })
}

function day(dialog: HTMLElement, label: RegExp): HTMLElement {
  return within(dialog).getByRole('button', { name: label })
}

/** Mueve el mouse de una casilla a otra, como el navegador (con el dato de adónde va). */
function slide(from: HTMLElement, to: HTMLElement): void {
  fireEvent.mouseOut(from, { relatedTarget: to })
  fireEvent.mouseOver(to, { relatedTarget: from })
}

/** Días pintados, como «d mes». */
function painted(dialog: HTMLElement): string[] {
  return within(dialog).getAllByRole('gridcell')
    .filter(cell => cell.dataset.range != null)
    .map(cell => {
      const label = cell.querySelector('button')?.getAttribute('aria-label') ?? ''
      return label.replace(/^\S+ (\d+) de (\S+) de \d+.*$/, '$1 $2')
    })
}

describe('SummaryPeriodPicker', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('arranca en Semana, en diciembre, con hoy marcado y esta semana pintada', async () => {
    const { user } = setup()
    const dialog = await openCalendar(user)
    expect(within(dialog).getByRole('radio', { name: 'Semana' })).toHaveAttribute('aria-checked', 'true')
    expect(within(dialog).getByText('Diciembre 2026')).toBeInTheDocument()
    expect(day(dialog, /^martes 8 de diciembre/)).toHaveAttribute('aria-current', 'date')
    expect(painted(dialog)).toEqual([
      '7 diciembre', '8 diciembre', '9 diciembre', '10 diciembre', '11 diciembre', '12 diciembre', '13 diciembre',
    ])
    expect(within(dialog).getByRole('button', { name: 'Mes siguiente' })).toBeDisabled()
  })

  it('pasar el mouse por un día pinta su semana y no parpadea al pasar al siguiente', async () => {
    const { user } = setup()
    const dialog = await openCalendar(user)
    await user.hover(day(dialog, /^jueves 3 de diciembre/))
    expect(painted(dialog)).toEqual([
      '30 noviembre', '1 diciembre', '2 diciembre', '3 diciembre', '4 diciembre', '5 diciembre', '6 diciembre',
    ])
    expect(within(dialog).getByText('Semana pasada · 30/11 al 06/12')).toBeInTheDocument()
    // De un día al de al lado: se pinta la semana nueva sin pasar por «nada pintado».
    slide(day(dialog, /^jueves 3 de diciembre/), day(dialog, /^lunes 7 de diciembre/))
    expect(painted(dialog)[0]).toBe('7 diciembre')
    expect(within(dialog).getByText('Esta semana · 07/12 al 13/12')).toBeInTheDocument()
    // Un día que no pasó no borra lo pintado.
    slide(day(dialog, /^lunes 7 de diciembre/), day(dialog, /^miércoles 9 de diciembre/))
    expect(painted(dialog)[0]).toBe('7 diciembre')
    expect(within(dialog).getByText('Esta semana · 07/12 al 13/12')).toBeInTheDocument()
    // Al salir del calendario vuelve lo elegido.
    await user.unhover(within(dialog).getByRole('grid'))
    expect(within(dialog).getAllByRole('gridcell').find(cell => cell.dataset.range != null)?.dataset.range).toBe('selected')
  })

  it('tocar un día elige su semana, su día o su mes', async () => {
    const { onChange, user } = setup()
    let dialog = await openCalendar(user)
    await user.click(day(dialog, /^jueves 3 de diciembre/))
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'week', offset: -1 })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    dialog = await openCalendar(user)
    await user.click(within(dialog).getByRole('radio', { name: 'Mes' }))
    await user.hover(day(dialog, /^jueves 3 de diciembre/))
    expect(painted(dialog)).toHaveLength(31)
    expect(within(dialog).getByText('Diciembre · 01/12 al 31/12')).toBeInTheDocument()
    // El 30/11 se ve en gris en diciembre: elige noviembre entero.
    await user.click(day(dialog, /^lunes 30 de noviembre/))
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'month', offset: -1 })

    dialog = await openCalendar(user)
    await user.click(within(dialog).getByRole('radio', { name: 'Día' }))
    await user.click(day(dialog, /^lunes 30 de noviembre/))
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'day', offset: -8 })
  })

  it('los días que no pasaron no se eligen', async () => {
    const { onChange, user } = setup()
    const dialog = await openCalendar(user)
    const tomorrow = day(dialog, /^miércoles 9 de diciembre de 2026, todavía no pasó/)
    expect(tomorrow).toHaveAttribute('aria-disabled', 'true')
    await user.click(tomorrow)
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('con el teclado: flechas para moverse, Enter para elegir y Escape para cerrar', async () => {
    const { onChange, user } = setup()
    const dialog = await openCalendar(user)
    expect(day(dialog, /^martes 8 de diciembre/)).toHaveFocus()
    await user.keyboard('{ArrowRight}')
    // No se pasa de hoy.
    expect(day(dialog, /^martes 8 de diciembre/)).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(day(dialog, /^martes 1 de diciembre/)).toHaveFocus()
    expect(painted(dialog)[0]).toBe('30 noviembre')
    await user.keyboard('{ArrowLeft}')
    // Cruzar al mes anterior cambia el calendario.
    expect(within(dialog).getByText('Noviembre 2026')).toBeInTheDocument()
    expect(day(dialog, /^lunes 30 de noviembre/)).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onChange).toHaveBeenLastCalledWith({ kind: 'week', offset: -1 })

    await openCalendar(user)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /elegir en el calendario/i })).toHaveFocus()
  })

  it('abre en el mes de lo que se está viendo y se puede ir para atrás', async () => {
    const { user } = setup({ kind: 'month', offset: -1 })
    const dialog = await openCalendar(user)
    expect(within(dialog).getByText('Noviembre 2026')).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: 'Mes' })).toHaveAttribute('aria-checked', 'true')
    expect(painted(dialog)).toHaveLength(30)
    await user.click(within(dialog).getByRole('button', { name: 'Mes anterior' }))
    expect(within(dialog).getByText('Octubre 2026')).toBeInTheDocument()
  })
})
