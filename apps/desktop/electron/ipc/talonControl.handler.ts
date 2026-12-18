/**
 * Control de talones (parte 3 de docs/CONTROL_DE_TALONES.md).
 *
 * - Borrador: cada talón escaneado se guarda en el momento en esta PC.
 * - Terminar: guarda el resumen y lo sube a la ficha del turno en la nube.
 * - La comparación la hace la pantalla con `matchTalones` (shared); acá solo
 *   se guarda lo que la cajera escaneó y respondió, y quién lo hizo.
 */
import { ipcMain } from 'electron'
import { z } from 'zod'
import log from 'electron-log'
import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm'
import { parseTalonEntries, parseTalonSummary, type TalonControlSummary } from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { shifts, talonControls, users } from '../db/schema'
import { getActiveSession, type ActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { sessionAuthorName } from '../lib/sessionAuthor'
import { pushUnsyncedTalonControls } from '../licensing/talonControlSync'
import type { IpcResult, TalonControlState, TalonShiftOption } from '../../src/types/hw-api'

/** Un turno tiene unos 80 talones. El tope es para que un error no llene la base. */
const MAX_ENTRIES = 600

const explanationSchema = z.object({
  reason: z.enum(['cancelled', 'mistake', 'other']),
  note: z.string().trim().max(200).nullable(),
  at: z.string().min(1).max(40),
  /** Lo pone este proceso con el nombre de la sesión; lo que mande la pantalla se respeta solo si ya estaba guardado. */
  byName: z.string().max(100).nullable().optional(),
})

const entrySchema = z.object({
  id: z.string().min(1).max(64),
  scannedAt: z.string().min(1).max(40),
  code: z.string().regex(/^\d{13}$/).nullable(),
  brand: z.enum(['kretz', 'systel']).nullable(),
  amount: z.number().int().positive().max(99_999_999),
  articles: z.number().int().min(0).max(99).nullable(),
  confirmedKey: z.string().max(200).nullable().optional(),
  confirmedNote: z.string().max(300).nullable().optional(),
  rejectedKeys: z.array(z.string().max(200)).max(50).optional(),
  explained: explanationSchema.nullable().optional(),
})

const shiftIdSchema = z.string().min(1).max(128)
const getSchema = z.object({ shiftId: shiftIdSchema })
const problemSchema = z.object({
  kind: z.enum(['no_sale', 'doubtful', 'no_talon', 'explained']),
  amount: z.number().min(0).max(99_999_999),
  at: z.string().min(1).max(40),
  manual: z.boolean().optional(),
  reason: z.enum(['cancelled', 'mistake', 'other']).optional(),
  note: z.string().max(200).nullable().optional(),
  byName: z.string().max(100).nullable().optional(),
})
const countsSchema = z.object({
  talonCount: z.number().int().min(0),
  green: z.number().int().min(0),
  doubtful: z.number().int().min(0),
  noSale: z.number().int().min(0),
  salesWithoutTalon: z.number().int().min(0),
  explained: z.number().int().min(0).optional(),
})
const problemsSchema = z.array(problemSchema).max(MAX_ENTRIES * 2)
const saveSchema = z.object({
  shiftId: shiftIdSchema,
  storeId: z.string().min(1).max(128).nullable().optional(),
  entries: z.array(entrySchema).max(MAX_ENTRIES),
  /** Lo revisado hasta ahora: el Historial lo muestra como «en curso». */
  counts: countsSchema.optional(),
  problems: problemsSchema.optional(),
  /** Se pausó o se cerró la ventana: el resumen sube a la nube. */
  pause: z.boolean().optional(),
})
const finishSchema = saveSchema.extend({
  counts: countsSchema,
  problems: problemsSchema,
})

function summaryOf(
  db: Db,
  session: Pick<ActiveSession, 'userId' | 'displayName'>,
  at: string,
  counts: z.infer<typeof countsSchema>,
  problems: z.infer<typeof problemsSchema>,
  inProgress: boolean,
): TalonControlSummary {
  return {
    doneBy: session.userId,
    doneByName: sessionAuthorName(db, session) ?? 'Sin nombre',
    doneAt: at,
    ...counts,
    problems,
    ...(inProgress ? { inProgress: true } : {}),
  }
}

function invalid(error: z.ZodError, tag: string): IpcResult<never> {
  log.error(`[ipc:${tag}] Payload inválido`, error)
  return { ok: false, error: 'Datos del control de talones inválidos.', code: 'INVALID_PAYLOAD' }
}

function schedulePush(): void {
  try {
    pushUnsyncedTalonControls(getBusinessConfig().tenant_id).catch(err => (
      log.warn('[talonControl] subir el control falló', err)
    ))
  } catch (err) {
    log.warn('[talonControl] subida omitida', err)
  }
}

type Db = ReturnType<typeof getDb>

type SaveInput = z.infer<typeof saveSchema>

/**
 * Pone el nombre de quien explicó cada talón. Una explicación que ya estaba
 * guardada conserva su nombre (pudo explicarla otra cajera); una nueva lleva
 * el de la sesión. Los problemas «explicado» del resumen toman el mismo nombre.
 */
function stampExplanations<T extends Pick<SaveInput, 'shiftId' | 'entries' | 'problems'>>(
  db: Db,
  session: Pick<ActiveSession, 'userId' | 'displayName'>,
  input: T,
): { input: T; explainedBy: Record<string, string> } {
  if (!input.entries.some(entry => entry.explained)) return { input, explainedBy: {} }
  const row = db.select({ entriesJson: talonControls.entriesJson }).from(talonControls)
    .where(eq(talonControls.shiftId, input.shiftId)).get()
  const stored = new Map(parseTalonEntries(row?.entriesJson ?? null).map(entry => [entry.id, entry]))
  const author = sessionAuthorName(db, session) ?? 'Sin nombre'
  const explainedBy: Record<string, string> = {}
  const entries = input.entries.map(entry => {
    if (!entry.explained) return entry
    const before = stored.get(entry.id)?.explained
    const byName = before && before.at === entry.explained.at && before.byName ? before.byName : author
    explainedBy[entry.id] = byName
    return { ...entry, explained: { ...entry.explained, byName } }
  })
  const problems = input.problems?.map(problem => {
    if (problem.kind !== 'explained') return problem
    const match = entries.find(entry => entry.explained && entry.scannedAt === problem.at && entry.amount === problem.amount)
    return match ? { ...problem, byName: explainedBy[match.id] } : problem
  })
  return { input: { ...input, entries, ...(problems ? { problems } : {}) }, explainedBy }
}

/** Guarda el borrador. Si no existía, anota quién lo empezó. */
function upsertDraft(
  db: Db,
  input: z.infer<typeof saveSchema>,
  session: Pick<ActiveSession, 'userId' | 'displayName'>,
  at: string,
  extra: Partial<typeof talonControls.$inferInsert> = {},
): void {
  const entriesJson = JSON.stringify(input.entries)
  const existing = db.select({ shiftId: talonControls.shiftId }).from(talonControls)
    .where(eq(talonControls.shiftId, input.shiftId)).get()
  if (existing) {
    db.update(talonControls).set({ entriesJson, updatedAt: at, ...extra })
      .where(eq(talonControls.shiftId, input.shiftId)).run()
    return
  }
  db.insert(talonControls).values({
    shiftId: input.shiftId,
    storeId: input.storeId ?? null,
    status: 'draft',
    entriesJson,
    summaryJson: null,
    startedBy: session.userId,
    startedByName: sessionAuthorName(db, session),
    startedAt: at,
    updatedAt: at,
    syncedAt: null,
    ...extra,
  }).run()
}

/**
 * El resumen guardado de varios turnos, para el historial: el terminado o el
 * que está en curso. Un borrador de antes de guardar resumen solo dice cuántos
 * talones lleva (los verdes y demás se ven al abrir el control).
 */
export function talonSummariesByShift(db: Db, shiftIds: readonly string[]): Map<string, TalonControlSummary> {
  const map = new Map<string, TalonControlSummary>()
  if (shiftIds.length === 0) return map
  const rows = db.select({
    shiftId: talonControls.shiftId,
    summaryJson: talonControls.summaryJson,
    entriesJson: talonControls.entriesJson,
    startedBy: talonControls.startedBy,
    startedByName: talonControls.startedByName,
    updatedAt: talonControls.updatedAt,
  })
    .from(talonControls)
    .where(inArray(talonControls.shiftId, [...shiftIds]))
    .all()
  for (const row of rows) {
    const summary = parseTalonSummary(row.summaryJson)
    if (summary) {
      map.set(row.shiftId, summary)
      continue
    }
    const talonCount = parseTalonEntries(row.entriesJson).length
    if (talonCount === 0) continue
    map.set(row.shiftId, {
      doneBy: row.startedBy ?? '',
      doneByName: row.startedByName ?? 'Sin nombre',
      doneAt: row.updatedAt,
      talonCount,
      green: 0,
      doubtful: 0,
      noSale: 0,
      salesWithoutTalon: 0,
      problems: [],
      inProgress: true,
    })
  }
  return map
}

export function registerTalonControlHandlers(): void {
  ipcMain.handle(IPC.TALON_CONTROL_GET, (_event, payload: unknown): IpcResult<TalonControlState | null> => {
    const parsed = getSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error, 'talon-control-get')
    if (!getActiveSession()) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const row = getDb().select().from(talonControls).where(eq(talonControls.shiftId, parsed.data.shiftId)).get()
      schedulePush()
      if (!row) return { ok: true, data: null }
      return {
        ok: true,
        data: {
          shiftId: row.shiftId,
          status: row.status,
          entries: parseTalonEntries(row.entriesJson),
          summary: parseTalonSummary(row.summaryJson),
          startedByName: row.startedByName ?? null,
          updatedAt: row.updatedAt,
        },
      }
    } catch (err) {
      log.error('[ipc:talon-control-get] Error inesperado', err)
      return { ok: false, error: 'No se pudo leer el control de talones.' }
    }
  })

  ipcMain.handle(IPC.TALON_CONTROL_SAVE, (_event, payload: unknown): IpcResult<{ explainedBy: Record<string, string> }> => {
    const parsed = saveSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error, 'talon-control-save')
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      const at = new Date().toISOString()
      const { input, explainedBy } = stampExplanations(db, session, parsed.data)
      const { counts, problems, pause } = input
      const extra: Partial<typeof talonControls.$inferInsert> = counts
        ? {
            status: 'draft',
            summaryJson: JSON.stringify(summaryOf(db, session, at, counts, problems ?? [], true)),
            syncedAt: null,
          }
        : {}
      upsertDraft(db, input, session, at, extra)
      if (pause) schedulePush()
      return { ok: true, data: { explainedBy } }
    } catch (err) {
      log.error('[ipc:talon-control-save] Error inesperado', err)
      return { ok: false, error: 'No se pudo guardar el talón. Volvé a escanearlo.' }
    }
  })

  ipcMain.handle(IPC.TALON_CONTROL_FINISH, (_event, payload: unknown): IpcResult<TalonControlSummary> => {
    const parsed = finishSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error, 'talon-control-finish')
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      const at = new Date().toISOString()
      const { input } = stampExplanations(db, session, parsed.data)
      const summary = summaryOf(db, session, at, input.counts, input.problems, false)
      db.transaction(tx => {
        upsertDraft(tx as unknown as Db, input, session, at, {
          status: 'done',
          summaryJson: JSON.stringify(summary),
          syncedAt: null,
        })
      })
      schedulePush()
      log.info('[ipc:talon-control-finish] Control de talones terminado', {
        shiftId: parsed.data.shiftId, by: session.userId, ...parsed.data.counts,
      })
      return { ok: true, data: summary }
    } catch (err) {
      log.error('[ipc:talon-control-finish] Error inesperado', err)
      return { ok: false, error: 'No se pudo guardar el control.' }
    }
  })

  // Turnos que se pueden controlar desde la caja: los últimos cerrados de este local.
  ipcMain.handle(IPC.TALON_CONTROL_SHIFTS, (): IpcResult<TalonShiftOption[]> => {
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      const rows = db.select({
        id: shifts.id,
        shiftType: shifts.shiftType,
        startedAt: shifts.startedAt,
        closedAt: shifts.closedAt,
        cashierName: users.name,
      })
        .from(shifts)
        .leftJoin(users, eq(shifts.userId, users.id))
        .where(and(eq(shifts.storeId, session.storeId), isNotNull(shifts.closedAt)))
        .orderBy(desc(shifts.startedAt))
        .limit(10)
        .all()
      const controls = rows.length > 0
        ? db.select({ shiftId: talonControls.shiftId, status: talonControls.status, entriesJson: talonControls.entriesJson })
          .from(talonControls).where(inArray(talonControls.shiftId, rows.map(row => row.id))).all()
        : []
      const byShift = new Map(controls.map(row => [row.shiftId, row]))
      return {
        ok: true,
        data: rows.map(row => {
          const control = byShift.get(row.id)
          return {
            shiftId: row.id,
            shiftType: row.shiftType,
            startedAt: row.startedAt,
            closedAt: row.closedAt,
            cashierName: row.cashierName ?? null,
            controlStatus: control ? control.status : 'none',
            talonCount: control ? parseTalonEntries(control.entriesJson).length : 0,
          }
        }),
      }
    } catch (err) {
      log.error('[ipc:talon-control-shifts] Error inesperado', err)
      return { ok: false, error: 'No se pudieron leer los turnos.' }
    }
  })
}
