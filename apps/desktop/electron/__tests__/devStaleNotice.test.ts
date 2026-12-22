import fs from 'fs'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'

vi.mock('electron-log', () => ({ default: { warn: vi.fn() } }))

import { compiledFingerprint, watchStaleMainProcess } from '../devStaleNotice'

describe('aviso de código nuevo en desarrollo', () => {
  let dir: string
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-stale-'))
    fs.writeFileSync(path.join(dir, 'a.js'), 'uno')
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('reescribir lo mismo no cuenta como cambio; código distinto sí', () => {
    const before = compiledFingerprint([dir])
    fs.writeFileSync(path.join(dir, 'a.js'), 'uno')
    fs.writeFileSync(path.join(dir, 'a.js.map'), 'otro mapa')
    expect(compiledFingerprint([dir])).toBe(before)
    fs.writeFileSync(path.join(dir, 'a.js'), 'dos')
    expect(compiledFingerprint([dir])).not.toBe(before)
  })

  it('avisa en la ventana cuando cambia el código compilado', async () => {
    const executeJavaScript = vi.fn().mockResolvedValue(undefined)
    let close = (): void => undefined
    const win = {
      isDestroyed: () => false,
      once: (_event: string, handler: () => void) => { close = handler },
      webContents: { executeJavaScript, on: vi.fn() },
    } as unknown as BrowserWindow
    watchStaleMainProcess(win, [dir])
    fs.writeFileSync(path.join(dir, 'a.js'), 'dos')
    await vi.waitFor(() => expect(executeJavaScript).toHaveBeenCalledTimes(1), { timeout: 8000 })
    close()
  }, 10_000)
})
