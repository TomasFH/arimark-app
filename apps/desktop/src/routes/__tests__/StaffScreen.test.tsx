import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import StaffScreen from '../StaffScreen'

describe('StaffScreen — acceso celular del carnicero', () => {
  beforeEach(() => {
    window.hw = {
      listCashiers: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      listEmployees: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          {
            id: 'emp-1',
            name: 'Carnicero Uno',
            weeklyWage: 100000,
            active: true,
            createdAt: '2026-09-01T00:00:00.000Z',
            kind: 'butcher',
            homeStoreId: null,
            firebaseUid: null,
          },
          {
            id: 'emp-2',
            name: 'Carnicero Con Acceso',
            weeklyWage: 100000,
            active: true,
            createdAt: '2026-09-01T00:00:00.000Z',
            kind: 'butcher',
            homeStoreId: null,
            firebaseUid: 'uid-abc',
          },
        ],
      }),
      getStores: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      listButcherLoginEmails: vi.fn().mockResolvedValue({
        ok: true,
        data: [{ uid: 'uid-abc', email: 'carnicero@negocio.com' }],
      }),
      listVales: vi.fn().mockResolvedValue({ ok: true, data: [] }),
      grantButcherAccess: vi.fn(),
      revokeButcherAccess: vi.fn(),
    } as unknown as typeof window.hw
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('en la ficha del carnicero no ofrece dar acceso al celular; revocar solo si ya lo tiene', async () => {
    const user = userEvent.setup()
    render(<StaffScreen onBack={() => {}} />)

    expect(await screen.findByText('Carnicero Uno')).toBeInTheDocument()
    expect(screen.getByText('Elegí un empleado de la lista')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Carnicero Uno/ }))
    expect(await screen.findByRole('button', { name: 'Eliminar' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dar acceso al celular' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Revocar acceso' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Carnicero Con Acceso/ }))
    expect(await screen.findByRole('button', { name: 'Revocar acceso' })).toBeInTheDocument()
    expect(screen.getAllByTitle('carnicero@negocio.com').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Dar acceso al celular' })).not.toBeInTheDocument()
  })

  it('el buscador filtra la lista por nombre', async () => {
    const user = userEvent.setup()
    render(<StaffScreen onBack={() => {}} />)
    await screen.findByText('Carnicero Uno')

    await user.type(screen.getByRole('searchbox', { name: 'Buscar empleado' }), 'acceso')

    expect(screen.queryByText('Carnicero Uno')).not.toBeInTheDocument()
    expect(screen.getByText('Carnicero Con Acceso')).toBeInTheDocument()
  })

  it('el filtro por local suma a los que trabajan en todos y avisa si lo buscado es de otro', async () => {
    const user = userEvent.setup()
    const emp = (id: string, name: string, homeStoreId: string | null) => ({
      id, name, homeStoreId, weeklyWage: 1000, active: true, createdAt: '2026-09-01T00:00:00.000Z', kind: 'butcher', firebaseUid: null,
    })
    vi.mocked(window.hw.listEmployees).mockResolvedValue({
      ok: true,
      data: [emp('a', 'Mauri', 's1'), emp('b', 'Lucho', 's2'), emp('c', 'Pedro', null)],
    } as never)
    vi.mocked(window.hw.getStores).mockResolvedValue({
      ok: true, data: [{ id: 's1', name: 'Camarones' }, { id: 's2', name: 'San Martín' }],
    } as never)
    render(<StaffScreen onBack={() => {}} />)
    await screen.findByText('Lucho')

    await user.click(screen.getByRole('button', { name: 'Local' }))
    await user.click(screen.getByRole('option', { name: 'Camarones' }))
    expect(screen.getByText('Mauri')).toBeInTheDocument()
    expect(screen.getByText('Pedro')).toBeInTheDocument()
    expect(screen.queryByText('Lucho')).not.toBeInTheDocument()

    await user.type(screen.getByRole('searchbox', { name: 'Buscar empleado' }), 'lucho')
    expect(screen.getByText('Hay 1 más en otro local.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Ver todos' }))
    expect(screen.getByText('Lucho')).toBeInTheDocument()
  })

  it('al guardar sin nombre lleva al campo y lo explica', async () => {
    const user = userEvent.setup()
    render(<StaffScreen onBack={() => {}} />)
    await user.click(await screen.findByRole('button', { name: /Carnicero Uno/ }))
    await user.click(screen.getByRole('button', { name: 'Editar datos' }))
    const nombre = screen.getByLabelText('Nombre')
    await user.clear(nombre)

    await user.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(nombre).toHaveFocus()
    expect(nombre).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('El nombre es obligatorio.')).toBeInTheDocument()
  })

  it('en el alta, lo que falta queda marcado y no se crea nada', async () => {
    const user = userEvent.setup()
    window.hw.createCashier = vi.fn()
    render(<StaffScreen onBack={() => {}} />)
    await user.click(await screen.findByRole('button', { name: '+ Nuevo' }))
    await user.click(screen.getByRole('button', { name: /^Cajera/ }))
    await user.type(screen.getByLabelText('Nombre'), 'Ana')

    await user.click(screen.getByRole('button', { name: 'Crear y enviar email' }))

    expect(screen.getByLabelText('Email')).toHaveFocus()
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByText('El email es obligatorio.')).toBeInTheDocument()
    expect(window.hw.createCashier).not.toHaveBeenCalled()
  })
})
