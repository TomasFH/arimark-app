/**
 * Entrega parcial: un jefe retira plata de la caja durante el turno.
 *
 * - Baja el efectivo en caja en el momento.
 * - Al cerrar, se suma a lo entregado a los dueños (`deliveredAmount`) y al
 *   efectivo al cerrar (`closingCash`), así la ficha queda igual que si se
 *   hubiera entregado todo junto al final. Resumen e historial no cambian su cuenta.
 * - Viaja a la nube dentro del documento del turno (`partialDeliveries`):
 *   no suma lecturas.
 * - Se anula solo con el turno abierto y con motivo.
 */

import { ipcMain } from 'electron'
import { z } from 'zod'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { eq } from 'drizzle-orm'
import { SHIFT_REVISION_REASON_MAX, SHIFT_REVISION_REASON_MIN } from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { shiftCashDeliveries, shifts, users } from '../db/schema'
import { getActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { pushUnsyncedShifts } from '../licensing/shiftSync'
import { listPartialDeliveries } from '../db/partialDeliveries'
import type { IpcResult, PartialDeliveryRow } from '../../src/types/hw-api'

type AppDb = ReturnType<typeof getDb>

export const PARTIAL_DELIVERY_NOTES_MAX = 120

const addSchema = z.object({
  amount: z.number().int().positive().max(100_000_000),
  notes: z.string().trim().max(PARTIAL_DELIVERY_NOTES_MAX).optional(),
})

const voidSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().min(SHIFT_REVISION_REASON_MIN).max(SHIFT_REVISION_REASON_MAX),
})

function userName(db: AppDb, userId: string, fallback?: string): string | null {
  const row = db.select({ name: users.name }).from(users).where(eq(users.id, userId)).get()
  return row?.name?.trim() || fallback?.trim() || null
}

/** El turno cambió: que vuelva a subir con la lista nueva. No bloquea. */
function markShiftForPush(db: AppDb, shiftId: string): void {
  db.update(shifts).set({ syncedAt: null }).where(eq(shifts.id, shiftId)).run()
  try {
    pushUnsyncedShifts(getBusinessConfig().tenant_id).catch(err =>
      log.warn('[partial-delivery] push del turno falló (no bloqueante)', err),
    )
  } catch (err) {
    log.warn('[partial-delivery] no se pudo programar el push', err)
  }
}

export function registerPartialDeliveryHandlers(): void {
  ipcMain.handle(IPC.ADD_PARTIAL_DELIVERY, (_event, payload: unknown): IpcResult<PartialDeliveryRow> => {
    const parsed = addSchema.safeParse(payload)
    if (!parsed.success) return { ok: false, error: 'Ingresá un monto mayor a cero.', code: 'INVALID_PAYLOAD' }
    const session = getActiveSession()
    if (!session?.shiftId) return { ok: false, error: 'No hay turno abierto.', code: 'NO_SHIFT' }

    try {
      const db = getDb()
      const shift = db.select({ storeId: shifts.storeId, closedAt: shifts.closedAt }).from(shifts).where(eq(shifts.id, session.shiftId)).get()
      if (!shift || shift.closedAt) return { ok: false, error: 'El turno ya está cerrado.', code: 'SHIFT_CLOSED' }
      const row = {
        id: uuidv4(),
        shiftId: session.shiftId,
        storeId: shift.storeId,
        amount: parsed.data.amount,
        notes: parsed.data.notes || null,
        createdBy: session.userId,
        createdByName: userName(db, session.userId, session.displayName),
        createdAt: new Date().toISOString(),
      }
      db.insert(shiftCashDeliveries).values(row).run()
      markShiftForPush(db, session.shiftId)
      log.info('[partial-delivery] Entrega parcial', { shiftId: row.shiftId, amount: row.amount })
      return {
        ok: true,
        data: {
          id: row.id, amount: row.amount, notes: row.notes, createdByName: row.createdByName,
          createdAt: row.createdAt, voidedAt: null, voidedByName: null, voidedReason: null,
        },
      }
    } catch (err) {
      log.error('[partial-delivery] Error al registrar', err)
      return { ok: false, error: 'No se pudo registrar la entrega.' }
    }
  })

  ipcMain.handle(IPC.LIST_PARTIAL_DELIVERIES, (): IpcResult<PartialDeliveryRow[]> => {
    const session = getActiveSession()
    if (!session?.shiftId) return { ok: true, data: [] }
    try {
      return { ok: true, data: listPartialDeliveries(getDb(), session.shiftId) }
    } catch (err) {
      log.error('[partial-delivery] Error al listar', err)
      return { ok: false, error: 'No se pudieron leer las entregas.' }
    }
  })

  ipcMain.handle(IPC.VOID_PARTIAL_DELIVERY, (_event, payload: unknown): IpcResult => {
    const parsed = voidSchema.safeParse(payload)
    if (!parsed.success) {
      return { ok: false, error: `Escribí el motivo (al menos ${SHIFT_REVISION_REASON_MIN} letras).`, code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session?.shiftId) return { ok: false, error: 'No hay turno abierto.', code: 'NO_SHIFT' }

    try {
      const db = getDb()
      const row = db.select().from(shiftCashDeliveries).where(eq(shiftCashDeliveries.id, parsed.data.id)).get()
      if (!row || row.shiftId !== session.shiftId) {
        return { ok: false, error: 'Esa entrega no es de este turno.', code: 'NOT_FOUND' }
      }
      if (row.voidedAt) return { ok: true, data: undefined }
      db.update(shiftCashDeliveries)
        .set({
          voidedAt: new Date().toISOString(),
          voidedByName: userName(db, session.userId, session.displayName),
          voidedReason: parsed.data.reason,
        })
        .where(eq(shiftCashDeliveries.id, row.id))
        .run()
      markShiftForPush(db, session.shiftId)
      log.info('[partial-delivery] Entrega parcial anulada', { id: row.id })
      return { ok: true, data: undefined }
    } catch (err) {
      log.error('[partial-delivery] Error al anular', err)
      return { ok: false, error: 'No se pudo anular la entrega.' }
    }
  })
}
