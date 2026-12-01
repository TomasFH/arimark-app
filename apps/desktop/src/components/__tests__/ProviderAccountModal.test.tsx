import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ProviderAccountModal from '../ProviderAccountModal'

describe('ProviderAccountModal', () => {
  beforeEach(() => {
    window.hw = {
      listProviders: vi.fn().mockResolvedValue({
        ok: true,
        data: [
          { id: 'oso', name: 'Oso', intakeKind: null },
          { id: 'viejo', name: 'Osvaldo archivado', intakeKind: null, archivedAt: '2026-01-01T00:00:00.000Z' },
        ],
      }),
      getProviderDebt: vi.fn().mockResolvedValue({
        ok: true, data: { provider: 'Oso', providerId: 'oso', balance: 1_000_000, lastEventAt: '' },
      }),
    } as unknown as typeof window.hw
  })

  it('sin proveedor lleva al buscador en rojo y no cobra', async () => {
    const onConfirm = vi.fn()
    const user = userEvent.setup()
    render(<ProviderAccountModal total={200_000} onConfirm={onConfirm} onClose={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Cobrar a cuenta' }))
    const search = screen.getByLabelText(/Proveedor/)
    expect(search).toHaveFocus()
    expect(search).toHaveAttribute('aria-invalid', 'true')
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('muestra saldo anterior, lo que se descuenta y el saldo nuevo, y cobra', async () => {
    const onConfirm = vi.fn()
    const user = userEvent.setup()
    render(<ProviderAccountModal total={200_000} onConfirm={onConfirm} onClose={() => {}} />)
    await user.type(screen.getByLabelText(/Proveedor/), 'os')
    expect(screen.queryByText('Osvaldo archivado')).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Oso' }))
    expect(await screen.findByText(/Le debemos \$\s?1\.000\.000/)).toBeInTheDocument()
    expect(screen.getByText(/Le debemos \$\s?800\.000/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cobrar a cuenta' }))
    expect(onConfirm).toHaveBeenCalledWith('oso')
  })

  it('si la venta supera la deuda, dice que el proveedor queda debiendo', async () => {
    const user = userEvent.setup()
    render(<ProviderAccountModal total={1_200_000} onConfirm={() => {}} onClose={() => {}} />)
    await user.type(screen.getByLabelText(/Proveedor/), 'oso')
    await user.click(await screen.findByRole('button', { name: 'Oso' }))
    expect(await screen.findByText(/Saldo a favor \$\s?200\.000/)).toBeInTheDocument()
  })
})
