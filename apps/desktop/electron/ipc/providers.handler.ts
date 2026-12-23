/**
 * providers.handler — gestión de proveedores (entidades globales sincronizadas).
 *
 * Canales:
 *   LIST_PROVIDERS          cajera + admin: lista activos desde cache local
 *   CREATE_PROVIDER         admin (+ implícito desde gasto): crea en cache + push
 *   UPDATE_PROVIDER         admin: edita name/phone/notes + push
 *   ARCHIVE_PROVIDER        admin: soft-delete + push
 *   GET_PROVIDERS_WITH_DEBT cajera + admin: saldo por (provider, local), sin leer la nube.
 *                           La cajera solo consulta y no ve los eliminados
 */

import { ipcMain } from 'electron'
import { z } from 'zod'
import log from 'electron-log'
import { and, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import { v4 as uuidv4 } from 'uuid'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { providers, providerDebtEvents, shifts, stores, users, expenses, merchandiseIntakes, merchandiseIntakeLines } from '../db/schema'
import { getActiveSession } from '../activeSession'
import type { ActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import { providerIdFromName, providerNameKey } from './providerUtils'
import {
  pushUnsyncedProviders,
  pushUnsyncedDebtEvents,
  restoreProviderLedgerInFirestore,
} from '../licensing/providerSync'
import { pushUnsyncedExpenses } from '../licensing/expenseSync'
import { isFirebaseAvailable } from '../licensing/firebase'
import { getLiveProviderStoreBalances, isDebtBalanceLiveOffline } from '../licensing/debtBalanceLive'
import { mergeProviderAccountTails, weaveProviderVisits, type ProviderAccountEvent, type ProviderNotebookLine } from '../licensing/providerAccountHistory'
import { readProviderAccountSlice } from '../licensing/providerCheckpointRead'
import { readDebtBalanceSnapshots } from '../licensing/debtBalanceSnapshots'
import { providerStoreBalanceWithoutRead, readProviderStoreBalance } from '../licensing/providerBalanceRead'
import { BALANCE_UNCONFIRMED_ERROR, type ProviderBalanceEvent } from '../licensing/providerStoreBalance'
import type { IpcResult, ProviderRow, ProviderWithDebtRow, ProviderAccountHistory, ProviderDebtEventRow } from '../../src/types/hw-api'
import { formatAdminAdjustNote, stampAdminAdjustAuthor } from '../../src/lib/providerLedgerNotes'
import { coerceProviderIntakeKind, isMerchIntakeExpenseConcept, PROVIDER_INTAKE_KINDS } from '@carniceria/shared'

function mapProviderRow(r: {
  id: string
  name: string
  phone: string | null
  notes: string | null
  archivedAt: string | null
  intakeKind: string | null
  supplyConcept?: string | null
}): ProviderRow {
  return {
    id: r.id,
    name: r.name,
    phone: r.phone ?? undefined,
    notes: r.notes ?? undefined,
    archivedAt: r.archivedAt ?? undefined,
    intakeKind: coerceProviderIntakeKind(r.intakeKind),
    supplyConcept: r.supplyConcept ?? null,
  }
}

// ---------------------------------------------------------------------------
// Schemas de validación
// ---------------------------------------------------------------------------

const createProviderSchema = z.object({
  name: z.string().min(1).max(100).transform(s => s.trim()),
  phone: z.string().max(50).optional().transform(s => s?.trim() || undefined),
  notes: z.string().max(300).optional(),
})

const updateProviderSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(100).transform(s => s.trim()).optional(),
  phone: z.string().max(50).optional().nullable().transform(s => typeof s === 'string' ? s.trim() || null : s),
  notes: z.string().max(300).optional().nullable(),
})

const setProviderIntakeKindSchema = z.object({
  providerId: z.string().min(1).optional(),
  provider: z.string().max(100).transform(s => s.trim()).optional(),
  intakeKind: z.enum(PROVIDER_INTAKE_KINDS),
  supplyConcept: z.string().max(80).optional(),
})

const archiveProviderSchema = z.object({
  id: z.string().min(1),
})

const getProviderDebtHistorySchema = z.object({
  providerId: z.string().min(1),
})

const settleProviderDebtSchema = z.object({
  providerId: z.string().min(1),
  amount: z.number().int().positive(),
  /** Local desde el que se registra el pago. Si no se provee, usa session.storeId. */
  storeId: z.string().min(1).optional(),
})

const recordProviderLedgerSchema = z.object({
  providerId: z.string().min(1),
  storeId: z.string().min(1),
  type: z.enum(['debt', 'payment']),
  amount: z.number().int().positive(),
  notes: z.string().max(300).optional(),
})

const adjustProviderDebtSchema = z.object({
  providerId: z.string().min(1),
  storeId: z.string().min(1),
  /** Positivo = deuda; negativo = saldo a favor; 0 = sin deuda. */
  targetBalance: z.number().int(),
})

const compensateProviderStoresSchema = z.object({
  providerId: z.string().min(1),
})

const payProviderFromShiftSchema = z.object({
  providerId: z.string().min(1),
  /** Un jefe desde su panel: la caja que tiene abierta. Sin esto, la del turno de la sesión. */
  shiftId: z.string().min(1).optional(),
  notes: z.string().max(300).optional(),
  allocations: z.array(z.object({
    storeId: z.string().min(1),
    amount: z.number().int().positive(),
  })).min(1),
})

function lastInsumosConcepts(
  db: ReturnType<typeof getDb>,
  providerIds: string[],
): Map<string, string> {
  const found = new Map<string, string>()
  if (providerIds.length === 0) return found
  const rows = db.select({
    providerId: expenses.providerId,
    concept: expenses.concept,
  }).from(expenses)
    .where(and(inArray(expenses.providerId, providerIds), isNotNull(expenses.concept), isNull(expenses.voidedAt)))
    .orderBy(desc(expenses.createdAt))
    .all()
  for (const row of rows) {
    if (!row.providerId || !row.concept || found.has(row.providerId)) continue
    if (isMerchIntakeExpenseConcept(row.concept)) continue
    found.set(row.providerId, row.concept)
  }
  return found
}

// ---------------------------------------------------------------------------
// Handler principal
// ---------------------------------------------------------------------------

