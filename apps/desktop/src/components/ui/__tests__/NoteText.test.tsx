import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NoteText } from '../NoteText'

describe('NoteText', () => {
  afterEach(() => vi.restoreAllMocks())

  it('si entra, es texto común y no se toca', () => {
    render(<NoteText text="barra" />)
    expect(screen.getByRole('button', { name: 'barra' })).toBeDisabled()
  })

  it('si se corta, al tocarla muestra el texto entero y se cierra con Escape o tocando afuera', async () => {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(500)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
    const user = userEvent.setup()
    const text = 'una nota larguísima '.repeat(15).trim()
    render(<NoteText text={text} />)
    const trigger = screen.getByRole('button', { name: /Ver la nota entera/ })
    await user.click(trigger)
    expect(screen.getByRole('dialog', { name: 'Nota' })).toHaveTextContent(text)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Nota' })).not.toBeInTheDocument()
    await user.click(trigger)
    await user.click(document.querySelector('.fixed.inset-0')!)
    expect(screen.queryByRole('dialog', { name: 'Nota' })).not.toBeInTheDocument()
  })
})
