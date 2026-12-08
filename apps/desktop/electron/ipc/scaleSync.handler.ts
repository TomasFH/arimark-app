/**
 * Carga del catálogo a la balanza que esté enchufada: Kretz o Systel.
 *
 * Las balanzas se enchufan de a una, con un solo cable, solo para cargarlas.
 * Por eso la marca se averigua en el momento:
 *
 *  SCALE_DETECT (antes de mandar nada):
 *   1. Pregunta como Kretz, igual que siempre (enlace R30 o sondeo de COM).
 *   2. Si ninguna Kretz contesta, pregunta como Systel, solo lectura: firma (F2)
 *      en la dirección de business.json y después en la 0.
 *   3. Si es Systel, revisa protocolo 0060, precios sin decimales y etiquetas
 *      23 (peso) y 21 (unidad). Si imprime 20 de fábrica, no se carga: la caja
 *      la confundiría con una Kretz.
 *   Devuelve la marca y, para la Systel, los productos que quedan con el mismo
 *   nombre al cortarlo a 18 letras, para confirmarlos antes de cargar.
 *
 *  SYSTEL_SYNC_CATALOG: la carga de la Systel. La Kretz sigue usando
 *  KRETZ_SYNC_CATALOG, sin cambios.
 *   - Mismo permiso que la Kretz: la cajera solo su local, los jefes cualquiera.
 *   - Mismo catálogo que la Kretz (scaleCatalog.ts), con el precio del local.
 *   - Puerto abierto una sola vez. Por cada PLU: F61 y relectura con F62.
 *   - Se pisa, no se borra: los PLUs de la balanza que no están en el catálogo quedan.
 *   - Mientras habla con la Systel, el manager de la Kretz suelta el COM y no sondea.
 *
 * El detalle byte a byte de la última carga queda en `systel-carga.log`, en la
 * carpeta de datos de la app (los registros de balanza del log general están apagados).
 */
import { app, ipcMain } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import log from 'electron-log'
import { z } from 'zod'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { getActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { ensureScaleLink } from './kretzSync.handler'
import { readCatalogForStore, type CatalogPluRow } from './scaleCatalog'
import { listSerialPorts } from '../hardware/kretz/portDetect'
import {
  findSystel,
  SystelNotReadyError,
  SystelSerialDriver,
  type OpenSystelLink,
  type SystelFound,
} from '../hardware/systel/systelDriver'
import { planSystelCatalog } from '../hardware/systel/systelCatalog'
import type { HardwareManager } from '../hardware/hardwareManager'
import type {
  IpcError,
  IpcResult,
  KretzSyncFailure,
  KretzSyncProgress,
  KretzSyncSkipped,
  ScaleDetectResult,
  SystelSyncDiffers,
  SystelSyncResult,
} from '../../src/types/hw-api'

export const NO_SCALE_ANY_ERROR =
  'No hay ninguna balanza conectada. Enchufala por USB y cerrá iTegra o el programa de Systel si están abiertos. No se cargó el catálogo.'

/** Una Systel encontrada hace poco se prueba primero en el mismo COM. */
const REMEMBER_SYSTEL_MS = 10 * 60_000

const storeIdSchema = z.string().trim().min(1).max(100)

/** Lo que se puede cambiar en los tests. */
export interface ScaleSyncDeps {
  manager: HardwareManager
  listPorts?: () => Promise<string[]>
  openSystel?: OpenSystelLink
  systelConfig?: () => { address: number; sector: number }
  readCatalog?: (storeId: string) => CatalogPluRow[]
  /** Dónde se escribe el detalle de la carga. `null` = no se escribe. */
  logFile?: string | null
  /** Espera por respuesta de la Systel; los tests la achican. */
  systelTimeoutMs?: number
  /** Silencio que cierra una trama de la Systel; los tests lo achican. */
  systelQuietMs?: number
}

export function systelLoadLogFile(): string {
  return path.join(app.getPath('userData'), 'systel-carga.log')
}

/** Registro de una operación: se escribe de cero en cada búsqueda o carga. */
function startLoadLog(file: string | null): (line: string) => void {
  if (!file) return () => {}
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '', 'utf8')
  } catch (err) {
    log.warn('[ipc:scale-sync] No se pudo preparar el registro de la Systel', {
      err: err instanceof Error ? err.message : String(err),
    })
    return () => {}
  }
  return line => {
    try {
      fs.appendFileSync(file, `${new Date().toISOString()}  ${line}\n`, 'utf8')
    } catch {
      // El registro es ayuda para diagnosticar: si no se puede escribir, la carga sigue.
    }
  }
}

