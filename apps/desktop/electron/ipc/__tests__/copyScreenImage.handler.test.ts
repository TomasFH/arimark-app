import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
  clipboard: { writeImage: vi.fn() },
}))
vi.mock('electron-log', () => ({ default: { error: vi.fn() } }))

import { clipboard, ipcMain } from 'electron'
import { registerCopyScreenImageHandler } from '../copyScreenImage.handler'

type Handler = (event: { sender: { capturePage: () => Promise<unknown> } }) => Promise<{ ok: boolean }>

function run(capturePage: () => Promise<unknown>) {
  registerCopyScreenImageHandler()
  const handler = vi.mocked(ipcMain.handle).mock.calls[0]?.[1] as unknown as Handler
  return handler({ sender: { capturePage } })
}

describe('COPY_SCREEN_IMAGE', () => {
  beforeEach(() => vi.clearAllMocks())

  it('copia la captura de la ventana', async () => {
    const image = { isEmpty: () => false }
    expect(await run(async () => image)).toEqual({ ok: true, data: undefined })
    expect(clipboard.writeImage).toHaveBeenCalledWith(image)
  })

  it('una captura vacía no pisa lo que había copiado', async () => {
    expect(await run(async () => ({ isEmpty: () => true }))).toMatchObject({ ok: false })
    expect(clipboard.writeImage).not.toHaveBeenCalled()
  })

  it('si la captura falla lo informa, sin romper', async () => {
    expect(await run(async () => { throw new Error('x') })).toMatchObject({ ok: false })
  })
})
