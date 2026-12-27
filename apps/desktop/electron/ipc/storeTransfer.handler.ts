/**
 * Alta, confirmación y cancelación de una transferencia.
 * El payload y la sesión se resuelven antes de abrir la base.
 */
import { ipcMain } from 'electron'
import { z } from 'zod'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import {
  STORE_TRANSFER_ITEMS_MAX,
  STORE_TRANSFER_NOTES_MAX,
  STORE_TRANSFER_QUANTITY_MAX,
  STORE_TRANSFER_UNITS,
  STORE_TRANSFER_VALUE_MAX,
  validateStoreTransferDraft,
  type StoreTransferDraft,
} from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { getActiveSession, type ActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { listStoreTransfersForRange, loadPendingStoreTransfers, pushUnsyncedStoreTransfers, type StoreTransferListRow } from '../licensing/storeTransferSync'
import { userNamesById } from '../db/userNames'
import {
  cancelStoreTransferRow,
  confirmStoreTransferRow,
  createStoreTransferFromCatalog,
  writeAllStoreTransfers,
  type StoreTransferWriteError,
} from '../db/storeTransfers'
import type { IpcError, IpcResult, StoreTransferRow } from '../../src/types/hw-api'

const unitSchema = z.enum(STORE_TRANSFER_UNITS)

const createSchema = z.object({
  items: z.array(z.object({
    // El nombre y el PLU no viajan desde la pantalla: se leen del catálogo por este id.
    productId: z.string().trim().min(1).max(128),
    quantity: z.number().positive().max(STORE_TRANSFER_QUANTITY_MAX),
    unit: unitSchema,
    estimatedValue: z.number().int().min(0).max(STORE_TRANSFER_VALUE_MAX).nullable().optional(),
  })).min(1).max(STORE_TRANSFER_ITEMS_MAX),
  fromStoreId: z.string().trim().min(1).max(128),
  toStoreId: z.string().trim().min(1).max(128),
  occurredAt: z.string().min(20).max(40),
  notes: z.string().max(STORE_TRANSFER_NOTES_MAX).nullable().optional(),
})

const confirmSchema = z.object({
  items: z.array(z.object({
    id: z.string().uuid(),
    receivedQuantity: z.number().min(0).max(STORE_TRANSFER_QUANTITY_MAX),
  })).min(1).max(STORE_TRANSFER_ITEMS_MAX),
})

const cancelSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(STORE_TRANSFER_ITEMS_MAX),
})

const rangeSchema = z.object({
  startIso: z.string().min(20).max(40),
  endIso: z.string().min(20).max(40),
}).refine(data => data.startIso < data.endIso)

const listSchema = rangeSchema.and(z.object({
  refresh: z.boolean().optional(),
}))

const REASON_TEXT: Record<StoreTransferWriteError, string> = {
  PRODUCT: 'El producto no es válido.',
  QUANTITY: 'La cantidad no es válida.',
  UNIT: 'La unidad no es válida.',
  STORES: 'Los locales no son válidos.',
  DATE: 'La fecha no es válida.',
  NOTES: 'La nota es demasiado larga.',
  VALUE: 'El valor estimado no es válido.',
  ID: 'El identificador no es válido.',
  DUPLICATE: 'Ese movimiento ya existe.',
  NOT_FOUND: 'No se encontró ese movimiento.',
  NOT_PENDING: 'Ese movimiento ya no está pendiente.',
  FORBIDDEN: 'No se puede cancelar este movimiento.',
  NOT_IN_CATALOG: 'Ese producto ya no está en el catálogo. Elegilo de nuevo.',
}

function fail(reason: StoreTransferWriteError): IpcError {
  return { ok: false, error: REASON_TEXT[reason], code: reason }
}

function readActor<T>(
  channel: string,
  schema: z.ZodType<T>,
  payload: unknown,
): { ok: true; data: T; session: ActiveSession } | IpcError {
  const parsed = schema.safeParse(payload)
  if (!parsed.success) {
    log.error(`[${channel}] Payload inválido`, parsed.error)
    return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
  }
  const session = getActiveSession()
  if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
  if (session.role !== 'admin' && session.role !== 'cashier') {
    return { ok: false, error: 'No se puede registrar este movimiento.', code: 'FORBIDDEN' }
  }
  return { ok: true, data: parsed.data, session }
}

function scheduleStoreTransferPush(): void {
  let tenantId: string
  try {
    tenantId = getBusinessConfig().tenant_id
  } catch (err) {
    log.warn('[ipc:store-transfer] sin configuración para subir', err)
    return
  }
  pushUnsyncedStoreTransfers(tenantId).catch(err =>
    log.warn('[ipc:store-transfer] push falló', err),
  )
}

let lastStampMs = 0

/**
 * Momento de alta del envío. Une a sus productos (`groupStoreTransfers`), así
 * que dos envíos nunca comparten el mismo milisegundo.
 */
function nextShipmentStamp(): string {
  lastStampMs = Math.max(Date.now(), lastStampMs + 1)
  return new Date(lastStampMs).toISOString()
}

