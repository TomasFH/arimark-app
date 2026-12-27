import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import path from 'path'
import os from 'os'
import { backupBeforeMigration, backupDaily, restoreFromBackup, listBackups, type DailyBackupOptions } from '../backup'

let tmpDir: string

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'carniceria-backup-test-'))
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
})

function createFakeDb(dir: string, name = 'app.sqlite'): string {
  const dbPath = path.join(dir, name)
  fs.writeFileSync(dbPath, 'fake sqlite content')
  return dbPath
}

/** Hace de base abierta: copia el archivo, como la copia propia de SQLite. */
function openDb(dbPath: string) {
  return { backup: async (destination: string) => { fs.copyFileSync(dbPath, destination) } }
}
const healthy = () => undefined
const daily = (dbPath: string, over: Partial<DailyBackupOptions> = {}) =>
  backupDaily(openDb(dbPath), dbPath, { replace: false, verify: healthy, ...over })
const dailyFiles = () => fs.readdirSync(path.join(tmpDir, 'backups')).filter(name => name.startsWith('daily-')).sort()

describe('backupBeforeMigration', () => {
  it('retorna ok:true si la DB no existe (primera instalación)', () => {
    const result = backupBeforeMigration(path.join(tmpDir, 'nonexistent.sqlite'))
    expect(result.ok).toBe(true)
    expect(result.backupPath).toBeUndefined()
  })

  it('pone la fecha y el número de migración anterior en el nombre', () => {
    const dbPath = createFakeDb(tmpDir)
    const now = new Date()
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const result = backupBeforeMigration(dbPath, '0060')

    expect(result.ok).toBe(true)
    expect(result.backupPath).toBeDefined()
    expect(path.dirname(result.backupPath!)).toBe(path.join(tmpDir, 'backups'))
    expect(path.basename(result.backupPath!)).toMatch(
      new RegExp(`^pre-migration-${day}-\\d{6}-\\d{3}-0060\\.sqlite$`),
    )
    expect(fs.readFileSync(result.backupPath!, 'utf8')).toBe('fake sqlite content')
  })

  it('conserva solo las últimas 3 copias y no toca el backup diario', async () => {
    const dbPath = createFakeDb(tmpDir)
    const today = await daily(dbPath)
    const backupsDir = path.join(tmpDir, 'backups')
    for (let i = 0; i < 3; i++) {
      const name = `pre-migration-2020-01-0${i + 1}-000000-000-000${i}.sqlite`
      const full = path.join(backupsDir, name)
      fs.writeFileSync(full, 'viejo')
      const when = new Date(2020, 0, i + 1)
      fs.utimesSync(full, when, when)
    }

    const created = backupBeforeMigration(dbPath, '0061')
    const files = fs.readdirSync(backupsDir).filter(name => name.startsWith('pre-migration-'))

    expect(created.ok).toBe(true)
    expect(files).toHaveLength(3)
    expect(files.some(name => name.endsWith('-0061.sqlite'))).toBe(true)
    expect(files.some(name => name.endsWith('-0000.sqlite'))).toBe(false)
    expect(fs.existsSync(today.backupPath!)).toBe(true)
  })
})

describe('backupDaily', () => {
  it('una copia por fecha local: al abrir no se repite, al cerrar un turno se rehace', async () => {
    const dbPath = createFakeDb(tmpDir)
    const now = new Date(2027, 0, 3, 23, 30)
    expect((await daily(dbPath, { now })).ok).toBe(true)
    expect(dailyFiles()).toEqual(['daily-2027-01-03.sqlite'])
    const copy = path.join(tmpDir, 'backups', 'daily-2027-01-03.sqlite')

    fs.writeFileSync(dbPath, 'con el turno cerrado')
    await daily(dbPath, { now })
    expect(fs.readFileSync(copy, 'utf8')).toBe('fake sqlite content')
    await daily(dbPath, { now, replace: true })
    expect(fs.readFileSync(copy, 'utf8')).toBe('con el turno cerrado')
    expect(dailyFiles()).toHaveLength(1)
  })

  it('quedan las últimas 10', async () => {
    const dbPath = createFakeDb(tmpDir)
    for (let day = 1; day <= 12; day++) {
      const now = new Date(2020, 0, day, 12)
      const { backupPath } = await daily(dbPath, { now })
      fs.utimesSync(backupPath!, now, now)
    }
    expect(dailyFiles()).toHaveLength(10)
    expect(dailyFiles()[0]).toBe('daily-2020-01-03.sqlite')
  })

  it('si la copia falla o sale dañada, quedan las anteriores y nada a medio hacer', async () => {
    const dbPath = createFakeDb(tmpDir)
    const now = new Date(2027, 0, 3, 12)
    await daily(dbPath, { now })

    const damaged = await daily(dbPath, { now, replace: true, verify: () => { throw new Error('dañada') } })
    expect(damaged).toEqual({ ok: false, error: 'dañada' })
    const failed = await backupDaily({ backup: async () => { throw new Error('disco lleno') } }, dbPath, { now, replace: true, verify: healthy })
    expect(failed).toEqual({ ok: false, error: 'disco lleno' })

    expect(dailyFiles()).toEqual(['daily-2027-01-03.sqlite'])
    expect(fs.readFileSync(path.join(tmpDir, 'backups', 'daily-2027-01-03.sqlite'), 'utf8')).toBe('fake sqlite content')
  })
})

describe('restoreFromBackup', () => {
  it('restaura correctamente desde un backup existente', () => {
    const dbPath = createFakeDb(tmpDir, 'app.sqlite')
    const backupResult = backupBeforeMigration(dbPath)
    expect(backupResult.ok).toBe(true)

    fs.writeFileSync(dbPath, 'corrupted content')

    const restoreResult = restoreFromBackup(backupResult.backupPath!, dbPath)
    expect(restoreResult.ok).toBe(true)
    expect(fs.readFileSync(dbPath, 'utf-8')).toBe('fake sqlite content')
  })

  it('saca los archivos auxiliares de la base reemplazada', () => {
    const dbPath = createFakeDb(tmpDir)
    const { backupPath } = backupBeforeMigration(dbPath)
    fs.writeFileSync(`${dbPath}-wal`, 'viejo')
    fs.writeFileSync(`${dbPath}-shm`, 'viejo')
    restoreFromBackup(backupPath!, dbPath)
    expect(fs.existsSync(`${dbPath}-wal`)).toBe(false)
    expect(fs.existsSync(`${dbPath}-shm`)).toBe(false)
  })

  it('retorna error si el backup no existe', () => {
    const result = restoreFromBackup('/nonexistent/backup.sqlite', path.join(tmpDir, 'app.sqlite'))
    expect(result.ok).toBe(false)
  })
})

describe('listBackups', () => {
  it('lista los backups disponibles en orden descendente', async () => {
    const dbPath = createFakeDb(tmpDir)
    backupBeforeMigration(dbPath)
    await daily(dbPath)

    const backups = listBackups(dbPath)
    expect(backups.length).toBeGreaterThanOrEqual(2)
    expect(backups[0] > backups[1]).toBe(true)
  })

  it('retorna array vacío si no hay backups', () => {
    const backups = listBackups(path.join(tmpDir, 'no-backups', 'app.sqlite'))
    expect(backups).toEqual([])
  })
})
