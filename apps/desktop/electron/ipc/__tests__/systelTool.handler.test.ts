import { describe, it, expect, vi, beforeEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'systel-tool-'))

vi.mock('electron', () => ({
  app: { getPath: () => userData },
  ipcMain: { handle: vi.fn() },
}))
vi.mock('../../hardware/kretz/portDetect', () => ({ listSerialPorts: vi.fn().mockResolvedValue([]) }))

import { runSystelTool, systelLogFile } from '../systelTool.handler'

const connection = z.object({ port: z.string().min(1), address: z.number().int() })

describe('herramienta de prueba Systel', () => {
  beforeEach(() => {
    fs.rmSync(path.join(userData, 'dev'), { recursive: true, force: true })
  })

  it('con datos inválidos no abre ningún puerto', async () => {
    const open = vi.fn()
    const result = await runSystelTool(connection, { port: '', address: 20 }, () => driver => driver.leerFirma(), open)
    expect(result.ok).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })

  it('si el puerto no abre, devuelve el error y lo deja en el registro y en el archivo', async () => {
    const open = vi.fn().mockRejectedValue(new Error('No se pudo abrir COM12: Access denied'))
    const result = await runSystelTool(connection, { port: 'COM12', address: 20 }, () => driver => driver.leerFirma(), open)
    expect(result).toMatchObject({ ok: false, error: 'No se pudo abrir COM12: Access denied' })
    expect(result.log.at(-1)).toBe('✗ No se pudo abrir COM12: Access denied')
    expect(fs.readFileSync(systelLogFile(), 'utf8')).toContain('Access denied')
  })
})
