/**
 * Corregir o anular un ingreso de efectivo (aporte o «Efectivo por digital»).
 *
 * - Turno abierto: la cajera lo corrige o lo anula desde la ventana de Ingreso.
 * - Turno cerrado (esta semana y la anterior): se corrige el importe desde el
 *   historial. Anular ya existía (`VOID_CLOSED_SHIFT_EXPENSE`).
 *
 * Corregir no pisa el número: anula el ingreso original (queda tachado, con
 * motivo y quién) y crea uno nuevo con el importe correcto. Así se ve qué cambió.
 * En un turno cerrado queda además una corrección del turno, con el tipo
 * `void_expense` que las reglas de la nube ya aceptan.
 */
import { ipcMain } from 'electron'
import { z } from 'zod'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { and, asc, eq } from 'drizzle-orm'
import {
  INJECT_FIX_REASON_MAX,
  SHIFT_REVISION_REASON_MAX,
  SHIFT_REVISION_REASON_MIN,
  coerceInjectReason,
  digitalCashSurcharge,
  injectHistoryLabel,
} from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { shiftMoneyFigures } from '../db/shiftMoney'
import { expenses, users } from '../db/schema'
import { getActiveSession, type ActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { sessionAuthorName } from '../lib/sessionAuthor'
import { pushUnsyncedExpenses } from '../licensing/expenseSync'
import { invalidateSummaryWeek } from '../summary/summaryWeekCache'
import { correctableShift, recordShiftRevision, scheduleRevisionPushes } from './shiftRevision.handler'
import { formatARS } from '../../src/lib/datetime'
import type { IpcResult, ShiftInjectRow } from '../../src/types/hw-api'

type Db = ReturnType<typeof getDb>
type ExpenseRowDb = typeof expenses.$inferSelect

const reasonSchema = z.string().trim().min(SHIFT_REVISION_REASON_MIN).max(SHIFT_REVISION_REASON_MAX)
/** Turno abierto: el motivo es corto. El turno cerrado (admin) sigue con el tope largo. */
const openShiftReasonSchema = z.string().trim().min(SHIFT_REVISION_REASON_MIN).max(INJECT_FIX_REASON_MAX)
const amountSchema = z.number().int().positive().max(999_999_999)

const voidSchema = z.object({ id: z.string().min(1).max(128), reason: openShiftReasonSchema })
const correctSchema = z.object({ id: z.string().min(1).max(128), amount: amountSchema, reason: openShiftReasonSchema })
const correctClosedSchema = z.object({
  shiftId: z.string().min(1).max(128),
  expenseId: z.string().min(1).max(128),
  amount: amountSchema,
  reason: reasonSchema,
})

function invalid(error: z.ZodError): IpcResult<never> {
  const field = error.issues[0]?.path[0]
  if (field === 'reason') {
    if (error.issues[0]?.code === 'too_big') {
      return { ok: false, error: 'El motivo es demasiado largo. Resumilo un poco.', code: 'REASON_TOO_LONG' }
    }
    return { ok: false, error: `Escribí el motivo (al menos ${SHIFT_REVISION_REASON_MIN} letras).`, code: 'REASON_REQUIRED' }
  }
  if (field === 'amount') return { ok: false, error: 'Escribí el importe correcto. Tiene que ser más que cero.', code: 'INVALID_AMOUNT' }
  return { ok: false, error: 'Datos inválidos.', code: 'INVALID_PAYLOAD' }
}

function toRow(row: ExpenseRowDb, createdByName: string | null): ShiftInjectRow {
  return {
    id: row.id,
    amount: Number(row.amount),
    injectReason: coerceInjectReason(row.injectReason),
    surchargePercent: row.surchargePercent ?? null,
    surchargeAmount: row.surchargeAmount ?? null,
    notes: row.notes,
    createdAt: row.createdAt,
    createdByName,
    voidedAt: row.voidedAt,
    voidedByName: row.voidedByName,
    voidedReason: row.voidedReason,
  }
}

function injectLabel(row: Pick<ExpenseRowDb, 'injectReason' | 'concept' | 'amount'>): string {
  return `${injectHistoryLabel(coerceInjectReason(row.injectReason), row.concept)} · ${formatARS(Number(row.amount))}`
}

/** Ingresos del turno, anulados incluidos, del más viejo al más nuevo. */
export function listShiftInjects(db: Db, shiftId: string): ShiftInjectRow[] {
  return db.select({ row: expenses, createdByName: users.name }).from(expenses)
    .leftJoin(users, eq(expenses.createdBy, users.id))
    .where(and(eq(expenses.shiftId, shiftId), eq(expenses.kind, 'inject')))
    .orderBy(asc(expenses.createdAt))
    .all()
    .map(r => toRow(r.row, r.createdByName))
}

/**
 * Anula el ingreso original y crea el corregido. Devuelve el id nuevo.
 * Corre dentro de una transacción del llamador.
 */
function replaceInject(
  tx: Pick<Db, 'insert' | 'update'>,
  original: ExpenseRowDb,
  amount: number,
  reason: string,
  session: Pick<ActiveSession, 'userId'>,
  authorName: string | null,
  at: string,
): string {
  const id = uuidv4()
  // El corregido lleva el mismo % que el original, sobre el importe nuevo.
  const surcharge = original.surchargePercent == null
    ? null
    : digitalCashSurcharge(amount, original.surchargePercent)
  tx.update(expenses).set({
    voidedAt: at,
    voidedBy: session.userId,
    voidedByName: authorName,
    voidedReason: `Corregido a ${formatARS(amount)}: ${reason}`.slice(0, SHIFT_REVISION_REASON_MAX),
    syncedAt: null,
  }).where(eq(expenses.id, original.id)).run()
  tx.insert(expenses).values({
    id,
    storeId: original.storeId,
    shiftId: original.shiftId,
    kind: 'inject',
    concept: original.concept,
    injectReason: original.injectReason,
    providerId: null,
    amount,
    surchargePercent: surcharge?.percent ?? null,
    surchargeAmount: surcharge?.surcharge ?? null,
    notes: original.notes,
    createdAt: at,
    createdBy: session.userId,
    syncedAt: null,
  }).run()
  return id
}

function pushExpensesSoon(tag: string): void {
  try {
    pushUnsyncedExpenses(getBusinessConfig().tenant_id).catch(err =>
      log.warn(`[${tag}] subir ingresos falló (no bloqueante)`, err),
    )
  } catch (err) {
    log.warn(`[${tag}] subida omitida`, err)
  }
}

/** Ingreso vigente del turno abierto de esta sesión, o el error para mostrar. */
function openShiftInject(db: Db, id: string, shiftId: string):
  | { ok: true; row: ExpenseRowDb }
  | { ok: false; error: string; code: string } {
  const row = db.select().from(expenses).where(eq(expenses.id, id)).get()
  if (!row || row.kind !== 'inject' || row.shiftId !== shiftId) {
    return { ok: false, error: 'Ese ingreso no es de este turno.', code: 'NOT_FOUND' }
  }
  if (row.voidedAt) return { ok: false, error: 'Ese ingreso ya está anulado.', code: 'ALREADY_VOIDED' }
  return { ok: true, row }
}

export function registerInjectCorrectionHandlers(): void {
  ipcMain.handle(IPC.LIST_SHIFT_INJECTS, (): IpcResult<ShiftInjectRow[]> => {
    const session = getActiveSession()
    if (!session?.shiftId) return { ok: true, data: [] }
    try {
      return { ok: true, data: listShiftInjects(getDb(), session.shiftId) }
    } catch (err) {
      log.error('[ipc:list-shift-injects] Error inesperado', err)
      return { ok: false, error: 'No se pudieron leer los ingresos.' }
    }
  })

  ipcMain.handle(IPC.VOID_SHIFT_INJECT, (_event, payload: unknown): IpcResult => {
    const parsed = voidSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error)
    const session = getActiveSession()
    if (!session?.shiftId) return { ok: false, error: 'No hay turno abierto.', code: 'NO_SHIFT' }
    try {
      const db = getDb()
      const found = openShiftInject(db, parsed.data.id, session.shiftId)
      if (!found.ok) return found
      db.update(expenses).set({
        voidedAt: new Date().toISOString(),
        voidedBy: session.userId,
        voidedByName: sessionAuthorName(db, session),
        voidedReason: parsed.data.reason,
        syncedAt: null,
      }).where(eq(expenses.id, found.row.id)).run()
      pushExpensesSoon('ipc:void-shift-inject')
      log.info('[ipc:void-shift-inject] Ingreso anulado', { id: found.row.id })
      return { ok: true, data: undefined }
    } catch (err) {
      log.error('[ipc:void-shift-inject] Error inesperado', err)
      return { ok: false, error: 'No se pudo anular el ingreso.' }
    }
  })

  ipcMain.handle(IPC.CORRECT_SHIFT_INJECT, (_event, payload: unknown): IpcResult<{ id: string }> => {
    const parsed = correctSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error)
    const session = getActiveSession()
    if (!session?.shiftId) return { ok: false, error: 'No hay turno abierto.', code: 'NO_SHIFT' }
    try {
      const db = getDb()
      const found = openShiftInject(db, parsed.data.id, session.shiftId)
      if (!found.ok) return found
      if (Number(found.row.amount) === parsed.data.amount) {
        return { ok: false, error: 'Es el mismo importe que ya estaba.', code: 'SAME_AMOUNT' }
      }
      const at = new Date().toISOString()
      const authorName = sessionAuthorName(db, session)
      let id = ''
      db.transaction(tx => {
        id = replaceInject(tx, found.row, parsed.data.amount, parsed.data.reason, session, authorName, at)
      })
      pushExpensesSoon('ipc:correct-shift-inject')
      log.info('[ipc:correct-shift-inject] Ingreso corregido', { from: found.row.id, to: id, amount: parsed.data.amount })
      return { ok: true, data: { id } }
    } catch (err) {
      log.error('[ipc:correct-shift-inject] Error inesperado', err)
      return { ok: false, error: 'No se pudo corregir el ingreso.' }
    }
  })

  ipcMain.handle(IPC.CORRECT_CLOSED_SHIFT_INJECT, (_event, payload: unknown): IpcResult<{ id: string }> => {
    const parsed = correctClosedSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error)
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      const shift = correctableShift(db, parsed.data.shiftId)
      if (!shift.ok) return shift
      const original = db.select().from(expenses).where(eq(expenses.id, parsed.data.expenseId)).get()
      if (!original || original.kind !== 'inject' || original.shiftId !== shift.shift.id) {
        return { ok: false, error: 'Ese ingreso no está en esta PC o no es de este turno.', code: 'NOT_FOUND' }
      }
      if (original.voidedAt) return { ok: false, error: 'Ese ingreso ya está anulado.', code: 'ALREADY_VOIDED' }
      if (Number(original.amount) === parsed.data.amount) {
        return { ok: false, error: 'Es el mismo importe que ya estaba.', code: 'SAME_AMOUNT' }
      }
      const at = new Date().toISOString()
      const authorName = sessionAuthorName(db, session)
      let id = ''
      db.transaction(tx => {
        const moneyBefore = shiftMoneyFigures(tx, shift.shift.id)
        id = replaceInject(tx, original, parsed.data.amount, parsed.data.reason, session, authorName, at)
        recordShiftRevision(tx, {
          shift: shift.shift,
          kind: 'void_expense',
          reason: parsed.data.reason,
          beforeText: injectLabel(original),
          afterText: `Corregido a ${formatARS(parsed.data.amount)}`,
          refId: original.id,
          session,
          at,
          moneyBefore,
        })
      })
      invalidateSummaryWeek(db, shift.shift.storeId, shift.shift.startedAt)
      scheduleRevisionPushes({ expenses: true })
      log.info('[ipc:correct-closed-shift-inject] Ingreso corregido en un turno cerrado', { from: original.id, to: id })
      return { ok: true, data: { id } }
    } catch (err) {
      log.error('[ipc:correct-closed-shift-inject] Error inesperado', err)
      return { ok: false, error: 'No se pudo corregir el ingreso.' }
    }
  })
}