export function registerProvidersHandlers(): void {

  // -----------------------------------------------------------------------
  // LIST_PROVIDERS — cache local, incluye archivados solo si se pide
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.LIST_PROVIDERS, (_event, payload: unknown): IpcResult<ProviderRow[]> => {
    const parsed = z.object({ includeArchived: z.boolean().optional() }).safeParse(payload ?? {})
    if (!parsed.success) {
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }

    try {
      const db = getDb()
      const rows = db.select({
        id: providers.id,
        name: providers.name,
        phone: providers.phone,
        notes: providers.notes,
        archivedAt: providers.archivedAt,
        intakeKind: providers.intakeKind,
        supplyConcept: providers.supplyConcept,
      }).from(providers).all()

      const filtered = parsed.data.includeArchived
        ? rows
        : rows.filter(r => !r.archivedAt)

      const missingConcept = filtered
        .filter(r => r.intakeKind === 'insumos' && !r.supplyConcept)
        .map(r => r.id)
      const remembered = lastInsumosConcepts(db, missingConcept)

      const result: ProviderRow[] = filtered.map(r => mapProviderRow({
        ...r,
        supplyConcept: r.supplyConcept ?? remembered.get(r.id) ?? null,
      }))

      return { ok: true, data: result }
    } catch (err) {
      log.error('[ipc:list-providers] Error', err)
      return { ok: false, error: 'Error al listar proveedores.' }
    }
  })

  // -----------------------------------------------------------------------
  // CREATE_PROVIDER — admin (o implícito desde expense.handler)
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.CREATE_PROVIDER, async (_event, payload: unknown): Promise<IpcResult<ProviderRow>> => {
    const parsed = createProviderSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:create-provider] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }

    const { name, phone, notes } = parsed.data
    const id = providerIdFromName(name)
    const nameKey = providerNameKey(name)
    const now = new Date().toISOString()

    try {
      const db = getDb()

      // Si ya existe (mismo nameKey/id), retornar el existente sin duplicar.
      // Si estaba archivado, se reactiva: el id es determinístico y es el mismo proveedor.
      const existing = db.select().from(providers).where(eq(providers.id, id)).get()
      if (existing) {
        if (existing.archivedAt) {
          db.update(providers).set({
            archivedAt: null,
            updatedAt: now,
            updatedBy: session.userId,
            syncedAt: null,
          }).where(eq(providers.id, id)).run()
          const config = getBusinessConfig()
          pushUnsyncedProviders(config.tenant_id).catch(err =>
            log.warn('[ipc:create-provider] push al reactivar falló (no bloqueante)', err)
          )
        }
        const current = db.select().from(providers).where(eq(providers.id, id)).get()!
        return {
          ok: true,
          data: mapProviderRow(current),
        }
      }

      db.insert(providers).values({
        id,
        name,
        nameKey,
        phone: phone ?? null,
        notes: notes ?? null,
        createdAt: now,
        createdBy: session.userId,
        syncedAt: null,
      }).run()

      const config = getBusinessConfig()
      pushUnsyncedProviders(config.tenant_id).catch(err =>
        log.warn('[ipc:create-provider] push falló (no bloqueante)', err)
      )

      log.info('[ipc:create-provider] Proveedor creado', { id, name })
      const created = db.select().from(providers).where(eq(providers.id, id)).get()!
      return { ok: true, data: mapProviderRow(created) }
    } catch (err) {
      log.error('[ipc:create-provider] Error', err)
      return { ok: false, error: 'Error al crear proveedor.' }
    }
  })

  // -----------------------------------------------------------------------
  // UPDATE_PROVIDER — admin
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.UPDATE_PROVIDER, async (_event, payload: unknown): Promise<IpcResult<ProviderRow>> => {
    const parsed = updateProviderSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:update-provider] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') return { ok: false, error: 'Solo disponible para los jefes.', code: 'FORBIDDEN' }

    const { id, name, phone, notes } = parsed.data
    const now = new Date().toISOString()

    try {
      const db = getDb()
      const existing = db.select().from(providers).where(eq(providers.id, id)).get()
      if (!existing) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }
      if (existing.archivedAt) return { ok: false, error: 'El proveedor está eliminado.', code: 'ARCHIVED' }

      const updates: Partial<typeof existing> = {
        updatedAt: now,
        updatedBy: session.userId,
        syncedAt: null, // marcar para re-push
      }
      if (name !== undefined) updates.name = name
      if (phone !== undefined) updates.phone = phone
      if (notes !== undefined) updates.notes = notes

      db.update(providers).set(updates).where(eq(providers.id, id)).run()

      const config = getBusinessConfig()
      pushUnsyncedProviders(config.tenant_id).catch(err =>
        log.warn('[ipc:update-provider] push falló (no bloqueante)', err)
      )

      const updated = db.select().from(providers).where(eq(providers.id, id)).get()!
      log.info('[ipc:update-provider] Proveedor actualizado', { id })
      return {
        ok: true,
        data: mapProviderRow(updated),
      }
    } catch (err) {
      log.error('[ipc:update-provider] Error', err)
      return { ok: false, error: 'Error al actualizar proveedor.' }
    }
  })

  ipcMain.handle(IPC.SET_PROVIDER_INTAKE_KIND, async (_event, payload: unknown): Promise<IpcResult<ProviderRow>> => {
    const parsed = setProviderIntakeKindSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:set-provider-intake-kind] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }

    const name = parsed.data.provider
    if (!parsed.data.providerId && (!name || name.length === 0)) {
      return { ok: false, error: 'Ingresá el proveedor.', code: 'INVALID_PAYLOAD' }
    }

    const now = new Date().toISOString()
    try {
      const db = getDb()
      let id = parsed.data.providerId
      if (id) {
        const existing = db.select().from(providers).where(eq(providers.id, id)).get()
        if (!existing) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }
        if (existing.archivedAt) {
          db.update(providers).set({
            archivedAt: null,
            updatedAt: now,
            updatedBy: session.userId,
            syncedAt: null,
          }).where(eq(providers.id, id)).run()
        }
      } else {
        id = providerIdFromName(name!)
        const existing = db.select().from(providers).where(eq(providers.id, id)).get()
        if (!existing) {
          db.insert(providers).values({
            id,
            name: name!,
            nameKey: providerNameKey(name!),
            intakeKind: parsed.data.intakeKind,
            supplyConcept: parsed.data.intakeKind === 'insumos'
              ? (parsed.data.supplyConcept?.trim() || null)
              : null,
            createdAt: now,
            createdBy: session.userId,
            syncedAt: null,
          }).run()
        } else if (existing.archivedAt) {
          db.update(providers).set({
            archivedAt: null,
            updatedAt: now,
            updatedBy: session.userId,
            syncedAt: null,
          }).where(eq(providers.id, id)).run()
        }
      }

      db.update(providers).set({
        intakeKind: parsed.data.intakeKind,
        ...(parsed.data.intakeKind === 'insumos' && parsed.data.supplyConcept != null
          ? { supplyConcept: parsed.data.supplyConcept.trim() || null }
          : {}),
        updatedAt: now,
        updatedBy: session.userId,
        syncedAt: null,
      }).where(eq(providers.id, id)).run()

      const config = getBusinessConfig()
      pushUnsyncedProviders(config.tenant_id).catch(err =>
        log.warn('[ipc:set-provider-intake-kind] push falló (no bloqueante)', err)
      )

      const row = db.select().from(providers).where(eq(providers.id, id)).get()!
      log.info('[ipc:set-provider-intake-kind] Tipo de visita', { id, intakeKind: parsed.data.intakeKind })
      return { ok: true, data: mapProviderRow(row) }
    } catch (err) {
      log.error('[ipc:set-provider-intake-kind] Error', err)
      return { ok: false, error: 'Error al guardar qué trae el proveedor.' }
    }
  })

  // -----------------------------------------------------------------------
  // ARCHIVE_PROVIDER — admin (soft-delete)
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.ARCHIVE_PROVIDER, async (_event, payload: unknown): Promise<IpcResult<void>> => {
    const parsed = archiveProviderSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:archive-provider] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') return { ok: false, error: 'Solo disponible para los jefes.', code: 'FORBIDDEN' }

    const { id } = parsed.data
    const now = new Date().toISOString()

    try {
      const db = getDb()
      const existing = db.select().from(providers).where(eq(providers.id, id)).get()
      if (!existing) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }

      db.update(providers).set({
        archivedAt: now,
        updatedAt: now,
        updatedBy: session.userId,
        syncedAt: null,
      }).where(eq(providers.id, id)).run()

      const config = getBusinessConfig()
      pushUnsyncedProviders(config.tenant_id).catch(err =>
        log.warn('[ipc:archive-provider] push falló (no bloqueante)', err)
      )

      log.info('[ipc:archive-provider] Proveedor archivado', { id })
      return { ok: true, data: undefined }
    } catch (err) {
      log.error('[ipc:archive-provider] Error', err)
      return { ok: false, error: 'Error al archivar proveedor.' }
    }
  })

  // -----------------------------------------------------------------------
  // UNARCHIVE_PROVIDER — admin: reactiva un proveedor archivado
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.UNARCHIVE_PROVIDER, async (_event, payload: unknown): Promise<IpcResult<void>> => {
    const parsed = archiveProviderSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:unarchive-provider] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') return { ok: false, error: 'Solo disponible para los jefes.', code: 'FORBIDDEN' }

    const { id } = parsed.data
    const now = new Date().toISOString()

    try {
      const db = getDb()
      const existing = db.select().from(providers).where(eq(providers.id, id)).get()
      if (!existing) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }
      if (!existing.archivedAt) return { ok: false, error: 'El proveedor no está eliminado.', code: 'CONFLICT' }

      db.update(providers).set({
        archivedAt: null,
        updatedAt: now,
        updatedBy: session.userId,
        syncedAt: null,
      }).where(eq(providers.id, id)).run()

      const config = getBusinessConfig()
      pushUnsyncedProviders(config.tenant_id).catch(err =>
        log.warn('[ipc:unarchive-provider] push falló (no bloqueante)', err)
      )
      restoreProviderLedgerInFirestore(config.tenant_id, id).catch(err =>
        log.warn('[ipc:unarchive-provider] restore ledger Firestore falló (no bloqueante)', err)
      )

      log.info('[ipc:unarchive-provider] Proveedor restaurado', { id })
      return { ok: true, data: undefined }
    } catch (err) {
      log.error('[ipc:unarchive-provider] Error', err)
      return { ok: false, error: 'Error al restaurar proveedor.' }
    }
  })

  // -----------------------------------------------------------------------
  // DELETE_PROVIDER — admin: oculta el proveedor. Conserva el ledger
  //   (deuda, pagos, historial) para poder restaurarlo. Los gastos de caja
  //   no se tocan.
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.DELETE_PROVIDER, async (_event, payload: unknown): Promise<IpcResult<void>> => {
    const parsed = archiveProviderSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:delete-provider] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') return { ok: false, error: 'Solo disponible para los jefes.', code: 'FORBIDDEN' }

    const { id } = parsed.data
    const now = new Date().toISOString()

    try {
      const db = getDb()
      const existing = db.select().from(providers).where(eq(providers.id, id)).get()
      if (!existing) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }

      db.update(providers).set({
        archivedAt: now,
        updatedAt: now,
        updatedBy: session.userId,
        syncedAt: null,
      }).where(eq(providers.id, id)).run()

      const config = getBusinessConfig()
      pushUnsyncedProviders(config.tenant_id).catch(err =>
        log.warn('[ipc:delete-provider] push falló (no bloqueante)', err)
      )

      log.info('[ipc:delete-provider] Proveedor ocultado (ledger conservado)', { id })
      return { ok: true, data: undefined }
    } catch (err) {
      log.error('[ipc:delete-provider] Error', err)
      return { ok: false, error: 'Error al eliminar proveedor.' }
    }
  })

  // -----------------------------------------------------------------------
  // GET_PROVIDER_DEBT_HISTORY — lectura de la cuenta (cajera y admin).
  //   Orden descendente por createdAt (más reciente primero).
  //   Fuente primaria: Firestore. Fallback: SQLite local.
  //   Saldar, registrar y ajustar siguen siendo solo de admin.
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.GET_PROVIDER_DEBT_HISTORY, async (_event, payload: unknown): Promise<IpcResult<ProviderAccountHistory>> => {
    const parsed = getProviderDebtHistorySchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:get-provider-debt-history] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }

    const { providerId } = parsed.data

    if (!isFirebaseAvailable()) {
      try {
        return getProviderDebtHistoryLocal(providerId, { confirmed: true })
      } catch (err) {
        log.error('[ipc:get-provider-debt-history] Error', err)
        return { ok: false, error: 'Error al obtener historial de deuda.' }
      }
    }
    if (isDebtBalanceLiveOffline('provider')) {
      // El listener ya sabe que no hay internet: preguntar solo haría esperar.
      return getProviderDebtHistoryLocal(providerId, { confirmed: false })
    }
    try {
      return await getProviderDebtHistoryFromFirestore(providerId)
    } catch (err) {
      // Sin la nube: los movimientos de esta PC, y el saldo de cada local es el
      // último confirmado. Saldar y Ajustar quedan frenados en la pantalla.
      log.error('[ipc:get-provider-debt-history] No se pudo leer la nube', err)
      try {
        return getProviderDebtHistoryLocal(providerId, { confirmed: false })
      } catch (fallbackErr) {
        log.error('[ipc:get-provider-debt-history] Fallback local también falló', fallbackErr)
        return { ok: false, error: 'Error al obtener historial de deuda.' }
      }
    }
  })

  // -----------------------------------------------------------------------
  // SETTLE_PROVIDER_DEBT — admin: registra un pago completo de la deuda con
  //   un proveedor. No requiere turno abierto (shiftId = null si no hay).
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.SETTLE_PROVIDER_DEBT, async (_event, payload: unknown): Promise<IpcResult<{ eventId: string }>> => {
    const parsed = settleProviderDebtSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:settle-provider-debt] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') return { ok: false, error: 'Solo disponible para los jefes.', code: 'FORBIDDEN' }

    const { providerId, amount, storeId: payloadStoreId } = parsed.data
    // El storeId del pago: si viene en el payload, usarlo (el admin eligió un local específico
    // al filtrar el historial). Si no, usar el storeId de sesión como fallback.
    const effectiveStoreId = payloadStoreId ?? session.storeId
    const now = new Date().toISOString()
    const eventId = uuidv4()

    try {
      const db = getDb()

      const providerRow = db.select({ name: providers.name })
        .from(providers)
        .where(eq(providers.id, providerId))
        .get()
      if (!providerRow) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }

      // Un pago es un hecho: se guarda aunque no haya internet y se sube después.
      // No depende del saldo que se ve (eso solo lo hacen Ajustar y compensar).

      // Garantizar que el admin tiene fila en la tabla users (FK created_by).
      // Un admin puede llegar aquí sin haber pasado por SELECT_STORE si solo usa el panel admin.
      const existingUser = db.select({ id: users.id }).from(users).where(eq(users.id, session.userId)).get()
      if (!existingUser) {
        db.insert(users).values({
          id: session.userId,
          storeId: session.storeId,
          name: session.displayName ?? session.userId,
          firebaseUid: session.userId,
          role: 'cashier',
          active: true,
          createdAt: now,
        }).run()
      }

      db.transaction(tx => {
        tx.insert(providerDebtEvents).values({
          id: eventId,
          storeId: effectiveStoreId,
          providerId,
          provider: providerRow.name,
          type: 'payment',
          amount,
          expenseId: null,
          shiftId: session.shiftId ?? null,
          createdAt: now,
          createdBy: session.userId,
          syncedAt: null,
        }).run()
      })

      const config = getBusinessConfig()
      pushUnsyncedDebtEvents(config.tenant_id).catch(err =>
        log.warn('[ipc:settle-provider-debt] push de eventos falló (no bloqueante)', err)
      )

      log.info('[ipc:settle-provider-debt] Deuda saldada', { providerId, amount, eventId })
      return { ok: true, data: { eventId } }
    } catch (err) {
      log.error('[ipc:settle-provider-debt] Error', err)
      return { ok: false, error: 'Error al registrar el pago.' }
    }
  })

  // -----------------------------------------------------------------------
  // RECORD_PROVIDER_LEDGER — admin: deuda o pago manual en un local (sin caja).
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.RECORD_PROVIDER_LEDGER, async (_event, payload: unknown): Promise<IpcResult<{ eventId: string }>> => {
    const parsed = recordProviderLedgerSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:record-provider-ledger] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') return { ok: false, error: 'Solo disponible para los jefes.', code: 'FORBIDDEN' }

    const { providerId, storeId, type, amount, notes } = parsed.data
    const now = new Date().toISOString()
    const eventId = uuidv4()

    try {
      const db = getDb()
      const providerRow = db.select({ name: providers.name }).from(providers).where(eq(providers.id, providerId)).get()
      if (!providerRow) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }
      const storeRow = db.select({ id: stores.id }).from(stores).where(eq(stores.id, storeId)).get()
      if (!storeRow) return { ok: false, error: 'Local no encontrado.', code: 'NOT_FOUND' }

      ensureLocalUser(db, session, now)

      const authorName =
        session.displayName
        ?? db.select({ name: users.name }).from(users).where(eq(users.id, session.userId)).get()?.name
        ?? 'admin'

      db.insert(providerDebtEvents).values({
        id: eventId,
        storeId,
        providerId,
        provider: providerRow.name,
        type,
        amount,
        expenseId: null,
        shiftId: session.shiftId ?? null,
        createdAt: now,
        createdBy: session.userId,
        notes: stampAdminAdjustAuthor(notes ?? null, authorName),
        syncedAt: null,
      }).run()

      const config = getBusinessConfig()
      pushUnsyncedDebtEvents(config.tenant_id).catch(err =>
        log.warn('[ipc:record-provider-ledger] push falló (no bloqueante)', err)
      )

      log.info('[ipc:record-provider-ledger] Evento registrado', { providerId, storeId, type, amount, eventId })
      return { ok: true, data: { eventId } }
    } catch (err) {
      log.error('[ipc:record-provider-ledger] Error', err)
      return { ok: false, error: 'Error al registrar el movimiento.' }
    }
  })

  // -----------------------------------------------------------------------
  // ADJUST_PROVIDER_DEBT — admin: deja el saldo de un local en un valor.
  //   La diferencia se calcula acá, contra el saldo confirmado de este
  //   momento, no contra el número que quedó en pantalla. Sin confirmar,
  //   no ajusta: un ajuste contra un saldo falso deja la deuda corrida.
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.ADJUST_PROVIDER_DEBT, async (_event, payload: unknown): Promise<IpcResult<{ eventId: string }>> => {
    const parsed = adjustProviderDebtSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:adjust-provider-debt] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') return { ok: false, error: 'Solo disponible para los jefes.', code: 'FORBIDDEN' }

    const { providerId, storeId, targetBalance } = parsed.data
    const now = new Date().toISOString()

    try {
      const db = getDb()
      const providerRow = db.select({ name: providers.name }).from(providers).where(eq(providers.id, providerId)).get()
      if (!providerRow) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }
      const storeRow = db.select({ id: stores.id }).from(stores).where(eq(stores.id, storeId)).get()
      if (!storeRow) return { ok: false, error: 'Local no encontrado.', code: 'NOT_FOUND' }

      const reading = await readProviderStoreBalance(providerId, storeId)
      if (!reading.confirmed) {
        log.warn('[ipc:adjust-provider-debt] Saldo sin confirmar, no se ajusta', { providerId, storeId })
        return { ok: false, error: BALANCE_UNCONFIRMED_ERROR, code: 'BALANCE_UNCONFIRMED' }
      }
      const delta = targetBalance - Math.round(reading.balance)
      if (delta === 0) return { ok: false, error: 'El saldo ya es ese valor.', code: 'NO_CHANGE' }

      ensureLocalUser(db, session, now)
      const authorName =
        session.displayName
        ?? db.select({ name: users.name }).from(users).where(eq(users.id, session.userId)).get()?.name
        ?? 'admin'

      const eventId = uuidv4()
      db.insert(providerDebtEvents).values({
        id: eventId,
        storeId,
        providerId,
        provider: providerRow.name,
        type: delta > 0 ? 'debt' : 'payment',
        amount: Math.abs(delta),
        expenseId: null,
        shiftId: session.shiftId ?? null,
        createdAt: now,
        createdBy: session.userId,
        notes: stampAdminAdjustAuthor(formatAdminAdjustNote(targetBalance), authorName),
        syncedAt: null,
      }).run()

      const config = getBusinessConfig()
      pushUnsyncedDebtEvents(config.tenant_id).catch(err =>
        log.warn('[ipc:adjust-provider-debt] push falló (no bloqueante)', err)
      )

      log.info('[ipc:adjust-provider-debt] Saldo ajustado', {
        providerId, storeId, from: reading.balance, to: targetBalance, eventId,
      })
      return { ok: true, data: { eventId } }
    } catch (err) {
      log.error('[ipc:adjust-provider-debt] Error', err)
      return { ok: false, error: 'Error al ajustar la deuda.' }
    }
  })

  // -----------------------------------------------------------------------
  // COMPENSATE_PROVIDER_STORES — admin: aplica saldos a favor contra deudas
  //   de otros locales (sin mover caja). Con los saldos confirmados por la
  //   nube, nunca con la historia local entera.
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.COMPENSATE_PROVIDER_STORES, async (_event, payload: unknown): Promise<IpcResult<{ events: number }>> => {
    const parsed = compensateProviderStoresSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:compensate-provider-stores] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin' && !session.shiftId) {
      return { ok: false, error: 'Solo disponible para los jefes o con el turno abierto.', code: 'FORBIDDEN' }
    }

    const { providerId } = parsed.data
    const now = new Date().toISOString()

    try {
      const db = getDb()
      const providerRow = db.select({ name: providers.name }).from(providers).where(eq(providers.id, providerId)).get()
      if (!providerRow) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }

      const events = db.select({
        storeId: providerDebtEvents.storeId,
        type: providerDebtEvents.type,
        amount: providerDebtEvents.amount,
        syncedAt: providerDebtEvents.syncedAt,
      }).from(providerDebtEvents).where(eq(providerDebtEvents.providerId, providerId)).all()
      const eventsByStore = new Map<string, ProviderBalanceEvent[]>()
      for (const evt of events) {
        const list = eventsByStore.get(evt.storeId) ?? []
        list.push(evt)
        eventsByStore.set(evt.storeId, list)
      }

      const storeIds = db.select({ id: stores.id }).from(stores).where(isNull(stores.archivedAt)).all().map(row => row.id)
      const byStore = new Map<string, number>()
      for (const storeId of storeIds) {
        const reading = await readProviderStoreBalance(providerId, storeId, eventsByStore.get(storeId) ?? [])
        if (!reading.confirmed) {
          log.warn('[ipc:compensate-provider-stores] Saldo sin confirmar, no se compensa', { providerId, storeId })
          return { ok: false, error: BALANCE_UNCONFIRMED_ERROR, code: 'BALANCE_UNCONFIRMED' }
        }
        const balance = Math.round(reading.balance)
        if (balance !== 0) byStore.set(storeId, balance)
      }

      const credits = [...byStore.entries()]
        .filter(([, bal]) => bal < 0)
        .map(([storeId, bal]) => ({ storeId, remaining: -bal }))
      const debts = [...byStore.entries()]
        .filter(([, bal]) => bal > 0)
        .map(([storeId, bal]) => ({ storeId, remaining: bal }))

      if (credits.length === 0 || debts.length === 0) {
        return { ok: false, error: 'No hay saldos a compensar entre locales.', code: 'CONFLICT' }
      }

      ensureLocalUser(db, session, now)

      const toInsert: Array<{ id: string; storeId: string; type: 'debt' | 'payment'; amount: number }> = []
      let i = 0
      let j = 0
      while (i < credits.length && j < debts.length) {
        const take = Math.min(credits[i].remaining, debts[j].remaining)
        toInsert.push({ id: uuidv4(), storeId: credits[i].storeId, type: 'debt', amount: take })
        toInsert.push({ id: uuidv4(), storeId: debts[j].storeId, type: 'payment', amount: take })
        credits[i].remaining -= take
        debts[j].remaining -= take
        if (credits[i].remaining === 0) i++
        if (debts[j].remaining === 0) j++
      }

      db.transaction(tx => {
        for (const row of toInsert) {
          tx.insert(providerDebtEvents).values({
            id: row.id,
            storeId: row.storeId,
            providerId,
            provider: providerRow.name,
            type: row.type,
            amount: row.amount,
            expenseId: null,
            shiftId: session.shiftId ?? null,
            createdAt: now,
            createdBy: session.userId,
            notes: 'Compensación entre locales',
            syncedAt: null,
          }).run()
        }
      })

      const config = getBusinessConfig()
      pushUnsyncedDebtEvents(config.tenant_id).catch(err =>
        log.warn('[ipc:compensate-provider-stores] push falló (no bloqueante)', err)
      )

      log.info('[ipc:compensate-provider-stores] Compensado', { providerId, events: toInsert.length })
      return { ok: true, data: { events: toInsert.length } }
    } catch (err) {
      log.error('[ipc:compensate-provider-stores] Error', err)
      return { ok: false, error: 'Error al compensar saldos.' }
    }
  })

  // -----------------------------------------------------------------------
  // PAY_PROVIDER_FROM_SHIFT — cajera/admin con turno: el efectivo sale de
  //   esta caja y se imputa como pago en uno o varios locales.
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.PAY_PROVIDER_FROM_SHIFT, async (_event, payload: unknown): Promise<IpcResult<{ expenseId: string }>> => {
    const parsed = payProviderFromShiftSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:pay-provider-from-shift] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    const { providerId, allocations, notes, shiftId: ownShiftId } = parsed.data
    const total = allocations.reduce((s, a) => s + a.amount, 0)
    const now = new Date().toISOString()
    const expenseId = uuidv4()

    try {
      const db = getDb()
      // Un jefe desde su panel dice con cuál caja paga: tiene que ser suya y estar abierta.
      const ownShift = ownShiftId && session.role === 'admin'
        ? db.select({ id: shifts.id, storeId: shifts.storeId }).from(shifts)
          .where(and(eq(shifts.id, ownShiftId), eq(shifts.userId, session.userId), isNull(shifts.closedAt))).get()
        : undefined
      const cash = ownShiftId
        ? ownShift
        : session.shiftId ? { id: session.shiftId, storeId: session.storeId } : undefined
      if (!cash) return { ok: false, error: 'No hay turno abierto.', code: 'NO_SHIFT' }

      const providerRow = db.select({ name: providers.name }).from(providers).where(eq(providers.id, providerId)).get()
      if (!providerRow) return { ok: false, error: 'Proveedor no encontrado.', code: 'NOT_FOUND' }

      for (const a of allocations) {
        const storeRow = db.select({ id: stores.id }).from(stores).where(eq(stores.id, a.storeId)).get()
        if (!storeRow) return { ok: false, error: 'Local no encontrado.', code: 'NOT_FOUND' }
      }
      // El pago se guarda aunque falte internet: la plata salió de la caja.

      ensureLocalUser(db, session, now)

      db.transaction(tx => {
        tx.insert(expenses).values({
          id: expenseId,
          storeId: cash.storeId,
          shiftId: cash.id,
          concept: null,
          providerId,
          amount: total,
          notes: notes ?? null,
          createdAt: now,
          createdBy: session.userId,
          syncedAt: null,
        }).run()

        for (const a of allocations) {
          tx.insert(providerDebtEvents).values({
            id: uuidv4(),
            storeId: a.storeId,
            providerId,
            provider: providerRow.name,
            type: 'payment',
            amount: a.amount,
            expenseId,
            shiftId: cash.id,
            createdAt: now,
            createdBy: session.userId,
            syncedAt: null,
          }).run()
        }
      })

      const config = getBusinessConfig()
      pushUnsyncedExpenses(config.tenant_id).catch(err =>
        log.warn('[ipc:pay-provider-from-shift] push gastos falló (no bloqueante)', err)
      )
      pushUnsyncedDebtEvents(config.tenant_id).catch(err =>
        log.warn('[ipc:pay-provider-from-shift] push eventos falló (no bloqueante)', err)
      )

      log.info('[ipc:pay-provider-from-shift] Pago de turno', { providerId, total, expenseId })
      return { ok: true, data: { expenseId } }
    } catch (err) {
      log.error('[ipc:pay-provider-from-shift] Error', err)
      return { ok: false, error: 'Error al registrar el pago.' }
    }
  })

  // -----------------------------------------------------------------------
  // GET_PROVIDERS_WITH_DEBT — saldo de cada proveedor por local. Solo lectura:
  //   la cajera también consulta. Los eliminados, solo para los jefes.
  // -----------------------------------------------------------------------
  ipcMain.handle(IPC.GET_PROVIDERS_WITH_DEBT, async (_event, payload: unknown): Promise<IpcResult<ProviderWithDebtRow[]>> => {
    const parsed = z.object({ includeArchived: z.boolean().optional() }).safeParse(payload ?? {})
    if (!parsed.success) {
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }

    const includeArchived = parsed.data.includeArchived === true
    if (includeArchived && session.role !== 'admin') {
      return { ok: false, error: 'Solo disponible para los jefes.', code: 'FORBIDDEN' }
    }

    try {
      return getProvidersWithDebt(includeArchived)
    } catch (err) {
      log.error('[ipc:get-providers-with-debt] Error', err)
      return { ok: false, error: 'Error al obtener deuda de proveedores.' }
    }
  })
}