function checkStoreAccess(storeId: string): IpcError | null {
  const session = getActiveSession()
  if (!session) return { ok: false, error: 'Sin sesión activa.', code: 'UNAUTHORIZED' }
  if (session.role === 'admin') return null
  if (!session.storeId) {
    return { ok: false, error: 'No hay un local asignado a la sesión.', code: 'FORBIDDEN' }
  }
  if (session.storeId !== storeId) {
    return { ok: false, error: 'Solo podés cargar la balanza de tu local.', code: 'FORBIDDEN' }
  }
  return null
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function registerScaleSyncHandlers(deps: ScaleSyncDeps): void {
  const { manager } = deps
  const listPorts = deps.listPorts ?? (async () => (await listSerialPorts()).map(p => p.path))
  const systelConfig = deps.systelConfig ?? (() => getBusinessConfig().systel)
  const readCatalog = deps.readCatalog ?? ((storeId: string) => readCatalogForStore(getDb(), storeId))
  const logFile = deps.logFile === undefined ? systelLoadLogFile() : deps.logFile

  let lastSystel: (SystelFound & { at: number }) | null = null

  /** Busca la Systel en los COM. El que contestó hace poco va primero. */
  async function locateSystel(write: (line: string) => void): Promise<SystelFound | null> {
    const { address } = systelConfig()
    let ports = await listPorts()
    const recent = lastSystel && Date.now() - lastSystel.at < REMEMBER_SYSTEL_MS ? lastSystel : null
    if (recent && ports.includes(recent.port)) {
      ports = [recent.port, ...ports.filter(p => p !== recent.port)]
    }
    write(`COM a probar: ${ports.join(', ') || 'ninguno'}`)
    const found = await findSystel({
      ports,
      addresses: recent ? [recent.address, address, 0] : [address, 0],
      log: write,
      ...(deps.openSystel ? { open: deps.openSystel } : {}),
      ...(deps.systelTimeoutMs ? { timeoutMs: deps.systelTimeoutMs } : {}),
      ...(deps.systelQuietMs ? { quietMs: deps.systelQuietMs } : {}),
    })
    lastSystel = found ? { ...found, at: Date.now() } : null
    return found
  }

  function systelDriver(found: SystelFound, write: (line: string) => void): SystelSerialDriver {
    return new SystelSerialDriver({
      port: found.port,
      address: found.address,
      sector: systelConfig().sector,
      log: write,
      ...(deps.openSystel ? { open: deps.openSystel } : {}),
      ...(deps.systelTimeoutMs ? { timeoutMs: deps.systelTimeoutMs } : {}),
      ...(deps.systelQuietMs ? { quietMs: deps.systelQuietMs } : {}),
    })
  }

  function systelFailure(err: unknown, what: string): IpcError {
    if (err instanceof SystelNotReadyError) {
      log.warn(`[ipc:scale-sync] La Systel no está lista para ${what}`, { reason: err.reason })
      return { ok: false, error: err.message, code: 'SYSTEL_NOT_READY' }
    }
    log.error(`[ipc:scale-sync] Error con la Systel al ${what}`, { err: errorMessage(err) })
    return { ok: false, error: errorMessage(err), code: 'SCALE_ERROR' }
  }

  ipcMain.handle(IPC.SCALE_DETECT, async (_event, storeId: unknown): Promise<IpcResult<ScaleDetectResult>> => {
    const parsed = storeIdSchema.safeParse(storeId)
    if (!parsed.success) {
      log.warn('[ipc:scale-detect] storeId inválido')
      return { ok: false, error: 'storeId inválido.', code: 'VALIDATION_ERROR' }
    }
    const denied = checkStoreAccess(parsed.data)
    if (denied) return denied

    // 1. Kretz, igual que siempre.
    if (await ensureScaleLink(manager)) {
      log.info('[ipc:scale-detect] Balanza Kretz')
      return { ok: true, data: { brand: 'kretz' } }
    }

    // 2. Systel, solo lectura, con el COM libre.
    const write = startLoadLog(logFile)
    let found: SystelFound | null
    try {
      found = await manager.withPortsReleased(async () => {
        const systel = await locateSystel(write)
        if (systel) await systelDriver(systel, write).revisarParaCargar()
        return systel
      })
    } catch (err) {
      return systelFailure(err, 'revisarla')
    }
    if (!found) {
      log.info('[ipc:scale-detect] Ninguna balanza contestó')
      return { ok: false, error: NO_SCALE_ANY_ERROR, code: 'NO_SCALE' }
    }

    let catalog: CatalogPluRow[]
    try {
      catalog = readCatalog(parsed.data)
    } catch (err) {
      log.error('[ipc:scale-detect] Error al leer el catálogo', err)
      return { ok: false, error: 'Error al leer el catálogo.', code: 'DB_ERROR' }
    }
    const plan = planSystelCatalog(catalog)
    log.info('[ipc:scale-detect] Balanza Systel lista', {
      port: found.port,
      address: found.address,
      toSend: plan.sendable.length,
      collisions: plan.collisions.length,
    })
    return {
      ok: true,
      data: { brand: 'systel', port: found.port, toSend: plan.sendable.length, collisions: plan.collisions },
    }
  })

  ipcMain.handle(IPC.SYSTEL_SYNC_CATALOG, async (event, storeId: unknown): Promise<IpcResult<SystelSyncResult>> => {
    const parsed = storeIdSchema.safeParse(storeId)
    if (!parsed.success) {
      log.warn('[ipc:systel-sync-catalog] storeId inválido')
      return { ok: false, error: 'storeId inválido.', code: 'VALIDATION_ERROR' }
    }
    const denied = checkStoreAccess(parsed.data)
    if (denied) return denied

    let catalog: CatalogPluRow[]
    try {
      catalog = readCatalog(parsed.data)
    } catch (err) {
      log.error('[ipc:systel-sync-catalog] Error al leer el catálogo', err)
      return { ok: false, error: 'Error al leer el catálogo.', code: 'DB_ERROR' }
    }
    const plan = planSystelCatalog(catalog)
    const plus = plan.sendable.map(s => s.plu)
    const catalogNames = new Map(plan.sendable.map(s => [s.plu.pluNumber, s.catalogName]))
    const total = plus.length

    const emit = (progress: KretzSyncProgress) => {
      if (!event.sender.isDestroyed()) event.sender.send(IPC.KRETZ_SYNC_PROGRESS, progress)
    }

    const write = startLoadLog(logFile)
    write(`Carga del local ${parsed.data}: ${total} PLUs para mandar, ${plan.skipped.length} omitidos`)

    let load: Awaited<ReturnType<SystelSerialDriver['cargarCatalogo']>> | null
    try {
      load = await manager.withPortsReleased(async () => {
        const found = await locateSystel(write)
        if (!found) return null
        return systelDriver(found, write).cargarCatalogo(plus, (index, plu, outcome) => {
          const name = catalogNames.get(plu.pluNumber) ?? plu.name
          const base = { current: index + 1, total, pluNumber: plu.pluNumber, name }
          if (!outcome) emit({ ...base, status: 'sending' })
          else if (outcome.status === 'error') emit({ ...base, status: 'error', error: outcome.error })
          else emit({ ...base, status: outcome.status })
        })
      })
    } catch (err) {
      return systelFailure(err, 'cargarla')
    }
    if (!load) {
      log.info('[ipc:systel-sync-catalog] La Systel ya no contesta')
      return { ok: false, error: NO_SCALE_ANY_ERROR, code: 'NO_SCALE' }
    }

    let succeeded = 0
    const differs: SystelSyncDiffers[] = []
    const failed: KretzSyncFailure[] = []
    for (const { plu, outcome } of load.results) {
      const name = catalogNames.get(plu.pluNumber) ?? plu.name
      if (outcome.status === 'ok') succeeded++
      else if (outcome.status === 'differs') differs.push({ pluNumber: plu.pluNumber, name, fields: outcome.fields })
      else failed.push({ pluNumber: plu.pluNumber, name, error: outcome.error })
    }
    const skipped: KretzSyncSkipped[] = plan.skipped.map(s => ({ pluNumber: s.pluNumber, name: s.name, reason: s.reason }))
    const notSent = total - load.results.length

    log.info('[ipc:systel-sync-catalog] Carga finalizada', {
      storeId: parsed.data,
      total,
      succeeded,
      differs: differs.length,
      failed: failed.length,
      skipped: skipped.length,
      notSent,
    })
    write(`Fin: ${succeeded} bien, ${differs.length} distintos, ${failed.length} con error, ${notSent} sin mandar`)

    return {
      ok: true,
      data: { total, succeeded, differs, failed, skipped, notSent, stoppedEarly: load.stoppedEarly },
    }
  })
}
