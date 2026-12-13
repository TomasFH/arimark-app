import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

vi.mock('../../activeSession', () => ({
  getActiveSession: vi.fn(),
}))

vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'LIC' })),
}))

vi.mock('../../licensing/firebase', () => ({
  isFirebaseAvailable: vi.fn(() => true),
}))

vi.mock('../../licensing/storeHeartbeat', () => ({
  readStoreLastSeen: vi.fn(),
}))

import { ipcMain } from 'electron'
import { getActiveSession } from '../../activeSession'
import { isFirebaseAvailable } from '../../licensing/firebase'
import { readStoreLastSeen } from '../../licensing/storeHeartbeat'
import { registerStoreConnectionHandlers } from '../storeConnection.handler'

type Result = { ok: boolean; code?: string; data?: { lastSeenAt: string | null } }

function handler(payload: unknown): Promise<Result> {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === 'ipc:get-store-last-seen')
  if (!call) throw new Error('Handler no registrado')
  return (call[1] as (e: unknown, p: unknown) => Promise<Result>)(null, payload)
}

describe('storeConnection.handler — GET_STORE_LAST_SEEN', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getActiveSession).mockReturnValue({ userId: 'admin', storeId: 'store-1', role: 'admin', shiftId: null } as ReturnType<typeof getActiveSession>)
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    registerStoreConnectionHandlers()
  })

  it('devuelve la última conexión del local', async () => {
    vi.mocked(readStoreLastSeen).mockResolvedValue('2026-12-12T21:30:00.000Z')
    const result = await handler({ storeId: 'store-cam' })
    expect(result).toEqual({ ok: true, data: { lastSeenAt: '2026-12-12T21:30:00.000Z' } })
    expect(readStoreLastSeen).toHaveBeenCalledWith('LIC', 'store-cam')
  })

  it('rechaza payload malformado', async () => {
    const result = await handler({ storeId: '' })
    expect(result.code).toBe('INVALID_PAYLOAD')
    expect(readStoreLastSeen).not.toHaveBeenCalled()
  })

  it('sin sesión devuelve NO_SESSION', async () => {
    vi.mocked(getActiveSession).mockReturnValue(null)
    const result = await handler({ storeId: 'store-cam' })
    expect(result.code).toBe('NO_SESSION')
  })

  it('si la nube no contesta no traba el ajuste: devuelve null', async () => {
    vi.mocked(readStoreLastSeen).mockRejectedValue(new Error('deadline-exceeded'))
    const result = await handler({ storeId: 'store-cam' })
    expect(result).toEqual({ ok: true, data: { lastSeenAt: null } })
  })

  it('sin Firebase no lee nada', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    const result = await handler({ storeId: 'store-cam' })
    expect(result).toEqual({ ok: true, data: { lastSeenAt: null } })
    expect(readStoreLastSeen).not.toHaveBeenCalled()
  })
})
