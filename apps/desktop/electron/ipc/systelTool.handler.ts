/**
 * Herramienta de prueba de la Systel Cuora Max — SOLO modo dev.
 *
 * En producción este handler NO se registra (ver index.ts). No usa el manager
 * de hardware ni el driver Kretz: abre el COM elegido, habla y lo cierra.
 *
 * Cada línea del registro vuelve a la pantalla y se agrega a `systel.log`,
 * en la carpeta de datos de la app (en dev, `userData/dev/systel.log`).
 */

import { app, ipcMain } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { IPC } from './channels'
import { listSerialPorts } from '../hardware/kretz/portDetect'
import { normalizeSystelName } from '../hardware/systel/systelName'
import { SystelSerialDriver, type OpenSystelLink } from '../hardware/systel/systelDriver'
import type { SystelToolResult, SystelPortsInfo } from '../../src/types/hw-api'

const connectionSchema = z.object({
  port: z.string().trim().min(1).max(64),
  address: z.number().int().min(0).max(255),
})

const readPluSchema = connectionSchema.extend({
  pluNumber: z.number().int().min(1).max(9999),
})

const testPluSchema = connectionSchema.extend({
  sector: z.number().int().min(1).max(99),
  plu: z.object({
    pluNumber: z.number().int().min(1).max(9999),
    name: z.string().trim().min(1).max(60),
    price: z.number().int().min(1).max(999_999),
    pluCode: z.number().int().min(1).max(99_997),
    saleType: z.enum(['weighed', 'unit']),
  }),
})

export function systelLogFile(): string {
  return path.join(app.getPath('userData'), 'dev', 'systel.log')
}

function fileLogger(lines: string[]): (line: string) => void {
  return line => {
    lines.push(line)
    try {
      const file = systelLogFile()
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.appendFileSync(file, `${new Date().toISOString()}  ${line}\n`, 'utf8')
    } catch {
      // Si no se puede escribir el archivo, igual queda en pantalla.
    }
  }
}

type Run<T> = (driver: SystelSerialDriver, log: (line: string) => void) => Promise<T>

/**
 * Valida, arma el driver y devuelve siempre el registro, también si falla.
 * `open` se puede cambiar en los tests.
 */
export async function runSystelTool<S extends z.ZodTypeAny, T>(
  schema: S,
  payload: unknown,
  run: (input: z.infer<S>) => Run<T>,
  open?: OpenSystelLink,
): Promise<SystelToolResult<T>> {
  const lines: string[] = []
  const log = fileLogger(lines)
  const parsed = schema.safeParse(payload)
  if (!parsed.success) {
    return { ok: false, error: 'Datos inválidos: revisá el COM, la dirección y los números.', log: lines }
  }
  const input = parsed.data as z.infer<S> & { port: string; address: number; sector?: number }
  const driver = new SystelSerialDriver({
    port: input.port,
    address: input.address,
    sector: input.sector ?? 2,
    log,
    ...(open ? { open } : {}),
  })
  try {
    const data = await run(input)(driver, log)
    return { ok: true, data, log: lines }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    log(`✗ ${message}`)
    return { ok: false, error: message, log: lines }
  }
}

export function registerSystelToolHandlers(): void {
  ipcMain.handle(IPC.SYSTEL_LIST_PORTS, async (): Promise<SystelToolResult<SystelPortsInfo>> => {
    try {
      const ports = await listSerialPorts()
      return {
        ok: true,
        data: {
          ports: ports.map(p => ({ path: p.path, label: p.friendlyName ?? p.manufacturer ?? p.path })),
          logFile: systelLogFile(),
        },
        log: [],
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), log: [] }
    }
  })

  ipcMain.handle(IPC.SYSTEL_READ_SIGNATURE, (_event, payload: unknown) =>
    runSystelTool(connectionSchema, payload, () => driver => driver.leerFirma()),
  )

  ipcMain.handle(IPC.SYSTEL_READ_CONFIG, (_event, payload: unknown) =>
    runSystelTool(connectionSchema, payload, () => driver => driver.leerConfiguracion()),
  )

  ipcMain.handle(IPC.SYSTEL_READ_PLU, (_event, payload: unknown) =>
    runSystelTool(readPluSchema, payload, input => driver => driver.leerPluCampos(input.pluNumber)),
  )

  ipcMain.handle(IPC.SYSTEL_TEST_PLU, (_event, payload: unknown) =>
    runSystelTool(testPluSchema, payload, input => (driver, log) => {
      const name = normalizeSystelName(input.plu.name)
      if (name !== input.plu.name) log(`Nombre para la balanza: "${name}"`)
      return driver.probarPlu({ ...input.plu, name })
    }),
  )
}
