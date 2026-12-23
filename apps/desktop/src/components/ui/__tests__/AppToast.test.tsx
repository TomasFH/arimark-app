import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppToastHost, showAppToast, TOAST_DURATION_MS, TOAST_EXIT_MS } from '../AppToast'

const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
const show = (message: string, tone?: 'success' | 'warning' | 'danger') => act(() => { showAppToast(message, tone) })

describe('AppToast', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('sale solo al terminar el tiempo de su tono', () => {
    render(<AppToastHost />)
    show('Gasto guardado')
    show('Gasto anulado', 'warning')
    advance(TOAST_DURATION_MS.success)
    advance(TOAST_EXIT_MS)
    expect(screen.queryByText('Gasto guardado')).not.toBeInTheDocument()
    expect(screen.getByText('Gasto anulado')).toBeInTheDocument()
    advance(TOAST_DURATION_MS.warning - TOAST_DURATION_MS.success)
    advance(TOAST_EXIT_MS)
    expect(screen.queryByText('Gasto anulado')).not.toBeInTheDocument()
  })

  it('con el mouse encima se pausa y después sigue desde donde estaba', () => {
    render(<AppToastHost />)
    show('Venta confirmada')
    advance(3000)
    fireEvent.mouseEnter(screen.getByTestId('toast-stack'))
    expect(screen.getByTestId('toast-bar').style.animationPlayState).toBe('paused')
    advance(60_000)
    expect(screen.getByText('Venta confirmada')).toBeInTheDocument()
    fireEvent.mouseLeave(screen.getByTestId('toast-stack'))
    advance(TOAST_DURATION_MS.success - 3000 - 1)
    advance(TOAST_EXIT_MS)
    expect(screen.getByText('Venta confirmada')).toBeInTheDocument()
    advance(1)
    advance(TOAST_EXIT_MS)
    expect(screen.queryByText('Venta confirmada')).not.toBeInTheDocument()
  })

  it('la cruz lo cierra y no deja temporizadores sueltos', () => {
    render(<AppToastHost />)
    show('Pedido creado')
    const close = screen.getByRole('button', { name: 'Cerrar aviso' })
    fireEvent.click(close)
    fireEvent.click(close)
    advance(TOAST_EXIT_MS)
    expect(screen.queryByText('Pedido creado')).not.toBeInTheDocument()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cerrar uno bajo el mouse no deja a los demás pausados', () => {
    render(<AppToastHost />)
    show('Uno')
    show('Dos')
    fireEvent.mouseEnter(screen.getByTestId('toast-stack'))
    fireEvent.click(screen.getAllByRole('button', { name: 'Cerrar aviso' })[0]!)
    advance(TOAST_EXIT_MS)
    advance(TOAST_DURATION_MS.success)
    advance(TOAST_EXIT_MS)
    expect(screen.queryByText('Dos')).not.toBeInTheDocument()
  })

  it('apila como mucho 3 y saca el más viejo, con el nuevo abajo', () => {
    render(<AppToastHost />)
    show('Uno')
    show('Dos')
    show('Tres')
    show('Cuatro')
    expect(screen.getAllByRole('status').map(el => el.textContent)).toEqual(['Dos', 'Tres', 'Cuatro'])
  })

  it('con «Deshacer»: tocarlo no vence; el tiempo, la cruz o quedar desplazado vencen una vez', () => {
    render(<AppToastHost />)
    const undo = vi.fn()
    const expired = vi.fn()
    const withUndo = () => act(() => { showAppToast('Envío cancelado', 'warning', { action: { label: 'Deshacer', onClick: undo }, onExpire: expired }) })
    withUndo()
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }))
    advance(TOAST_DURATION_MS.warning + TOAST_EXIT_MS)
    expect(undo).toHaveBeenCalledTimes(1)
    expect(expired).not.toHaveBeenCalled()

    withUndo()
    advance(TOAST_DURATION_MS.warning)
    expect(expired).toHaveBeenCalledTimes(1)
    advance(TOAST_EXIT_MS)
    expect(expired).toHaveBeenCalledTimes(1)

    withUndo()
    show('Uno')
    show('Dos')
    show('Tres')
    expect(expired).toHaveBeenCalledTimes(2)
    expect(undo).toHaveBeenCalledTimes(1)
  })

  it('el rojo se anuncia como alerta', () => {
    render(<AppToastHost />)
    show('No se pudo', 'danger')
    expect(screen.getByRole('alert')).toHaveAttribute('data-tone', 'danger')
  })
})
