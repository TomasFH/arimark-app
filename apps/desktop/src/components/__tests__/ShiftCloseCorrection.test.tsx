import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ShiftCloseCorrection from '../ShiftCloseCorrection'

const base = { shiftTitle: 'Lunes 22/12 · Mañana', cashLeft: 1500, withdrawn: null }

describe('ShiftCloseCorrection', () => {
  it('cerrado no muestra nada', () => {
    render(<ShiftCloseCorrection {...base} open={false} onSubmit={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('abre una ventana con el turno, los dos montos y el motivo', () => {
    render(<ShiftCloseCorrection {...base} open onSubmit={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('Lunes 22/12 · Mañana')
    expect(screen.getByRole('textbox', { name: /quedó en la caja/i })).toHaveValue('1.500')
    expect(screen.getByRole('textbox', { name: /se retiró/i })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /motivo/i })).toBeInTheDocument()
  })

  it('al guardar bien se cierra; si falla queda abierta con el error', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error('Sin conexión.')).mockResolvedValue(undefined)
    render(<ShiftCloseCorrection {...base} open onSubmit={onSubmit} onClose={onClose} />)

    await user.type(screen.getByRole('textbox', { name: /motivo/i }), 'se contó mal')
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('Sin conexión.')).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(onSubmit).toHaveBeenLastCalledWith({ cashLeft: 1500 }, 'se contó mal')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