// ---------------------------------------------------------------------------
// Helpers privados
// ---------------------------------------------------------------------------

function ensureLocalUser(
  db: ReturnType<typeof getDb>,
  session: ActiveSession,
  now: string,
): void {
  const existingUser = db.select({ id: users.id }).from(users).where(eq(users.id, session.userId)).get()
  if (existingUser) return
  db.insert(users).values({
    id: session.userId,
    storeId: session.storeId,
    name: session.displayName ?? session.userId,
    firebaseUid: session.userId,
    role: 'cashier',
    active: true,
    createdAt: now,
  }).run()
}

/**
 * Deuda por proveedor y local, sin leer la nube: el saldo en vivo si está,
 * o el último confirmado más lo que esta PC no subió (marcado sin confirmar).
 * Sin Firebase, la suma del libro local.
 */
function getProvidersWithDebt(includeArchived: boolean): IpcResult<ProviderWithDebtRow[]> {
  const db = getDb()

  const storeRows = db.select({ id: stores.id, name: stores.name }).from(stores).all()
  const storeNameMap = new Map(storeRows.map(s => [s.id, s.name]))
  const providerRows = db.select({ id: providers.id, name: providers.name, archivedAt: providers.archivedAt, phone: providers.phone, notes: providers.notes }).from(providers).all()

  const localEvents = db.select({
    providerId: providerDebtEvents.providerId,
    storeId: providerDebtEvents.storeId,
    type: providerDebtEvents.type,
    amount: providerDebtEvents.amount,
    syncedAt: providerDebtEvents.syncedAt,
  }).from(providerDebtEvents).all()

  const pairs = new Map<string, { providerId: string; storeId: string; events: ProviderBalanceEvent[] }>()
  function pairOf(providerId: string, storeId: string) {
    const key = `${providerId}::${storeId}`
    let pair = pairs.get(key)
    if (!pair) {
      pair = { providerId, storeId, events: [] }
      pairs.set(key, pair)
    }
    return pair
  }
  for (const evt of localEvents) {
    if (!evt.providerId) continue
    pairOf(evt.providerId, evt.storeId).events.push(evt)
  }
  const snapshots = readDebtBalanceSnapshots('provider')
  if (isFirebaseAvailable()) {
    for (const row of getLiveProviderStoreBalances()) pairOf(row.providerId, row.storeId)
    for (const key of snapshots.keys()) {
      const sep = key.indexOf('\0')
      pairOf(key.slice(0, sep), key.slice(sep + 1))
    }
  }

  const balances = new Map<string, ProviderStoreBalanceEntry>()
  for (const [key, pair] of pairs) {
    const reading = providerStoreBalanceWithoutRead({ ...pair, snapshots })
    balances.set(key, {
      providerId: pair.providerId,
      storeId: pair.storeId,
      balance: reading.balance,
      confirmed: reading.confirmed,
    })
  }

  return {
    ok: true,
    data: assembleProviderDebtRows(balances, storeNameMap, providerRows, includeArchived),
  }
}

