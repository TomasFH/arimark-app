import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import { useConnectionOnline } from '../useConnectionOnline'
import { NoInternetBanner } from '../../components/OfflineSessionBanner'

function Probe() {
  const online = useConnectionOnline()
  return online ? <p>conectada</p> : <NoInternetBanner />
}

describe('useConnectionOnline', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('muestra el cartel al cortarse internet y lo saca al volver', async () => {
    let push: ((online: boolean) => void) | null = null
    const unsubscribe = vi.fn()
    Object.assign(window, {
      hw: {
        getConnectionState: vi.fn().mockResolvedValue({ ok: true, data: { online: true } }),
        onConnectionChanged: vi.fn((cb: (online: boolean) => void) => {
          push = cb
          return unsubscribe
        }),
      },
    })

    const view = render(<Probe />)
    await waitFor(() => expect(screen.getByText('conectada')).toBeInTheDocument())

    act(() => push?.(false))
    expect(screen.getByRole('status', { name: 'Sin internet' })).toHaveTextContent(
      'Sin internet. Lo que cargues se guarda y se sube cuando vuelva.',
    )

    act(() => push?.(true))
    expect(screen.getByText('conectada')).toBeInTheDocument()

    view.unmount()
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('arranca sin internet si la PC ya estaba cortada', async () => {
    Object.assign(window, {
      hw: {
        getConnectionState: vi.fn().mockResolvedValue({ ok: true, data: { online: false } }),
        onConnectionChanged: vi.fn(() => () => undefined),
      },
    })
    render(<Probe />)
    expect(await screen.findByRole('status', { name: 'Sin internet' })).toBeInTheDocument()
  })
})