export function registerStoreTransferHandlers(): void {
  ipcMain.handle(IPC.CREATE_STORE_TRANSFER, (_event, payload: unknown): IpcResult<{ ids: string[] }> => {
    const actor = readActor(IPC.CREATE_STORE_TRANSFER, createSchema, payload)
    if (!actor.ok) return actor
    const { items, ...shipment } = actor.data
    const drafts: Array<StoreTransferDraft & { productId: string }> = []
    for (const item of items) {
      const draft = validateStoreTransferDraft({
        ...shipment,
        ...item,
        // Acá se revisa lo demás sin abrir la base; el nombre real se lee al guardar.
        productName: item.productId,
        notes: shipment.notes ?? null,
        estimatedValue: item.estimatedValue ?? null,
      })
      if (!draft.ok) return fail(draft.reason)
      drafts.push({ ...draft.draft, productId: item.productId })
    }

    try {
      const createdAt = nextShipmentStamp()
      const created = writeAllStoreTransfers(getDb(), drafts, (tx, draft) => createStoreTransferFromCatalog(tx, {
        id: uuidv4(),
        ...draft,
        createdBy: actor.session.userId,
        createdAt,
      }))
      if (!created.ok) return fail(created.reason)
      scheduleStoreTransferPush()
      return { ok: true, data: { ids: created.results.map(result => result.id) } }
    } catch (err) {
      log.error('[ipc:create-store-transfer] Error inesperado', err)
      return { ok: false, error: 'No se pudo guardar.' }
    }
  })

  ipcMain.handle(
    IPC.CONFIRM_STORE_TRANSFER,
    (_event, payload: unknown): IpcResult<{ hasDifference: boolean }> => {
      const actor = readActor(IPC.CONFIRM_STORE_TRANSFER, confirmSchema, payload)
      if (!actor.ok) return actor
      const now = new Date().toISOString()
      try {
        const confirmed = writeAllStoreTransfers(getDb(), actor.data.items, (tx, item) => confirmStoreTransferRow(tx, {
          ...item,
          actorId: actor.session.userId,
          confirmedAt: now,
        }))
        if (!confirmed.ok) return fail(confirmed.reason)
        scheduleStoreTransferPush()
        return { ok: true, data: { hasDifference: confirmed.results.some(result => result.hasDifference) } }
      } catch (err) {
        log.error('[ipc:confirm-store-transfer] Error inesperado', err)
        return { ok: false, error: 'No se pudo confirmar.' }
      }
    },
  )

  ipcMain.handle(IPC.LIST_STORE_TRANSFERS, async (_event, payload: unknown): Promise<IpcResult<Array<StoreTransferListRow & { createdByName: string | null; confirmedByName: string | null }>>> => {
    const actor = readActor(IPC.LIST_STORE_TRANSFERS, listSchema, payload)
    if (!actor.ok) return actor
    let tenantId: string
    try {
      tenantId = getBusinessConfig().tenant_id
    } catch (err) {
      log.warn('[ipc:list-store-transfers] sin configuración', err)
      return { ok: false, error: 'No se pudo leer la mercadería entre locales.' }
    }
    try {
      const data = await listStoreTransfersForRange(
        tenantId,
        actor.data.startIso,
        actor.data.endIso,
        actor.data.refresh === true,
      )
      const names = userNamesById(data.flatMap(row => [row.createdBy, row.confirmedBy ?? '']))
      return {
        ok: true,
        data: data.map(row => ({
          ...row,
          createdByName: names.get(row.createdBy) ?? null,
          confirmedByName: row.confirmedBy ? names.get(row.confirmedBy) ?? null : null,
        })),
      }
    } catch (err) {
      log.error('[ipc:list-store-transfers] Error inesperado', err)
      return { ok: false, error: 'No se pudo leer la mercadería entre locales.' }
    }
  })

  ipcMain.handle(IPC.GET_PENDING_STORE_TRANSFERS, async (_event, payload: unknown): Promise<IpcResult<{ rows: StoreTransferRow[]; incomplete: boolean }>> => {
    const actor = readActor(IPC.GET_PENDING_STORE_TRANSFERS, rangeSchema, payload)
    if (!actor.ok) return actor
    if (actor.session.role !== 'admin') {
      return { ok: false, error: 'Solo un jefe puede ver las pendientes del resumen.', code: 'FORBIDDEN' }
    }
    let tenantId: string
    try {
      tenantId = getBusinessConfig().tenant_id
    } catch (err) {
      log.warn('[ipc:get-pending-store-transfers] sin configuración', err)
      return { ok: false, error: 'No se pudo leer lo pendiente entre locales.' }
    }
    try {
      const loaded = await loadPendingStoreTransfers(tenantId, actor.data.startIso, actor.data.endIso)
      if (!loaded.ok) {
        return { ok: false, error: 'Sin conexión no se ve lo pendiente entre locales.', code: 'OFFLINE' }
      }
      return { ok: true, data: { rows: loaded.rows, incomplete: loaded.incomplete } }
    } catch (err) {
      log.error('[ipc:get-pending-store-transfers] Error inesperado', err)
      return { ok: false, error: 'No se pudo leer lo pendiente entre locales.' }
    }
  })

  ipcMain.handle(IPC.CANCEL_STORE_TRANSFER, (_event, payload: unknown): IpcResult<{ ids: string[] }> => {
    const actor = readActor(IPC.CANCEL_STORE_TRANSFER, cancelSchema, payload)
    if (!actor.ok) return actor
    try {
      const cancelledAt = new Date().toISOString()
      const cancelled = writeAllStoreTransfers(getDb(), actor.data.ids, (tx, id) => cancelStoreTransferRow(tx, {
        id,
        actorId: actor.session.userId,
        role: actor.session.role,
        cancelledAt,
      }))
      if (!cancelled.ok) return fail(cancelled.reason)
      scheduleStoreTransferPush()
      return { ok: true, data: { ids: actor.data.ids } }
    } catch (err) {
      log.error('[ipc:cancel-store-transfer] Error inesperado', err)
      return { ok: false, error: 'No se pudo cancelar.' }
    }
  })
}