// ---------------------------------------------------------------------------
// Helpers para GET_PROVIDER_DEBT_HISTORY
// ---------------------------------------------------------------------------

function checkpointToIso(rank: { seconds: number; nanos: number } | null | undefined): string | null {
  if (!rank) return null
  return new Date(rank.seconds * 1000 + Math.floor(rank.nanos / 1e6)).toISOString()
}

function visitConcept(names: string[]): string {
  const seen = new Set<string>()
  const labels: string[] = []
  for (const name of names) {
    const trimmed = name.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    labels.push(trimmed)
  }
  return labels.join(', ')
}

/** Total de la visita al confirmarla, guardado antes de la primera corrección. */
function originalVisitTotal(raw: string | null): number | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { total?: unknown }
    return typeof parsed.total === 'number' && Number.isFinite(parsed.total) ? parsed.total : null
  } catch (err) {
    log.warn('[providers] originalJson de una visita ilegible', err)
    return null
  }
}

function loadConfirmedVisits(db: ReturnType<typeof getDb>, providerId: string) {
  const rows = db.select({
    id: merchandiseIntakes.id,
    storeId: merchandiseIntakes.storeId,
    createdAt: merchandiseIntakes.createdAt,
    createdBy: merchandiseIntakes.createdBy,
    paidAmount: merchandiseIntakes.paidAmount,
    debtAmount: merchandiseIntakes.debtAmount,
    overpaidAmount: merchandiseIntakes.overpaidAmount,
    expenseId: merchandiseIntakes.expenseId,
    originalJson: merchandiseIntakes.originalJson,
    revisedAt: merchandiseIntakes.revisedAt,
    revisedByName: merchandiseIntakes.revisedByName,
    revisionReason: merchandiseIntakes.revisionReason,
    voided: merchandiseIntakes.voided,
  }).from(merchandiseIntakes).where(and(
    eq(merchandiseIntakes.providerId, providerId),
    eq(merchandiseIntakes.status, 'confirmed'),
  )).all()
  const ids = rows.map(row => row.id)
  const lineNames = new Map<string, string[]>()
  if (ids.length > 0) {
    const lines = db.select({
      intakeId: merchandiseIntakeLines.intakeId,
      rubroName: merchandiseIntakeLines.rubroName,
      sortOrder: merchandiseIntakeLines.sortOrder,
    }).from(merchandiseIntakeLines)
      .where(inArray(merchandiseIntakeLines.intakeId, ids))
      .all()
      .sort((a, b) => a.sortOrder - b.sortOrder)
    for (const line of lines) {
      const list = lineNames.get(line.intakeId) ?? []
      list.push(line.rubroName)
      lineNames.set(line.intakeId, list)
    }
  }
  return rows.map(row => ({
    id: row.id,
    storeId: row.storeId,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    paidAmount: row.paidAmount,
    debtAmount: row.debtAmount,
    overpaidAmount: row.overpaidAmount,
    expenseId: row.expenseId ?? null,
    concept: visitConcept(lineNames.get(row.id) ?? []),
    revision: row.revisedAt
      ? {
        reason: row.revisionReason ?? null,
        byName: row.revisedByName ?? null,
        at: row.revisedAt,
        voided: row.voided,
        originalTotal: originalVisitTotal(row.originalJson),
      }
      : null,
  }))
}

