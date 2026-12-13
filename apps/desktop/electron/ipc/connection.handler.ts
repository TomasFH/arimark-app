import { ipcMain } from 'electron'
import { z } from 'zod'
import log from 'electron-log'
import { IPC } from './channels'
import { isConnectionOnline } from '../licensing/connectionWatch'
import type { IpcResult } from '../../src/types/hw-api'

const getConnectionStateSchema = z.undefined()

export function registerConnectionHandlers(): void {
  // -----------------------------------------------------------------------
  // GET_CONNECTION_STATE — si la PC tiene internet ahora. Lo pide la pantalla
  //   al abrir; los cambios llegan después por CONNECTION_CHANGED.
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.GET_CONNECTION_STATE, (_event, payload: unknown): IpcResult<{ online: boolean }> => {
    const parsed = getConnectionStateSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:get-connection-state] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    return { ok: true, data: { online: isConnectionOnline() } }
  })
}
