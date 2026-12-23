import { describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { Modal } from '../../components/ui'
import { useEscapeBack } from '../useEscapeBack'

function Screen({ onBack, modal = false, locked = false }: { onBack: () => void; modal?: boolean; locked?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(modal)
  useEscapeBack(ref, onBack)
  return (
    <div>
      <button ref={ref} onClick={onBack}>Volver</button>
      <input aria-label="Buscar" />
      <Modal open={open} onClose={() => setOpen(false)} closeOnEscape={!locked} title="Ventana">hola</Modal>
    </div>
  )
}

describe('useEscapeBack', () => {
  it('Escape vuelve, igual que el botón', async () => {
    const onBack = vi.fn()
    render(<Screen onBack={onBack} />)
    await userEvent.keyboard('{Escape}')
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('con una ventana abierta la cierra y no vuelve; el siguiente sí', async () => {
    const onBack = vi.fn()
    render(<Screen onBack={onBack} modal />)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onBack).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('una ventana que no se cierra con Escape tampoco deja volver', async () => {
    const onBack = vi.fn()
    render(<Screen onBack={onBack} modal locked />)
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(onBack).not.toHaveBeenCalled()
  })

  it('escribiendo, el primer Escape sale del campo; vacío, vuelve directo', async () => {
    const onBack = vi.fn()
    render(<Screen onBack={onBack} />)
    const field = screen.getByLabelText('Buscar')
    await userEvent.type(field, 'oso')
    await userEvent.keyboard('{Escape}')
    expect(onBack).not.toHaveBeenCalled()
    expect(field).not.toHaveFocus()
    expect(field).toHaveValue('oso')
    await userEvent.keyboard('{Escape}')
    expect(onBack).toHaveBeenCalledTimes(1)
    await userEvent.clear(field)
    await userEvent.keyboard('{Escape}')
    expect(onBack).toHaveBeenCalledTimes(2)
  })

  it('una pantalla escondida no reacciona', async () => {
    const onBack = vi.fn()
    render(<div aria-hidden="true"><Screen onBack={onBack} /></div>)
    await userEvent.keyboard('{Escape}')
    expect(onBack).not.toHaveBeenCalled()
  })
})