function notebookToRows(
  lines: ProviderNotebookLine[],
  storeNameMap: Map<string, string>,
  userNameMap: Map<string, string>,
): ProviderDebtEventRow[] {
  return lines.map(line => ({
    id: line.id,
    type: line.type,
    amount: line.amount,
    storeId: line.storeId,
    storeName: storeNameMap.get(line.storeId) ?? line.storeId,
    createdAt: line.createdAt,
    createdByName: userNameMap.get(line.createdBy) ?? line.createdBy,
    expenseId: line.expenseId,
    notes: line.notes,
    intakeId: line.intakeId,
    intakeCreatedAt: line.intakeCreatedAt,
    role: line.role,
    sequence: line.sequence,
    concept: line.concept,
    remainderStoreId: line.remainderStoreId,
    remainderStoreName: line.remainderStoreId
      ? (storeNameMap.get(line.remainderStoreId) ?? line.remainderStoreId)
      : null,
    revision: line.revision ?? null,
  }))
}

async function getProviderDebtHistoryFromFirestore(providerId: string): Promise<IpcResult<ProviderAccountHistory>> {
  const db = getDb()
  const storeRows = db.select({ id: stores.id, name: stores.name }).from(stores).where(isNull(stores.archivedAt)).all()
  const storeNameMap = new Map(storeRows.map(s => [s.id, s.name]))
  const userRows = db.select({ id: users.id, name: users.name }).from(users).all()
  const userNameMap = new Map(userRows.map(u => [u.id, u.name]))

  const slices = []
  for (const store of storeRows) {
    const slice = await readProviderAccountSlice(providerId, store.id)
    slices.push({
      storeId: store.id,
      openingBalance: slice.openingBalance,
      hasCheckpoint: slice.hasCheckpoint,
      checkpointAt: slice.checkpointAt,
      events: slice.events.map(event => ({ ...event, storeId: store.id })),
    })
  }

  const unsynced = db.select({
    id: providerDebtEvents.id,
    type: providerDebtEvents.type,
    amount: providerDebtEvents.amount,
    storeId: providerDebtEvents.storeId,
    createdAt: providerDebtEvents.createdAt,
    createdBy: providerDebtEvents.createdBy,
    expenseId: providerDebtEvents.expenseId,
    notes: providerDebtEvents.notes,
    correctsIntakeId: providerDebtEvents.correctsIntakeId,
    correctsOldDebt: providerDebtEvents.correctsOldDebt,
  }).from(providerDebtEvents).where(and(
    eq(providerDebtEvents.providerId, providerId),
    isNull(providerDebtEvents.syncedAt),
  )).all()

  const merged = mergeProviderAccountTails({
    slices,
    unsynced: unsynced.map(event => ({
      id: event.id,
      type: event.type,
      amount: event.amount,
      storeId: event.storeId,
      createdAt: event.createdAt,
      createdBy: event.createdBy,
      expenseId: event.expenseId ?? null,
      notes: event.notes ?? null,
      correctsIntakeId: event.correctsIntakeId ?? null,
      correctsOldDebt: event.correctsOldDebt,
    })),
  })

  const lines = weaveProviderVisits({
    events: merged.events,
    visits: loadConfirmedVisits(db, providerId),
    checkpoints: merged.openings.map(opening => ({
      storeId: opening.storeId,
      checkpointAt: opening.checkpointAt,
    })),
  })

  return {
    ok: true,
    data: {
      openings: merged.openings.map(opening => ({
        storeId: opening.storeId,
        storeName: storeNameMap.get(opening.storeId) ?? opening.storeId,
        balance: opening.balance,
        hasCheckpoint: opening.hasCheckpoint,
        checkpointAt: checkpointToIso(opening.checkpointAt),
      })),
      events: notebookToRows(lines, storeNameMap, userNameMap),
      confirmed: true,
    },
  }
}

