/**
 * Anular un cobro de fiado, con el turno abierto en que se cobró.
 *
 * El cobro original no se toca (el libro nunca se sobreescribe). Se agrega un
 * evento 'reopened' por cada parte del cobro: mismo cliente, local, medio de
 * pago y turno, monto positivo (la deuda vuelve) y `voidsEventId` apuntando a
 * la parte que anula. La caja resta el efectivo (`cashDebtCollected`).
 *
 * Se usa 'reopened' y no un tipo nuevo: una PC con una versión anterior ya lo
 * suma como deuda, así que el saldo del cliente da bien mientras se actualiza.
 */
import { ipcMain } from 'electron'
import { z } from 'zod'
import { and, eq, inArray } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { debtEvents } from '../db/schema'
import { getActiveSession } from '../activeSession'
import { getDeviceHint } from '../lib/deviceHint'
import { sessionAuthorName } from '../lib/sessionAuthor'
import { getBusinessConfig } from '../businessConfig'
import { pushUnsyncedCustomerDebtOps } from '../licensing/customerDebtSync'
import { DEBT_CANCEL_REASON_MAX, DEBT_CANCEL_REASON_MIN } from '@carniceria/shared'
import { nowUtc } from '../../src/lib/datetime'
import type { IpcResult } from '../../src/types/hw-api'

const PAYMENT_TYPES = ['partial_payment', 'paid'] as const

export const voidDebtPaymentSchema = z.object({
  eventId: z.string().min(1),
  reason: z.string().trim().min(DEBT_CANCEL_REASON_MIN).max(DEBT_CANCEL_REASON_MAX),
})

function schedulePush(): void {
  try {
    const { tenant_id } = getBusinessConfig()
    pushUnsyncedCustomerDebtOps(tenant_id).catch(err =>
      log.warn('[ipc:void-debt-payment] push falló (no bloqueante)', err),
    )
  } catch (err) {
    log.warn('[ipc:void-debt-payment] push omitido', err)
  }
}

/**
 * Anula el cobro y sus partes (un cobro que se repartió entre locales se
 * guarda como varios eventos con la misma hora y la misma cajera).
 */
export function voidDebtPayment(
  db: ReturnType<typeof getDb>,
  input: z.infer<typeof voidDebtPaymentSchema>,
  actor: { userId: string; displayName?: string; shiftId: string },
): IpcResult<{ voidedIds: string[] }> {
  const original = db.select().from(debtEvents).where(eq(debtEvents.id, input.eventId)).get()
  if (!original) return { ok: false, error: 'No se encontró el cobro.', code: 'NOT_FOUND' }
  if (!(PAYMENT_TYPES as readonly string[]).includes(original.eventType)) {
    return { ok: false, error: 'Solo se puede anular un cobro de fiado.', code: 'NOT_A_PAYMENT' }
  }
  if (original.shiftId !== actor.shiftId) {
    return {
      ok: false,
      error: 'Solo se puede anular un cobro del turno abierto.',
      code: 'FORBIDDEN',
    }
  }

  const parts = db.select().from(debtEvents).where(and(
    eq(debtEvents.customerId, original.customerId),
    eq(debtEvents.createdAt, original.createdAt),
    eq(debtEvents.createdBy, original.createdBy),
    eq(debtEvents.eventType, original.eventType),
    eq(debtEvents.shiftId, actor.shiftId),
  )).all()
  const partIds = parts.map(p => p.id)

  const already = db.select({ id: debtEvents.id }).from(debtEvents).where(and(
    eq(debtEvents.eventType, 'reopened'),
    inArray(debtEvents.voidsEventId, partIds),
  )).get()
  if (already) return { ok: false, error: 'Este cobro ya estaba anulado.', code: 'ALREADY_VOIDED' }

  const now = nowUtc()
  const deviceHint = getDeviceHint()
  const createdByName = sessionAuthorName(db, { userId: actor.userId, displayName: actor.displayName })
  const reason = input.reason.trim()

  db.transaction(() => {
    for (const part of parts) {
      db.insert(debtEvents).values({
        id: uuidv4(),
        customerId: part.customerId,
        saleId: part.saleId ?? null,
        storeId: part.storeId,
        eventType: 'reopened',
        amount: Math.abs(part.amount),
        dueDate: null,
        notes: reason,
        paymentMethod: part.paymentMethod ?? null,
        shiftId: actor.shiftId,
        deviceHint,
        cashStoreId: part.cashStoreId ?? null,
        voidsEventId: part.id,
        createdByName,
        createdAt: now,
        createdBy: actor.userId,
        syncedAt: null,
      }).run()
    }
  })

  log.info('[ipc:void-debt-payment] Cobro anulado', { eventId: input.eventId, parts: partIds.length })
  return { ok: true, data: { voidedIds: partIds } }
}

export function registerDebtPaymentVoidHandlers(): void {
  ipcMain.handle(IPC.VOID_DEBT_PAYMENT, (_event, payload: unknown): IpcResult<{ voidedIds: string[] }> => {
    const parsed = voidDebtPaymentSchema.safeParse(payload)
    if (!parsed.success) {
      const missingReason = parsed.error.issues.some(issue => issue.path[0] === 'reason')
      return missingReason
        ? { ok: false, error: 'Escribí por qué se anula el cobro.', code: 'REASON_REQUIRED' }
        : { ok: false, error: 'Datos inválidos.', code: 'VALIDATION_ERROR' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (!session.shiftId) return { ok: false, error: 'No hay turno abierto.', code: 'NO_SHIFT' }
    try {
      const result = voidDebtPayment(getDb(), parsed.data, {
        userId: session.userId,
        displayName: session.displayName,
        shiftId: session.shiftId,
      })
      if (result.ok) schedulePush()
      return result
    } catch (err) {
      log.error('[ipc:void-debt-payment] Error inesperado', err)
      return { ok: false, error: 'No se pudo anular el cobro.' }
    }
  })
}
