import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import StoreManagementScreen from '../StoreManagementScreen'

describe('StoreManagementScreen', () => {
  beforeEach(() => {
    window.hw = {
      getStores: vi.fn().mockResolvedValue({
        ok: true,
        data: [{ id: 's1', name: 'Local Centro', address: null, archivedAt: null }],
      }),
      getCashMargin: vi.fn().mockResolvedValue({ ok: true, data: { margin: 1000, updatedBy: null, updatedAt: null } }),
      setCashMargin: vi.fn().mockResolvedValue({ ok: true, data: { margin: 2000, updatedBy: null, updatedAt: null } }),
      createStore: vi.fn(),
    } as unknown as typeof window.hw
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('al crear sin nombre lleva al campo y lo explica', async () => {
    const user = userEvent.setup()
    render(<StoreManagementScreen onBack={() => {}} />)
    await user.click(await screen.findByRole('button', { name: '+ Nuevo' }))

    await user.click(screen.getByRole('button', { name: 'Crear local' }))

    const nombre = screen.getByLabelText('Nombre del local *')
    expect(nombre).toHaveFocus()
    expect(nombre).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('El nombre del local es obligatorio.')).toBeInTheDocument()
    expect(window.hw.createStore).not.toHaveBeenCalled()
  })

  it('el margen se cambia desde su recuadro', async () => {
    const user = userEvent.setup()
    render(<StoreManagementScreen onBack={() => {}} />)
    const recuadro = await screen.findByTestId('cash-margin')

    await user.click(within(recuadro).getByRole('button', { name: 'Cambiar' }))
    const campo = within(recuadro).getByLabelText('Margen de la caja')
    await user.clear(campo)
    await user.type(campo, '2000')
    await user.click(within(recuadro).getByRole('button', { name: 'Guardar' }))

    expect(window.hw.setCashMargin).toHaveBeenCalledWith({ margin: 2000 })
    expect(await within(recuadro).findByText(/2\.000/)).toBeInTheDocument()
  })
})
