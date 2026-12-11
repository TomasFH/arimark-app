/**
 * Correcciones de un turno cerrado (B3): anular una venta, agregar un gasto
 * olvidado, anular un gasto y listar lo corregido.
 *
 * La ficha sellada no se reescribe. Cada corrección queda en `shift_revisions`
 * con motivo, quién, cuándo, y cómo estaba y cómo quedó. Si toca un fiado o un
 * proveedor, el efecto va a esa cuenta con un movimiento nuevo.
 * La cajera y el admin corrigen turnos de la semana en curso y de la anterior.
 */
import { ipcMain } from 'electron'
import { z } from 'zod'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { and, asc, eq, isNull } from 'drizzle-orm'
import {
  SHIFT_REVISION_REASON_MAX,
  SHIFT_REVISION_REASON_MIN,
  isShiftCorrectable,
  type ShiftRevisionKind,
  type ShiftRevisionView,
} from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { expenses, merchandiseIntakes, providerDebtEvents, salePayments, sales, shiftRevisions, shifts } from '../db/schema'
import { getActiveSession, type ActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { sessionAuthorName } from '../lib/sessionAuthor'
import { invalidateSummaryWeek } from '../summary/summaryWeekCache'
import { pullShiftRevisions, pushUnsyncedShiftRevisions } from '../licensing/shiftRevisionSync'
import { pushUnsyncedExpenses } from '../licensing/expenseSync'
import { pushUnsyncedDebtEvents } from '../licensing/providerSync'
import { pushUnsyncedSales } from '../licensing/saleSync'
import { isFirebaseAvailable } from '../licensing/firebase'
import { cancelConfirmedSale } from './sale.handler'
import { formatARS } from '../../src/lib/datetime'
import type { IpcResult } from '../../src/types/hw-api'

type Db = ReturnType<typeof getDb>
type ShiftRow = typeof shifts.$inferSelect

const reasonSchema = z.string().trim().min(SHIFT_REVISION_REASON_MIN).max(SHIFT_REVISION_REASON_MAX)

const listSchema = z.object({ shiftId: z.string().min(1).max(128) })
const voidSaleSchema = z.object({ shiftId: z.string().min(1).max(128), saleId: z.string().uuid(), reason: reasonSchema })
/**
 * La forma de pago es opcional: la corrección puede ser al día siguiente y la
 * cajera puede no acordarse. Sin elegir, o «No sé», va a `unknown`
 * («Sin saber el medio»): suma en lo vendido, no en el efectivo ni en lo digital.
 */
const closedSaleMethod = z.enum(['cash', 'debit', 'wallet', 'credit', 'unknown'])
const addSaleSchema = z.object({
  shiftId: z.string().min(1).max(128),
  amount: z.number().int().positive().max(999_999_999),
  method: closedSaleMethod.optional(),
  reason: reasonSchema,
})
const changeSaleMethodSchema = z.object({
  shiftId: z.string().min(1).max(128),
  saleId: z.string().uuid(),
  method: closedSaleMethod,
  reason: reasonSchema,
})

const SALE_METHOD_LABEL: Record<z.infer<typeof closedSaleMethod>, string> = {
  cash: 'efectivo',
  debit: 'débito',
  wallet: 'billetera',
  credit: 'crédito',
  unknown: 'sin saber el medio',
}
const addExpenseSchema = z.object({
  shiftId: z.string().min(1).max(128),
  concept: z.string().trim().min(1).max(80),
  amount: z.number().int().positive().max(999_999_999),
  reason: reasonSchema,
})
const voidExpenseSchema = z.object({ shiftId: z.string().min(1).max(128), expenseId: z.string().min(1).max(128), reason: reasonSchema })

/** Error de payload: si falta el motivo, lo dice. */
function invalid(error: z.ZodError, tag: string): IpcResult<never> {
  log.error(`[ipc:${tag}] Payload inválido`, error)
  const missingReason = error.issues.some(issue => issue.path[0] === 'reason')
  return missingReason
    ? { ok: false, error: 'Escribí el motivo de la corrección.', code: 'REASON_REQUIRED' }
    : { ok: false, error: 'Datos de la corrección inválidos.', code: 'INVALID_PAYLOAD' }
}

/** El turno existe en esta PC, está cerrado y está dentro de las dos semanas. */
export function correctableShift(db: Db, shiftId: string, now: Date = new Date()):
  | { ok: true; shift: ShiftRow }
  | { ok: false; error: string; code: string } {
  const shift = db.select().from(shifts).where(eq(shifts.id, shiftId)).get()
  if (!shift) return { ok: false, error: 'Turno no encontrado en esta PC.', code: 'NOT_FOUND' }
  if (!shift.closedAt) return { ok: false, error: 'Ese turno sigue abierto: se corrige desde la caja.', code: 'SHIFT_OPEN' }
  if (!isShiftCorrectable({ startedAt: shift.startedAt, closedAt: shift.closedAt }, now)) {
    return { ok: false, error: 'Solo se corrigen turnos de esta semana y de la anterior.', code: 'TOO_OLD' }
  }
  return { ok: true, shift }
}

/** Anota una corrección. Va dentro de la misma transacción que el cambio. */
export function recordShiftRevision(
  db: Pick<Db, 'insert' | 'select'>,
  input: {
    shift: Pick<ShiftRow, 'id' | 'storeId'>
    kind: ShiftRevisionKind
    reason: string
    beforeText: string | null
    afterText: string | null
    refId: string | null
    session: Pick<ActiveSession, 'userId' | 'displayName'>
    at: string
  },
): string {
  const id = uuidv4()
  db.insert(shiftRevisions).values({
    id,
    shiftId: input.shift.id,
    storeId: input.shift.storeId,
    kind: input.kind,
    reason: input.reason,
    beforeText: input.beforeText,
    afterText: input.afterText,
    refId: input.refId,
    createdBy: input.session.userId,
    createdByName: sessionAuthorName(db as Db, input.session),
    createdAt: input.at,
    syncedAt: null,
  }).run()
  return id
}

/** Sube en segundo plano. Un fallo no deshace lo guardado. */
export function scheduleRevisionPushes(opts: { expenses?: boolean; debts?: boolean; sales?: boolean } = {}): void {
  try {
    const tenant = getBusinessConfig().tenant_id
    pushUnsyncedShiftRevisions(tenant).catch(err => log.warn('[shiftRevision] subir correcciones falló', err))
    if (opts.sales) pushUnsyncedSales(tenant).catch(err => log.warn('[shiftRevision] subir ventas falló', err))
    if (opts.expenses) pushUnsyncedExpenses(tenant).catch(err => log.warn('[shiftRevision] subir gastos falló', err))
    if (opts.debts) pushUnsyncedDebtEvents(tenant).catch(err => log.warn('[shiftRevision] subir deudas falló', err))
  } catch (err) {
    log.warn('[shiftRevision] subida omitida', err)
  }
}

function expenseLabel(row: { concept: string | null; amount: number }): string {
  return `${row.concept?.trim() || 'Gasto'} · ${formatARS(row.amount)}`
}

export function registerShiftRevisionHandlers(): void {
  ipcMain.handle(IPC.LIST_SHIFT_REVISIONS, async (_event, payload: unknown): Promise<IpcResult<ShiftRevisionView[]>> => {
    const parsed = listSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error, 'list-shift-revisions')
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    const db = getDb()
    if (isFirebaseAvailable()) {
      try {
        await pullShiftRevisions(getBusinessConfig().tenant_id, parsed.data.shiftId)
      } catch (err) {
        log.warn('[ipc:list-shift-revisions] No se pudieron bajar las correcciones', err)
      }
    }
    const rows = db.select().from(shiftRevisions)
      .where(eq(shiftRevisions.shiftId, parsed.data.shiftId))
      .orderBy(asc(shiftRevisions.createdAt))
      .all()
    return {
      ok: true,
      data: rows.map(row => ({
        id: row.id,
        shiftId: row.shiftId,
        kind: row.kind,
        reason: row.reason,
        before: row.beforeText,
        after: row.afterText,
        createdByName: row.createdByName,
        createdAt: row.createdAt,
      })),
    }
  })

  ipcMain.handle(IPC.VOID_CLOSED_SHIFT_SALE, (_event, payload: unknown): IpcResult => {
    const parsed = voidSaleSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error, 'void-closed-shift-sale')
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      const found = correctableShift(db, parsed.data.shiftId)
      if (!found.ok) return found
      const sale = db.select({ id: sales.id, shiftId: sales.shiftId, total: sales.total, status: sales.status })
        .from(sales).where(eq(sales.id, parsed.data.saleId)).get()
      if (!sale || sale.shiftId !== found.shift.id) {
        return { ok: false, error: 'Esa venta no está en esta PC o no es de este turno.', code: 'NOT_FOUND' }
      }
      const result = cancelConfirmedSale(db, sale.id, {
        userId: session.userId,
        displayName: session.displayName,
        shiftId: session.shiftId,
        fiadoNote: `Venta anulada al corregir el turno: ${parsed.data.reason}`.slice(0, 500),
      })
      if (!result.ok) return result
      const at = new Date().toISOString()
      recordShiftRevision(db, {
        shift: found.shift,
        kind: 'void_sale',
        reason: parsed.data.reason,
        beforeText: `Venta de ${formatARS(sale.total)}`,
        afterText: 'Anulada',
        refId: sale.id,
        session,
        at,
      })
      invalidateSummaryWeek(db, found.shift.storeId, found.shift.startedAt)
      scheduleRevisionPushes()
      log.info('[ipc:void-closed-shift-sale] Venta anulada en un turno cerrado', { saleId: sale.id, by: session.userId })
      return { ok: true, data: undefined }
    } catch (err) {
      log.error('[ipc:void-closed-shift-sale] Error inesperado', err)
      return { ok: false, error: 'No se pudo anular la venta.' }
    }
  })

  ipcMain.handle(IPC.ADD_CLOSED_SHIFT_SALE, (_event, payload: unknown): IpcResult<{ id: string }> => {
    const parsed = addSaleSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error, 'add-closed-shift-sale')
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      const found = correctableShift(db, parsed.data.shiftId)
      if (!found.ok) return found
      const { amount, reason } = parsed.data
      const method = parsed.data.method ?? 'unknown'
      const id = uuidv4()
      const at = new Date().toISOString()
      // Entra con la hora del cierre: el turno y el día no cambian. Cuándo se cargó, en la corrección.
      const saleAt = found.shift.closedAt ?? at
      db.transaction(tx => {
        tx.insert(sales).values({
          id,
          storeId: found.shift.storeId,
          shiftId: found.shift.id,
          total: amount,
          isDebt: false,
          status: 'confirmed',
          manualEntry: true,
          notes: `Venta olvidada, agregada al corregir el turno: ${reason}`.slice(0, 500),
          createdAt: saleAt,
          createdBy: session.userId,
          syncedAt: null,
        }).run()
        tx.insert(salePayments).values({
          id: uuidv4(),
          saleId: id,
          paymentMethod: method,
          amount,
          createdAt: saleAt,
          createdBy: session.userId,
        }).run()
        recordShiftRevision(tx, {
          shift: found.shift,
          kind: 'add_sale',
          reason,
          beforeText: null,
          afterText: method === 'unknown'
            ? `Venta de ${formatARS(amount)}, sin saber el medio`
            : `Venta de ${formatARS(amount)} en ${SALE_METHOD_LABEL[method]}`,
          refId: id,
          session,
          at,
        })
      })
      invalidateSummaryWeek(db, found.shift.storeId, found.shift.startedAt)
      scheduleRevisionPushes({ sales: true })
      log.info('[ipc:add-closed-shift-sale] Venta agregada a un turno cerrado', { id, shiftId: found.shift.id, method })
      return { ok: true, data: { id } }
    } catch (err) {
      log.error('[ipc:add-closed-shift-sale] Error inesperado', err)
      return { ok: false, error: 'No se pudo agregar la venta.' }
    }
  })

  // Si después aparece el medio de una venta (por ejemplo, en el posnet), se cambia.
  // Solo ventas de un solo medio, sin fiado ni proveedor: las que carga «Agregar venta olvidada».
  ipcMain.handle(IPC.CHANGE_CLOSED_SHIFT_SALE_METHOD, (_event, payload: unknown): IpcResult => {
    const parsed = changeSaleMethodSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error, 'change-closed-shift-sale-method')
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      const found = correctableShift(db, parsed.data.shiftId)
      if (!found.ok) return found
      const sale = db.select({ id: sales.id, shiftId: sales.shiftId, status: sales.status, isDebt: sales.isDebt })
        .from(sales).where(eq(sales.id, parsed.data.saleId)).get()
      if (!sale || sale.shiftId !== found.shift.id) {
        return { ok: false, error: 'Esa venta no está en esta PC o no es de este turno.', code: 'NOT_FOUND' }
      }
      if (sale.status !== 'confirmed') return { ok: false, error: 'Esa venta está anulada.', code: 'CANCELLED' }
      const payments = db.select().from(salePayments).where(eq(salePayments.saleId, sale.id)).all()
      const payment = payments[0]
      if (sale.isDebt || payments.length !== 1 || !payment || payment.paymentMethod === 'provider') {
        return { ok: false, error: 'Solo se cambia el medio de una venta pagada con un solo medio.', code: 'NOT_SIMPLE' }
      }
      const before = payment.paymentMethod as z.infer<typeof closedSaleMethod>
      const { method, reason } = parsed.data
      if (before === method) return { ok: false, error: 'La venta ya tiene esa forma de pago.', code: 'SAME_METHOD' }
      const at = new Date().toISOString()
      db.transaction(tx => {
        tx.update(salePayments).set({ paymentMethod: method }).where(eq(salePayments.id, payment.id)).run()
        tx.update(sales).set({ syncedAt: null }).where(eq(sales.id, sale.id)).run()
        recordShiftRevision(tx, {
          shift: found.shift,
          kind: 'sale_method',
          reason,
          beforeText: `${formatARS(payment.amount)} ${before === 'unknown' ? 'sin saber el medio' : `en ${SALE_METHOD_LABEL[before]}`}`,
          afterText: method === 'unknown' ? 'Sin saber el medio' : `En ${SALE_METHOD_LABEL[method]}`,
          refId: sale.id,
          session,
          at,
        })
      })
      invalidateSummaryWeek(db, found.shift.storeId, found.shift.startedAt)
      scheduleRevisionPushes({ sales: true })
      log.info('[ipc:change-closed-shift-sale-method] Forma de pago cambiada', { saleId: sale.id, before, method, by: session.userId })
      return { ok: true, data: undefined }
    } catch (err) {
      log.error('[ipc:change-closed-shift-sale-method] Error inesperado', err)
      return { ok: false, error: 'No se pudo cambiar la forma de pago.' }
    }
  })

  ipcMain.handle(IPC.ADD_CLOSED_SHIFT_EXPENSE, (_event, payload: unknown): IpcResult<{ id: string }> => {
    const parsed = addExpenseSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error, 'add-closed-shift-expense')
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      const found = correctableShift(db, parsed.data.shiftId)
      if (!found.ok) return found
      const id = uuidv4()
      const at = new Date().toISOString()
      db.transaction(tx => {
        tx.insert(expenses).values({
          id,
          storeId: found.shift.storeId,
          shiftId: found.shift.id,
          kind: 'expense',
          concept: parsed.data.concept,
          providerId: null,
          amount: parsed.data.amount,
          notes: `Agregado al corregir el turno: ${parsed.data.reason}`.slice(0, 500),
          createdAt: at,
          createdBy: session.userId,
          syncedAt: null,
        }).run()
        recordShiftRevision(tx, {
          shift: found.shift,
          kind: 'add_expense',
          reason: parsed.data.reason,
          beforeText: null,
          afterText: expenseLabel({ concept: parsed.data.concept, amount: parsed.data.amount }),
          refId: id,
          session,
          at,
        })
      })
      invalidateSummaryWeek(db, found.shift.storeId, found.shift.startedAt)
      scheduleRevisionPushes({ expenses: true })
      log.info('[ipc:add-closed-shift-expense] Gasto agregado a un turno cerrado', { id, shiftId: found.shift.id })
      return { ok: true, data: { id } }
    } catch (err) {
      log.error('[ipc:add-closed-shift-expense] Error inesperado', err)
      return { ok: false, error: 'No se pudo agregar el gasto.' }
    }
  })

  ipcMain.handle(IPC.VOID_CLOSED_SHIFT_EXPENSE, (_event, payload: unknown): IpcResult => {
    const parsed = voidExpenseSchema.safeParse(payload)
    if (!parsed.success) return invalid(parsed.error, 'void-closed-shift-expense')
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      const found = correctableShift(db, parsed.data.shiftId)
      if (!found.ok) return found
      const expense = db.select().from(expenses).where(eq(expenses.id, parsed.data.expenseId)).get()
      if (!expense || expense.shiftId !== found.shift.id) {
        return { ok: false, error: 'Ese gasto no está en esta PC o no es de este turno.', code: 'NOT_FOUND' }
      }
      if (expense.voidedAt) return { ok: false, error: 'Ese gasto ya está anulado.', code: 'ALREADY_VOIDED' }
      const visit = db.select({ id: merchandiseIntakes.id }).from(merchandiseIntakes)
        .where(eq(merchandiseIntakes.expenseId, expense.id)).get()
      if (visit) {
        return {
          ok: false,
          error: 'Ese gasto es de una visita: usá «Anular visita».',
          code: 'IS_VISIT',
        }
      }
      // Un pago a proveedor de ese gasto vuelve, con un movimiento nuevo.
      const debtRows = db.select().from(providerDebtEvents).where(and(
        eq(providerDebtEvents.expenseId, expense.id),
        isNull(providerDebtEvents.correctsIntakeId),
      )).all()
      const at = new Date().toISOString()
      const authorName = sessionAuthorName(db, session)
      db.transaction(tx => {
        tx.update(expenses).set({
          voidedAt: at,
          voidedBy: session.userId,
          voidedByName: authorName,
          voidedReason: parsed.data.reason,
          syncedAt: null,
        }).where(eq(expenses.id, expense.id)).run()
        for (const ev of debtRows) {
          tx.insert(providerDebtEvents).values({
            id: uuidv4(),
            storeId: ev.storeId,
            providerId: ev.providerId,
            provider: ev.provider,
            type: ev.type === 'payment' ? 'debt' : 'payment',
            amount: ev.amount,
            expenseId: expense.id,
            shiftId: session.shiftId,
            createdAt: at,
            createdBy: session.userId,
            notes: `Gasto anulado al corregir el turno: ${parsed.data.reason}`.slice(0, 500),
            syncedAt: null,
          }).run()
        }
        recordShiftRevision(tx, {
          shift: found.shift,
          kind: 'void_expense',
          reason: parsed.data.reason,
          beforeText: expenseLabel(expense),
          afterText: 'Anulado',
          refId: expense.id,
          session,
          at,
        })
      })
      invalidateSummaryWeek(db, found.shift.storeId, found.shift.startedAt)
      scheduleRevisionPushes({ expenses: true, debts: debtRows.length > 0 })
      log.info('[ipc:void-closed-shift-expense] Gasto anulado en un turno cerrado', { id: expense.id, by: session.userId })
      return { ok: true, data: undefined }
    } catch (err) {
      log.error('[ipc:void-closed-shift-expense] Error inesperado', err)
      return { ok: false, error: 'No se pudo anular el gasto.' }
    }
  })
}
