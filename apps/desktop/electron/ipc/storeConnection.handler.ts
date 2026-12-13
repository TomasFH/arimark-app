import { ipcMain } from 'electron'
import { z } from 'zod'
import log from 'electron-log'
import { IPC } from './channels'
import { getActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { isFirebaseAvailable } from '../licensing/firebase'
import { readStoreLastSeen } from '../licensing/storeHeartbeat'
import type { IpcResult } from '../../src/types/hw-api'

const storeLastSeenSchema = z.object({ storeId: z.string().min(1) })

export function registerStoreConnectionHandlers(): void {
  // -----------------------------------------------------------------------
  // GET_STORE_LAST_SEEN — última conexión de la caja de un local.
  //   Una lectura, solo al abrir «Ajustar deuda». Si falla, null: el aviso
  //   no aparece y el ajuste sigue como siempre.
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.GET_STORE_LAST_SEEN, async (_event, payload: unknown): Promise<IpcResult<{ lastSeenAt: string | null }>> => {
    const parsed = storeLastSeenSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:get-store-last-seen] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (!isFirebaseAvailable()) return { ok: true, data: { lastSeenAt: null } }

    try {
      const lastSeenAt = await readStoreLastSeen(getBusinessConfig().tenant_id, parsed.data.storeId)
      return { ok: true, data: { lastSeenAt } }
    } catch (err) {
      log.warn('[ipc:get-store-last-seen] No se pudo leer la última conexión', { storeId: parsed.data.storeId, err })
      return { ok: true, data: { lastSeenAt: null } }
    }
  })
}
