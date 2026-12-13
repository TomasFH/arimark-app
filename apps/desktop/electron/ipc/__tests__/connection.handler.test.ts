import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockIsOnline } = vi.hoisted(() => ({ mockIsOnline: vi.fn() }))

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))

vi.mock('../../licensing/connectionWatch', () => ({
  isConnectionOnline: mockIsOnline,
}))

import { ipcMain } from 'electron'
import { registerConnectionHandlers } from '../connection.handler'

type Handler = (event: unknown, payload: unknown) => unknown

function handler(): Handler {
  registerConnectionHandlers()
  const call = vi.mocked(ipcMain.handle).mock.calls.find(args => args[0] === 'ipc:get-connection-state')
  return call?.[1] as Handler
}

describe('connection.handler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('dice si hay internet', async () => {
    mockIsOnline.mockReturnValue(false)
    expect(await handler()({}, undefined)).toEqual({ ok: true, data: { online: false } })
    mockIsOnline.mockReturnValue(true)
    expect(await handler()({}, undefined)).toEqual({ ok: true, data: { online: true } })
  })

  it('rechaza un payload inesperado', async () => {
    const result = await handler()({}, { online: true })
    expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(mockIsOnline).not.toHaveBeenCalled()
  })
})
