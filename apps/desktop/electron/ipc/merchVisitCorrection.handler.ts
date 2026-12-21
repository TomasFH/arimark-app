/**
 * Corregir o anular una visita de proveedor ya confirmada, con su turno abierto.
 *
 * - La visita guarda cómo era antes de la primera corrección (`originalJson`).
 * - La deuda no se reescribe: la diferencia es un evento nuevo con
 *   `correctsIntakeId`. Proveedores lo muestra dentro de la visita corregida.
 * - El efectivo del gasto cambia solo por lo pagado de esa mercadería.
 *   El pago de deuda vieja del mismo gasto no se toca.
 * - Anular es corregir a cero: sin renglones, sin pago y sin deuda.
 */
import { ipcMain } from 'electron'
import { z } from 'zod'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { and, eq, isNull } from 'drizzle-orm'
import {
  MERCH_INTAKE_MAX_LINES,
  MERCH_INTAKE_NOTES_MAX,
  MERCH_VISIT_REVISION_REASON_MAX,
  MERCH_VISIT_REVISION_REASON_MIN,
  computeMerchVisitCorrection,
  isMerchIntakeExpenseConcept,
  lineEntersVisitTotal,
  merchIntakeExpenseConcept,
  merchVisitTotal,
  resolveMerchVisitLines,
  visitOldDebtByStore,
  type MerchVisitLineDraft,
} from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { shiftMoneyFigures } from '../db/shiftMoney'
import { expenses, merchandiseIntakeLines, merchandiseIntakes, providerDebtEvents, providers } from '../db/schema'
import { getActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { sessionAuthorName } from '../lib/sessionAuthor'
import { merchDbLineToSnapshot, replaceIntakeLines } from '../licensing/merchIntakeDb'
import { applyPurchasePrices } from '../licensing/merchPurchasePriceSync'
import { attachVisitProducts, purchaseMemoryLines, schedulePushes, visitLineDraftSchema } from './merchIntake.handler'
import { correctableShift, recordShiftRevision, scheduleRevisionPushes } from './shiftRevision.handler'
import { invalidateSummaryWeek } from '../summary/summaryWeekCache'
import { formatARS } from '../../src/lib/datetime'
import type { IpcResult } from '../../src/types/hw-api'

const correctSchema = z.object({
  intakeId: z.string().min(1).max(64),
  reason: z.string().trim().min(MERCH_VISIT_REVISION_REASON_MIN).max(MERCH_VISIT_REVISION_REASON_MAX),
  /** true = anular: los renglones y lo pagado se ignoran y la visita queda en cero. */
  void: z.boolean(),
  lines: z.array(visitLineDraftSchema).max(MERCH_INTAKE_MAX_LINES),
  /** Lo entregado por esta mercadería después de corregir. */
  paidAmount: z.number().int().min(0),
  /** Pago de deuda anterior después de corregir. Ausente: no cambia. */
  paysOldDebt: z.number().int().min(0).optional(),
  /** Observaciones de la visita. Ausente: no cambian. Vacío: se borran. */
  notes: z.string().max(MERCH_INTAKE_NOTES_MAX).optional(),
}).refine(data => data.void || data.lines.length > 0, {
  message: 'Agregá al menos un producto.',
  path: ['lines'],
})

export interface MerchVisitCorrectionData {
  intakeId: string
  paidAmount: number
  debtAmount: number
  /** Entregado de más: queda a favor con el proveedor. */
  overpaidAmount: number
  /** Cuánto cambió el pago de deuda anterior. */
  oldDebtDelta: number
  /** Cuánto cambió el efectivo del gasto. */
  cashDelta: number
  /** Cuánto cambió la deuda con el proveedor. */
  debtDelta: number
}

function paymentKindFor(paid: number, debt: number): 'paid_now' | 'on_account' | 'none' {
  if (paid > 0) return 'paid_now'
  return debt > 0 ? 'on_account' : 'none'
}

export function registerMerchVisitCorrectionHandlers(): void {
  ipcMain.handle(IPC.CORRECT_MERCH_VISIT, (_event, payload: unknown): IpcResult<MerchVisitCorrectionData> => {
    const parsed = correctSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:correct-merch-visit] Payload inválido', parsed.error)
      const missingReason = parsed.error.issues.some(issue => issue.path[0] === 'reason')
      return missingReason
        ? { ok: false, error: 'Escribí por qué se corrige la visita.', code: 'REASON_REQUIRED' }
        : { ok: false, error: 'Datos de la corrección inválidos.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }

    const { intakeId, reason } = parsed.data
    const voiding = parsed.data.void
    const now = new Date().toISOString()

    try {
      const db = getDb()
      const intake = db.select().from(merchandiseIntakes).where(and(
        eq(merchandiseIntakes.id, intakeId),
        eq(merchandiseIntakes.status, 'confirmed'),
      )).get()
      if (!intake) return { ok: false, error: 'Visita no encontrada.', code: 'NOT_FOUND' }
      // Con el turno de la visita abierto, o un turno cerrado de esta semana o la anterior.
      let closedShift: ReturnType<typeof correctableShift> | null = null
      if (!session.shiftId || intake.shiftId !== session.shiftId) {
        closedShift = correctableShift(db, intake.shiftId)
        if (!closedShift.ok) {
          return {
            ok: false,
            error: closedShift.code === 'TOO_OLD'
              ? closedShift.error
              : 'Solo se corrige con el turno de esa visita abierto, o con ese turno cerrado.',
            code: 'SHIFT_NOT_OPEN',
          }
        }
      }
      if (intake.voided) return { ok: false, error: 'Esta visita ya está anulada.', code: 'ALREADY_VOIDED' }

      const currentLines = db.select().from(merchandiseIntakeLines)
        .where(eq(merchandiseIntakeLines.intakeId, intakeId))
        .all()
        .map(merchDbLineToSnapshot)
        .sort((a, b) => a.sortOrder - b.sortOrder)

      let lines: ReturnType<typeof merchDbLineToSnapshot>[] = []
      if (!voiding) {
        const computed = resolveMerchVisitLines(parsed.data.lines as MerchVisitLineDraft[])
        if (!computed.ok) return { ok: false, error: computed.error, code: 'INVALID_LINE' }
        if (computed.lines.some(l => lineEntersVisitTotal(l) && l.unitCost <= 0)) {
          return { ok: false, error: 'Cada producto que se paga necesita el precio de compra.', code: 'INVALID_LINE' }
        }
        lines = computed.lines.map(line => ({ ...line, id: uuidv4() }))
      }

      // Deuda anterior pagada en esta visita, por local, con sus correcciones.
      const oldDebtByStore = visitOldDebtByStore(intake.expenseId
        ? db.select({
          type: providerDebtEvents.type,
          amount: providerDebtEvents.amount,
          storeId: providerDebtEvents.storeId,
          correctsIntakeId: providerDebtEvents.correctsIntakeId,
          correctsOldDebt: providerDebtEvents.correctsOldDebt,
        }).from(providerDebtEvents).where(eq(providerDebtEvents.expenseId, intake.expenseId)).all()
        : [])
      const oldDebtStores = [...oldDebtByStore.entries()].filter(([, amount]) => amount > 0)
      const oldDebtPaid = oldDebtStores.reduce((sum, [, amount]) => sum + amount, 0)
      // Anular no toca el pago de deuda anterior: esa plata sí se entregó.
      const newOldDebtPaid = voiding ? undefined : parsed.data.paysOldDebt

      const correction = computeMerchVisitCorrection({
        before: {
          paidAmount: intake.paidAmount,
          debtAmount: intake.debtAmount,
          overpaidAmount: intake.overpaidAmount,
          oldDebtPaid,
          paymentChannel: intake.paymentChannel,
        },
        newTotal: voiding ? 0 : merchVisitTotal(lines),
        newPaid: voiding ? 0 : parsed.data.paidAmount,
        newOldDebtPaid,
      })
      if (!correction.ok) return { ok: false, error: correction.error, code: 'INVALID_AMOUNT' }
      if (correction.oldDebtDelta !== 0 && oldDebtStores.length > 1) {
        return {
          ok: false,
          error: 'El pago de deuda anterior se repartió entre los dos locales. Para cambiarlo, anulá la visita y cargala de nuevo.',
          code: 'OLD_DEBT_SPLIT',
        }
      }
      // La deuda anterior se corrige en el local donde se pagó; si no había, en el de la caja.
      const oldDebtStoreId = oldDebtStores[0]?.[0] ?? session.storeId
      const notesChange = parsed.data.notes === undefined ? undefined : (parsed.data.notes.trim() || null)

      const handed = correction.paidAmount + correction.overpaidAmount
      const oldDebtAfter = oldDebtPaid + correction.oldDebtDelta
      const movesMoney = handed > 0 || correction.debtAmount > 0 || oldDebtAfter > 0
      if (!intake.expenseId && movesMoney && !intake.providerId) {
        return { ok: false, error: 'La visita no tiene proveedor.', code: 'NO_PROVIDER' }
      }
      const provider = intake.providerId
        ? db.select({ id: providers.id, name: providers.name }).from(providers)
          .where(eq(providers.id, intake.providerId)).get()
        : undefined
      const providerName = provider?.name ?? intake.providerName ?? intake.providerId ?? ''

      const originalJson = intake.originalJson ?? JSON.stringify({
        lines: currentLines,
        paidAmount: intake.paidAmount,
        debtAmount: intake.debtAmount,
        total: merchVisitTotal(currentLines),
        createdBy: intake.createdBy,
        createdAt: intake.createdAt,
      })
      const authorName = sessionAuthorName(db, session)
      const label = voiding ? 'Visita anulada' : 'Corrección de la visita'
      const debtNote = `${label}: ${reason}`.slice(0, 500)

      // La deuda de la visita queda en el local donde se anotó al confirmarla.
      const visitDebt = intake.expenseId
        ? db.select({ storeId: providerDebtEvents.storeId }).from(providerDebtEvents).where(and(
          eq(providerDebtEvents.expenseId, intake.expenseId),
          eq(providerDebtEvents.type, 'debt'),
          isNull(providerDebtEvents.correctsIntakeId),
        )).get()
        : undefined
      const debtStoreId = visitDebt?.storeId ?? intake.storeId

      let expenseId = intake.expenseId
      db.transaction(tx => {
        // Turno cerrado: se mide la plata antes del cambio para anotar cuánto movió.
        const moneyBefore = closedShift?.ok ? shiftMoneyFigures(tx, closedShift.shift.id) : null
        if (!voiding) attachVisitProducts(tx, lines, session.userId, now)
        replaceIntakeLines(tx, intakeId, lines)

        if (expenseId) {
          const expense = tx.select({ amount: expenses.amount, concept: expenses.concept })
            .from(expenses).where(eq(expenses.id, expenseId)).get()
          if (expense) {
            const concept = !voiding && isMerchIntakeExpenseConcept(expense.concept)
              ? merchIntakeExpenseConcept(lines.map(l => l.rubroName))
              : expense.concept
            tx.update(expenses).set({
              amount: Math.max(0, expense.amount + correction.cashDelta),
              concept,
              ...(notesChange !== undefined ? { notes: notesChange } : {}),
              syncedAt: null,
            }).where(eq(expenses.id, expenseId)).run()
          }
        } else if (movesMoney) {
          expenseId = uuidv4()
          tx.insert(expenses).values({
            id: expenseId,
            storeId: intake.storeId,
            shiftId: intake.shiftId,
            kind: 'expense',
            concept: merchIntakeExpenseConcept(lines.map(l => l.rubroName)),
            providerId: intake.providerId,
            amount: intake.paymentChannel === 'digital' ? 0 : handed + oldDebtAfter,
            notes: notesChange ?? null,
            createdAt: now,
            createdBy: session.userId,
            syncedAt: null,
          }).run()
        }

        if (correction.debtDelta !== 0 && intake.providerId) {
          tx.insert(providerDebtEvents).values({
            id: uuidv4(),
            storeId: debtStoreId,
            providerId: intake.providerId,
            provider: providerName,
            type: correction.debtDelta > 0 ? 'debt' : 'payment',
            amount: Math.abs(correction.debtDelta),
            expenseId,
            shiftId: session.shiftId ?? null,
            createdAt: now,
            createdBy: session.userId,
            notes: debtNote,
            correctsIntakeId: intakeId,
            syncedAt: null,
          }).run()
        }

        if (correction.oldDebtDelta !== 0 && intake.providerId) {
          tx.insert(providerDebtEvents).values({
            id: uuidv4(),
            storeId: oldDebtStoreId,
            providerId: intake.providerId,
            provider: providerName,
            // Pagar más deuda anterior es un pago; pagar menos devuelve esa deuda.
            type: correction.oldDebtDelta > 0 ? 'payment' : 'debt',
            amount: Math.abs(correction.oldDebtDelta),
            expenseId,
            shiftId: session.shiftId ?? null,
            createdAt: now,
            createdBy: session.userId,
            notes: `Corrección del pago de deuda anterior: ${reason}`.slice(0, 500),
            correctsIntakeId: intakeId,
            correctsOldDebt: true,
            syncedAt: null,
          }).run()
        }

        // La foto de la deuda de esta visita sigue a lo que la corrección movió en su local.
        const ownStoreDelta = (debtStoreId === intake.storeId ? correction.debtDelta : 0)
          - (oldDebtStoreId === intake.storeId ? correction.oldDebtDelta : 0)
        const debtAfter = intake.debtAfter != null && intake.providerId
          ? intake.debtAfter + ownStoreDelta
          : intake.debtAfter
        tx.update(merchandiseIntakes).set({
          debtAfter,
          paidAmount: correction.paidAmount,
          debtAmount: correction.debtAmount,
          overpaidAmount: correction.overpaidAmount,
          ...(notesChange !== undefined ? { notes: notesChange } : {}),
          paymentKind: paymentKindFor(correction.paidAmount, correction.debtAmount),
          expenseId,
          originalJson,
          revisedAt: now,
          revisedBy: session.userId,
          revisedByName: authorName,
          revisionReason: reason,
          voided: voiding,
          updatedBy: session.userId,
          updatedAt: now,
          syncedAt: null,
        }).where(eq(merchandiseIntakes.id, intakeId)).run()

        if (closedShift?.ok) {
          recordShiftRevision(tx, {
            shift: closedShift.shift,
            kind: 'visit',
            reason,
            beforeText: `Visita de ${providerName || 'proveedor'} · ${formatARS(merchVisitTotal(currentLines))}`,
            afterText: voiding ? 'Anulada' : `Visita de ${providerName || 'proveedor'} · ${formatARS(merchVisitTotal(lines))}`,
            refId: intakeId,
            session,
            at: now,
            moneyBefore,
          })
        }

        if (!voiding && intake.providerId) {
          applyPurchasePrices(tx, {
            providerId: intake.providerId,
            lines: purchaseMemoryLines(lines),
            acceptPriceUpdates: true,
            now,
          })
        }
      })

      if (closedShift?.ok) {
        invalidateSummaryWeek(db, closedShift.shift.storeId, closedShift.shift.startedAt)
        scheduleRevisionPushes()
      }
      schedulePushes({
        tenantId: getBusinessConfig().tenant_id,
        hasProvider: correction.debtDelta !== 0 || correction.oldDebtDelta !== 0,
        hasExpense: expenseId != null,
        hasPrices: !voiding,
      })
      log.info('[ipc:correct-merch-visit] Visita corregida', {
        intakeId,
        voided: voiding,
        cashDelta: correction.cashDelta,
        debtDelta: correction.debtDelta,
        oldDebtDelta: correction.oldDebtDelta,
        by: session.userId,
      })
      return {
        ok: true,
        data: {
          intakeId,
          paidAmount: correction.paidAmount,
          debtAmount: correction.debtAmount,
          overpaidAmount: correction.overpaidAmount,
          oldDebtDelta: correction.oldDebtDelta,
          cashDelta: correction.cashDelta,
          debtDelta: correction.debtDelta,
        },
      }
    } catch (err) {
      log.error('[ipc:correct-merch-visit] Error inesperado', err)
      return { ok: false, error: 'No se pudo corregir la visita.' }
    }
  })
}
