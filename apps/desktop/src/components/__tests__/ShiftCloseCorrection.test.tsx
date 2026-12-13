import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import ShiftCloseCorrection from '../ShiftCloseCorrection'

describe('ShiftCloseCorrection', () => {
  it('cerrado no muestra campos', () => {
    render(<ShiftCloseCorrection open={false} cashLeft={1500} withdrawn={null} onSubmit={vi.fn()} onDone={vi.fn()} />)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('abierto muestra los dos montos y el motivo', () => {
    render(<ShiftCloseCorrection open cashLeft={1500} withdrawn={null} onSubmit={vi.fn()} onDone={vi.fn()} />)
    expect(screen.getByRole('textbox', { name: /quedó en la caja/i })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /se retiró/i })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: /motivo/i })).toBeInTheDocument()
  })
})