/**
 * Historial con los movimientos que guardó esta PC. Sin Firebase es el
 * libro completo. Si la nube no contestó, el saldo de cada local no sale de
 * esta suma sino del último confirmado más lo que esta PC no subió.
 */
function getProviderDebtHistoryLocal(
  providerId: string,
  options: { confirmed: boolean },
): IpcResult<ProviderAccountHistory> {
  const db = getDb()

  const storeRows = db.select({ id: stores.id, name: stores.name }).from(stores).all()
  const storeNameMap = new Map(storeRows.map(s => [s.id, s.name]))

  const userRows = db.select({ id: users.id, name: users.name }).from(users).all()
  const userNameMap = new Map(userRows.map(u => [u.id, u.name]))

  const events = db.select({
    id: providerDebtEvents.id,
    type: providerDebtEvents.type,
    amount: providerDebtEvents.amount,
    storeId: providerDebtEvents.storeId,
    createdAt: providerDebtEvents.createdAt,
    createdBy: providerDebtEvents.createdBy,
    expenseId: providerDebtEvents.expenseId,
    notes: providerDebtEvents.notes,
    correctsIntakeId: providerDebtEvents.correctsIntakeId,
    correctsOldDebt: providerDebtEvents.correctsOldDebt,
    syncedAt: providerDebtEvents.syncedAt,
  })
    .from(providerDebtEvents)
    .where(eq(providerDebtEvents.providerId, providerId))
    .all()

  const accountEvents: ProviderAccountEvent[] = events.map(evt => ({
    id: evt.id,
    type: evt.type,
    amount: evt.amount,
    storeId: evt.storeId,
    createdAt: evt.createdAt,
    createdBy: evt.createdBy,
    expenseId: evt.expenseId ?? null,
    notes: evt.notes ?? null,
    correctsIntakeId: evt.correctsIntakeId ?? null,
    correctsOldDebt: evt.correctsOldDebt,
  }))
  const lines = weaveProviderVisits({
    events: accountEvents,
    visits: loadConfirmedVisits(db, providerId),
  })
  const rows = notebookToRows(lines, storeNameMap, userNameMap)
  if (options.confirmed) return { ok: true, data: { openings: [], events: rows, confirmed: true } }

  const snapshots = readDebtBalanceSnapshots('provider')
  const unconfirmedBalances = storeRows.map(store => ({
    storeId: store.id,
    balance: providerStoreBalanceWithoutRead({
      providerId,
      storeId: store.id,
      events: events.filter(evt => evt.storeId === store.id),
      snapshots,
    }).balance,
  }))
  return { ok: true, data: { openings: [], events: rows, confirmed: false, unconfirmedBalances } }
}

