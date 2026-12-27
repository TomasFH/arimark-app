import fs from 'fs'
import path from 'path'
import Database from 'better-sqlite3'
import log from 'electron-log'

const MAX_PRE_MIGRATION_BACKUPS = 3
const MAX_DAILY_BACKUPS = 10

export interface BackupResult {
  ok: boolean
  backupPath?: string
  error?: string
}

/**
 * Copia la DB a `backups/` junto al archivo, antes de migrar.
 * El nombre lleva la fecha local y el número de la migración ya aplicada.
 * Quedan solo las últimas 3 copias. Si la copia falla, no lanza: el llamador sigue.
 */
export function backupBeforeMigration(dbPath: string, previousMigration = 'ninguna'): BackupResult {
  if (!fs.existsSync(dbPath)) {
    return { ok: true }
  }

  const backupsDir = path.join(path.dirname(dbPath), 'backups')
  const migrationNumber = /^\d+$/.test(previousMigration) ? previousMigration : 'ninguna'

  try {
    ensureDir(backupsDir)
    const backupPath = uniqueBackupPath(backupsDir, migrationNumber)
    foldPendingWrites(dbPath)
    fs.copyFileSync(dbPath, backupPath)
    log.info('[backup] Backup pre-migración creado', backupPath)
    pruneOldBackups(backupsDir, 'pre-migration-', MAX_PRE_MIGRATION_BACKUPS)
    return { ok: true, backupPath }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    log.error('[backup] Error al crear backup pre-migración', error)
    return { ok: false, error }
  }
}

/** Lo que se necesita de la base abierta: la copia propia de SQLite, que incluye lo último guardado. */
export interface BackupSource {
  backup(destination: string): Promise<unknown>
}

export interface DailyBackupOptions {
  /** true = rehacer la de hoy (al cerrar un turno). false = solo si hoy todavía no hay. */
  replace: boolean
  now?: Date
  /** Lanza si la copia no se puede abrir o está dañada. */
  verify?: (copyPath: string) => void
}

/**
 * Copia del día, con la app abierta. Una por fecha local; quedan las últimas 10.
 * Se arma aparte y se revisa antes de ocupar su lugar: si algo sale mal, las copias
 * anteriores quedan como estaban. No lanza.
 */
export async function backupDaily(
  source: BackupSource,
  dbPath: string,
  { replace, now = new Date(), verify = assertHealthyCopy }: DailyBackupOptions,
): Promise<BackupResult> {
  const backupsDir = path.join(path.dirname(dbPath), 'backups')
  const backupPath = path.join(backupsDir, `daily-${localStamp(now).slice(0, 10)}.sqlite`)
  const tempPath = `${backupPath}.tmp`

  try {
    ensureDir(backupsDir)
    if (!replace && fs.existsSync(backupPath)) return { ok: true, backupPath }

    fs.rmSync(tempPath, { force: true })
    await source.backup(tempPath)
    verify(tempPath)
    fs.renameSync(tempPath, backupPath)
    log.info('[backup] Copia del día lista', backupPath)
    pruneOldBackups(backupsDir, 'daily-', MAX_DAILY_BACKUPS)
    return { ok: true, backupPath }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    log.error('[backup] No se pudo hacer la copia del día. Quedan las anteriores', error)
    removeQuietly(tempPath)
    return { ok: false, error }
  }
}

function assertHealthyCopy(copyPath: string): void {
  const copy = new Database(copyPath, { fileMustExist: true })
  try {
    // Un solo archivo, sin -wal al lado.
    copy.pragma('journal_mode = DELETE')
    const result = copy.pragma('quick_check(1)', { simple: true })
    if (result !== 'ok') throw new Error(`La copia no pasó la revisión: ${String(result)}`)
  } finally {
    copy.close()
  }
}

/**
 * Si la app no se cerró bien, lo último guardado está en el archivo `-wal`.
 * Se pasa a la base antes de copiarla; si no, la copia sale sin eso.
 */
function foldPendingWrites(dbPath: string): void {
  const walPath = `${dbPath}-wal`
  if (!fs.existsSync(walPath) || fs.statSync(walPath).size === 0) return
  try {
    const sqlite = new Database(dbPath, { fileMustExist: true })
    try {
      sqlite.pragma('wal_checkpoint(TRUNCATE)')
    } finally {
      sqlite.close()
    }
  } catch (err) {
    log.warn('[backup] No se pudo juntar lo último guardado antes de copiar', err)
  }
}

function removeQuietly(filePath: string): void {
  try {
    fs.rmSync(filePath, { force: true })
  } catch (err) {
    log.warn('[backup] No se pudo borrar la copia a medio hacer', filePath, err)
  }
}

/**
 * Restaura la DB desde un backup. Usado cuando una migración falla.
 */
export function restoreFromBackup(backupPath: string, targetDbPath: string): BackupResult {
  if (!fs.existsSync(backupPath)) {
    return { ok: false, error: `Backup no encontrado: ${backupPath}` }
  }

  try {
    fs.copyFileSync(backupPath, targetDbPath)
    // Son de la base reemplazada: si quedan, SQLite podría mezclarlos con la copia.
    fs.rmSync(`${targetDbPath}-wal`, { force: true })
    fs.rmSync(`${targetDbPath}-shm`, { force: true })
    log.info('[backup] DB restaurada desde', backupPath)
    return { ok: true, backupPath }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    log.error('[backup] Error al restaurar DB', error)
    return { ok: false, error }
  }
}

/**
 * Lista los backups disponibles para restaurar (solo pre-migración y diarios).
 */
export function listBackups(dbPath: string): string[] {
  const backupsDir = path.join(path.dirname(dbPath), 'backups')
  if (!fs.existsSync(backupsDir)) return []

  return fs
    .readdirSync(backupsDir)
    .filter(f => f.endsWith('.sqlite'))
    .map(f => path.join(backupsDir, f))
    .sort()
    .reverse()
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
}

function localStamp(now: Date): string {
  const pad = (value: number, width = 2) => String(value).padStart(width, '0')
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}` +
    `-${pad(now.getMilliseconds(), 3)}`
  )
}

function uniqueBackupPath(backupsDir: string, migrationNumber: string): string {
  const stamp = localStamp(new Date())
  let name = `pre-migration-${stamp}-${migrationNumber}.sqlite`
  let extra = 2
  while (fs.existsSync(path.join(backupsDir, name))) {
    name = `pre-migration-${stamp}-${migrationNumber}-${extra}.sqlite`
    extra += 1
  }
  return path.join(backupsDir, name)
}

function pruneOldBackups(dir: string, prefix: string, maxCount: number): void {
  const files = fs
    .readdirSync(dir)
    .filter(name => name.startsWith(prefix) && name.endsWith('.sqlite'))
    .map(name => {
      const fullPath = path.join(dir, name)
      return { fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs }
    })
    .sort((a, b) => a.mtimeMs - b.mtimeMs || a.fullPath.localeCompare(b.fullPath))

  while (files.length > maxCount) {
    const oldest = files.shift()
    if (!oldest) break
    try {
      fs.unlinkSync(oldest.fullPath)
      log.info('[backup] Backup antiguo eliminado', oldest.fullPath)
    } catch (err) {
      log.warn('[backup] No se pudo eliminar backup antiguo', oldest.fullPath, err)
    }
  }
}
