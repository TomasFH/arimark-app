import { ipcMain } from 'electron'
import { z } from 'zod'
import log from 'electron-log'
import { eq } from 'drizzle-orm'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { users } from '../db/schema'
import { currentCashMarginInfo, setCashMargin } from '../db/cashMargin'
import { getActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { pushUnsyncedStores } from '../licensing/storeSync'
import type { CashMarginView, IpcResult } from '../../src/types/hw-api'

const setSchema = z.object({ margin: z.number().int().min(0).max(99_999_999) })

export function registerCashMarginHandlers(): void {
  ipcMain.handle(IPC.GET_CASH_MARGIN, (): IpcResult<CashMarginView> => {
    try {
      return { ok: true, data: currentCashMarginInfo(getDb()) }
    } catch (err) {
      log.error('[ipc:get-cash-margin] Error inesperado', err)
      return { ok: false, error: 'No se pudo leer el margen de la caja.' }
    }
  })

  ipcMain.handle(IPC.SET_CASH_MARGIN, (_event, payload: unknown): IpcResult<CashMarginView> => {
    const parsed = setSchema.safeParse(payload)
    if (!parsed.success) return { ok: false, error: 'Escribí un monto en pesos.', code: 'INVALID_PAYLOAD' }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') return { ok: false, error: 'Solo los jefes pueden cambiar el margen.', code: 'FORBIDDEN' }

    try {
      const db = getDb()
      const actorName = session.displayName?.trim()
        || db.select({ name: users.name }).from(users).where(eq(users.id, session.userId)).get()?.name
        || 'Un jefe'
      setCashMargin(db, parsed.data.margin, actorName, new Date().toISOString())
      pushUnsyncedStores(getBusinessConfig().tenant_id).catch(err =>
        log.warn('[ipc:set-cash-margin] pushUnsyncedStores falló', err),
      )
      log.info('[ipc:set-cash-margin] Margen cambiado', { margin: parsed.data.margin, actorName })
      return { ok: true, data: currentCashMarginInfo(db) }
    } catch (err) {
      log.error('[ipc:set-cash-margin] Error inesperado', err)
      return { ok: false, error: 'No se pudo guardar el margen de la caja.' }
    }
  })
}
