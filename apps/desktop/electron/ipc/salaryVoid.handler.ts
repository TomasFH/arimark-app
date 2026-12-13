/**
 * VOID_SALARY_PAYMENT — anular un pago de sueldo, con motivo.
 *
 * El pago no se borra: queda tachado con quién, cuándo y por qué, y la semana
 * vuelve a pendiente (se puede pagar de nuevo si es la semana en curso).
 *
 * La plata del gasto «Salario: …»:
 *  - turno abierto en esta caja: se anula el gasto y el efectivo vuelve a la caja;
 *  - turno cerrado: se anula como corrección de ese turno (misma regla que el
 *    Historial: desde la PC donde se abrió, de esta semana o la anterior);
 *  - pago que esta PC no tiene (se hizo en otra): solo un jefe, solo el
 *    registro en la nube; la plata se corrige desde la PC de ese turno.
 *
 * Quién: los jefes siempre; la cajera solo en el turno abierto en que pagó.
 */
import { ipcMain } from 'electron'
import { z } from 'zod'
import log from 'electron-log'
import { eq } from 'drizzle-orm'
import { SHIFT_REVISION_REASON_MAX, SHIFT_REVISION_REASON_MIN } from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { expenses, salaryPayments, shifts } from '../db/schema'
import { getActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { sessionAuthorName } from '../lib/sessionAuthor'
import { correctableShift, scheduleRevisionPushes, voidExpenseInClosedShift } from './shiftRevision.handler'
import { invalidateSummaryWeek } from '../summary/summaryWeekCache'
import { pushUnsyncedExpenses } from '../licensing/expenseSync'
import { pushUnsyncedSalaryPayments } from '../licensing/employeeSync'
import { isFirebaseAvailable } from '../licensing/firebase'
import { voidRemoteSalaryPayment } from '../licensing/salaryFirestore'
import type { IpcResult } from '../../src/types/hw-api'

const voidSalarySchema = z.object({
  id: z.string().min(1).max(128),
  reason: z.string().trim().min(SHIFT_REVISION_REASON_MIN).max(SHIFT_REVISION_REASON_MAX),
})

type VoidResult = IpcResult<{ moneyBack: boolean }>

function pushLater(task: () => Promise<void>, tag: string): void {
  task().catch(err => log.warn(`[ipc:void-salary-payment] ${tag} falló (se reintenta)`, err))
}

export function registerSalaryVoidHandlers(): void {
  ipcMain.handle(IPC.VOID_SALARY_PAYMENT, async (_event, payload: unknown): Promise<VoidResult> => {
    const parsed = voidSalarySchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:void-salary-payment] Payload inválido', parsed.error)
      const missingReason = parsed.error.issues.some(issue => issue.path[0] === 'reason')
      return missingReason
        ? { ok: false, error: 'Escribí el motivo.', code: 'REASON_REQUIRED' }
        : { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }

    const { id, reason } = parsed.data
    try {
      const db = getDb()
      const at = new Date().toISOString()
      const voidFields = {
        voidedAt: at,
        voidedBy: session.userId,
        voidedByName: sessionAuthorName(db, session),
        voidReason: reason,
      }

      const payment = db.select().from(salaryPayments).where(eq(salaryPayments.id, id)).get()
      if (!payment) {
        if (session.role !== 'admin') {
          return { ok: false, error: 'Ese pago se hizo en otra PC: lo anula un jefe.', code: 'FORBIDDEN' }
        }
        if (!isFirebaseAvailable()) return { ok: false, error: 'Pago no encontrado.', code: 'NOT_FOUND' }
        try {
          await voidRemoteSalaryPayment(id, voidFields)
        } catch (err) {
          log.error('[ipc:void-salary-payment] No se pudo anular en la nube', { id, err })
          return { ok: false, error: 'No se pudo anular: falta internet. Probá de nuevo cuando vuelva.', code: 'OFFLINE' }
        }
        log.info('[ipc:void-salary-payment] Pago de otra PC anulado (solo el registro)', { id, by: session.userId })
        return { ok: true, data: { moneyBack: false } }
      }

      if (payment.voidedAt) return { ok: false, error: 'Ese pago ya está anulado.', code: 'ALREADY_VOIDED' }

      const shift = payment.shiftId ? db.select().from(shifts).where(eq(shifts.id, payment.shiftId)).get() : undefined
      const paidInThisOpenShift = shift != null && !shift.closedAt && shift.id === session.shiftId
      if (session.role !== 'admin' && !paidInThisOpenShift) {
        return { ok: false, error: 'Solo los jefes anulan un pago de otro turno.', code: 'FORBIDDEN' }
      }

      const expense = payment.expenseId
        ? db.select().from(expenses).where(eq(expenses.id, payment.expenseId)).get()
        : undefined
      const liveExpense = expense && !expense.voidedAt ? expense : undefined

      let closedShift: typeof shifts.$inferSelect | null = null
      if (liveExpense && shift) {
        if (!shift.closedAt) {
          if (shift.id !== session.shiftId) {
            return {
              ok: false,
              error: 'Ese turno sigue abierto en otra caja: el pago se anula desde ahí.',
              code: 'SHIFT_OPEN_ELSEWHERE',
            }
          }
        } else {
          const found = correctableShift(db, shift.id)
          if (!found.ok) return { ok: false, error: found.error, code: found.code }
          closedShift = found.shift
        }
      }

      db.transaction(tx => {
        if (liveExpense) {
          if (closedShift) {
            voidExpenseInClosedShift(tx, { shift: closedShift, expense: liveExpense, reason, session, at })
          } else {
            tx.update(expenses).set({
              voidedAt: at,
              voidedBy: session.userId,
              voidedByName: voidFields.voidedByName,
              voidedReason: reason,
              syncedAt: null,
            }).where(eq(expenses.id, liveExpense.id)).run()
          }
        }
        tx.update(salaryPayments).set({ ...voidFields, syncedAt: null }).where(eq(salaryPayments.id, payment.id)).run()
      })

      const tenant = getBusinessConfig().tenant_id
      if (closedShift) {
        invalidateSummaryWeek(db, closedShift.storeId, closedShift.startedAt)
        scheduleRevisionPushes({ expenses: true })
      } else if (liveExpense) {
        pushLater(() => pushUnsyncedExpenses(tenant), 'subir gastos')
      }
      pushLater(() => pushUnsyncedSalaryPayments(tenant), 'subir pagos de sueldo')

      log.info('[ipc:void-salary-payment] Pago de sueldo anulado', {
        id,
        by: session.userId,
        moneyBack: liveExpense != null,
        closedShift: closedShift?.id ?? null,
      })
      return { ok: true, data: { moneyBack: liveExpense != null } }
    } catch (err) {
      log.error('[ipc:void-salary-payment] Error inesperado', err)
      return { ok: false, error: 'No se pudo anular el pago.' }
    }
  })
}