interface ProviderStoreBalanceEntry {
  balance: number
  providerId: string
  storeId: string
  confirmed: boolean
}

function assembleProviderDebtRows(
  balances: Map<string, ProviderStoreBalanceEntry>,
  storeNameMap: Map<string, string>,
  providerRows: Array<{ id: string; name: string; archivedAt: string | null; phone?: string | null; notes?: string | null }>,
  includeArchived: boolean,
): ProviderWithDebtRow[] {
  const providerNameMap = new Map(providerRows.map(p => [p.id, p.name]))
  const archivedAtMap = new Map(providerRows.map(p => [p.id, p.archivedAt ?? undefined]))
  const phoneMap = new Map(providerRows.map(p => [p.id, p.phone ?? undefined]))
  const notesMap = new Map(providerRows.map(p => [p.id, p.notes ?? undefined]))
  const byProvider = new Map<string, ProviderWithDebtRow>()

  for (const entry of balances.values()) {
    const { providerId, storeId, balance, confirmed } = entry
    const storeName = storeNameMap.get(storeId) ?? storeId
    const providerName = providerNameMap.get(providerId) ?? providerId
    const archivedAt = archivedAtMap.get(providerId)

    const existing = byProvider.get(providerId)
    if (existing) {
      existing.perStore.push({ storeId, storeName, balance })
      existing.total += balance
      if (!confirmed) existing.confirmed = false
    } else {
      byProvider.set(providerId, {
        id: providerId,
        name: providerName,
        total: balance,
        perStore: [{ storeId, storeName, balance }],
        confirmed,
        archivedAt,
        phone: phoneMap.get(providerId),
        notes: notesMap.get(providerId),
      })
    }
  }

  for (const p of providerRows) {
    if (byProvider.has(p.id)) continue
    if (p.archivedAt && !includeArchived) continue
    byProvider.set(p.id, {
      id: p.id,
      name: p.name,
      total: 0,
      perStore: [],
      confirmed: true,
      archivedAt: p.archivedAt ?? undefined,
      phone: p.phone ?? undefined,
      notes: p.notes ?? undefined,
    })
  }

  return Array.from(byProvider.values())
    .filter(r => includeArchived || !r.archivedAt)
    .map(r => ({
      ...r,
      perStore: [...r.perStore].sort((a, b) => a.storeName.localeCompare(b.storeName, 'es')),
    }))
    .sort((a, b) => b.total - a.total)
}
