import log from 'electron-log'
import { backupDaily } from './backup'
import { getDbPath, getRawSqlite } from './client'

let queue: Promise<void> = Promise.resolve()

/**
 * Copia del día, sin frenar a quien la pide. Van de a una.
 * - 'start': al abrir la app, solo si hoy todavía no hay copia.
 * - 'shift-closed': rehace la de hoy con el turno ya cerrado.
 */
export function requestDailyBackup(reason: 'start' | 'shift-closed'): Promise<void> {
  queue = queue.then(async () => {
    try {
      await backupDaily(getRawSqlite(), getDbPath(), { replace: reason === 'shift-closed' })
    } catch (err) {
      log.error('[backup] No se pudo pedir la copia del día', err)
    }
  })
  return queue
}
