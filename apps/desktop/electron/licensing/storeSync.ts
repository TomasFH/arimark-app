/**
 * Sincronización de locales (stores) con Firestore.
 *
 * Estructura Firestore:
 *   licenses/{tenantId}/stores/{storeId}
 *
 * Responsabilidades:
 *   1. pullStoresFromFirestore  — getDocs una vez; la baja remota pisa un placeholder local
 *   2. pushUnsyncedStores     — envía filas locales pendientes (no el placeholder de arranque)
 *   3. startStoreSyncListener — onSnapshot → upsert SQLite (cambios en vivo)
 *   4. stopStoreSyncListener  — cancela los listeners activos
 *
 * No-op completo cuando isFirebaseAvailable() === false (entorno dev).
 */

import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDocs,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import log from 'electron-log'
import { isNull, eq, desc, or } from 'drizzle-orm'
import { getDb } from '../db/client'
import { cashDiscountAudits, stores } from '../db/schema'
import { ensureCatalogSeedUser, seedCatalogOntoStore } from '../db/seedStoreCatalog'
import { syncCatalogWithFirestore } from './catalogSync'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import { STORE_SYNC_BOOTSTRAP, STORE_SYNC_UNARCHIVE } from './storeSyncMarkers'
import {
  normalizeButcherValeDiscountRule,
  normalizeCashDiscountRule,
  normalizeSurchargePercent,
  parseCashDiscountSchedule,
  parseHoursSchedule,
  serializeCashDiscountSchedule,
  serializeHoursSchedule,
} from '@carniceria/shared'
import { v4 as uuidv4 } from 'uuid'

const listeners: Unsubscribe[] = []

interface RemoteStoreDoc {
  id: string
  name: string
  address?: string | null
  createdAt: string
  archivedAt?: string | null
  /** ISO de una restauración explícita. Sin esto, un alta local no revive un local eliminado. */
  reactivatedAt?: string | null
  morningStart?: string | null
  morningEnd?: string | null
  afternoonStart?: string | null
  afternoonEnd?: string | null
  hoursSchedule?: unknown
  cashDiscountMinAmount?: number | null
  cashDiscountPercent?: number | null
  cashDiscountSchedule?: unknown
  cashDiscountAudits?: unknown
  butcherValeMinAmount?: number | null
  butcherValePercentAbove?: number | null
  butcherValePercentBelow?: number | null
  /** Recargo del «Efectivo por digital», % entero. Ausente en documentos viejos = 0. */
  digitalCashSurchargePercent?: number | null
  /** Último cambio de los descuentos. Sin esto (documento viejo) vale el último cambio anotado. */
  discountRulesUpdatedAt?: string | null
  /** Margen de la caja (igual en todos los locales). Gana el cambio más nuevo. */
  cashMargin?: number | null
  cashMarginUpdatedAt?: string | null
  cashMarginUpdatedBy?: string | null
}

function hoursScheduleForSqlite(raw: unknown): string | null {
  return serializeHoursSchedule(parseHoursSchedule(raw) ?? [])
}

const CASH_DISCOUNT_AUDIT_PUSH_LIMIT = 20

interface RemoteCashDiscountAudit {
  id: string
  createdAt: string
  actorUserId: string
  actorName: string
  previousMinAmount: number
  previousPercent: number
  nextMinAmount: number
  nextPercent: number
  kind: 'cash' | 'butcher_vale' | 'digital_surcharge'
  previousPercentBelow: number | null
  nextPercentBelow: number | null
}

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function parseRemoteAudits(raw: unknown): RemoteCashDiscountAudit[] {
  if (!Array.isArray(raw)) return []
  const out: RemoteCashDiscountAudit[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    if (typeof rec.id !== 'string' || typeof rec.createdAt !== 'string') continue
    out.push({
      id: rec.id,
      createdAt: rec.createdAt,
      actorUserId: typeof rec.actorUserId === 'string' ? rec.actorUserId : '',
      actorName: typeof rec.actorName === 'string' ? rec.actorName : '',
      previousMinAmount: Number(rec.previousMinAmount) || 0,
      previousPercent: Number(rec.previousPercent) || 0,
      nextMinAmount: Number(rec.nextMinAmount) || 0,
      nextPercent: Number(rec.nextPercent) || 0,
      kind: rec.kind === 'butcher_vale' || rec.kind === 'digital_surcharge' ? rec.kind : 'cash',
      previousPercentBelow: optionalNumber(rec.previousPercentBelow),
      nextPercentBelow: optionalNumber(rec.nextPercentBelow),
    })
  }
  return out.slice(0, CASH_DISCOUNT_AUDIT_PUSH_LIMIT)
}

function mergeRemoteAudits(storeId: string, remote: RemoteCashDiscountAudit[]): void {
  if (remote.length === 0) return
  const db = getDb()
  for (const row of remote) {
    const existing = db.select({ id: cashDiscountAudits.id })
      .from(cashDiscountAudits)
      .where(eq(cashDiscountAudits.id, row.id))
      .get()
    if (existing) continue
    db.insert(cashDiscountAudits).values({
      id: row.id || uuidv4(),
      storeId,
      actorUserId: row.actorUserId || 'remote',
      actorName: row.actorName || 'remoto',
      createdAt: row.createdAt,
      previousMinAmount: row.previousMinAmount,
      previousPercent: row.previousPercent,
      nextMinAmount: row.nextMinAmount,
      nextPercent: row.nextPercent,
      kind: row.kind,
      previousPercentBelow: row.previousPercentBelow,
      nextPercentBelow: row.nextPercentBelow,
    }).run()
  }
}

function auditsForPush(storeId: string): RemoteCashDiscountAudit[] {
  const db = getDb()
  return db
    .select()
    .from(cashDiscountAudits)
    .where(eq(cashDiscountAudits.storeId, storeId))
    .orderBy(desc(cashDiscountAudits.createdAt))
    .limit(CASH_DISCOUNT_AUDIT_PUSH_LIMIT)
    .all()
    .map(r => ({
      id: r.id,
      createdAt: r.createdAt,
      actorUserId: r.actorUserId,
      actorName: r.actorName,
      previousMinAmount: r.previousMinAmount,
      previousPercent: r.previousPercent,
      nextMinAmount: r.nextMinAmount,
      nextPercent: r.nextPercent,
      kind: r.kind,
      previousPercentBelow: r.previousPercentBelow ?? null,
      nextPercentBelow: r.nextPercentBelow ?? null,
    }))
}

interface RemoteDiscountRules {
  cashDiscountMinAmount: number
  cashDiscountPercent: number
  cashDiscountSchedule: string | null
  butcherValeMinAmount: number
  butcherValePercentAbove: number
  butcherValePercentBelow: number
  digitalCashSurchargePercent: number
  /** '' = sin fecha (documento viejo sin cambios anotados). */
  updatedAt: string
}

/**
 * Fecha del último cambio de descuentos del documento. Un documento viejo no la
 * trae: se usa el cambio anotado más nuevo (las anotaciones viajan entre PCs).
 */
function remoteDiscountRules(data: RemoteStoreDoc): RemoteDiscountRules {
  const cash = normalizeCashDiscountRule(data.cashDiscountMinAmount, data.cashDiscountPercent)
  const butcher = normalizeButcherValeDiscountRule(
    data.butcherValeMinAmount,
    data.butcherValePercentAbove,
    data.butcherValePercentBelow,
  )
  let updatedAt = typeof data.discountRulesUpdatedAt === 'string' ? data.discountRulesUpdatedAt.trim() : ''
  if (!updatedAt) {
    for (const audit of parseRemoteAudits(data.cashDiscountAudits)) {
      if (audit.createdAt > updatedAt) updatedAt = audit.createdAt
    }
  }
  return {
    cashDiscountMinAmount: cash.minAmount,
    cashDiscountPercent: cash.percent,
    cashDiscountSchedule: serializeCashDiscountSchedule(parseCashDiscountSchedule(data.cashDiscountSchedule)),
    butcherValeMinAmount: butcher.minAmount,
    butcherValePercentAbove: butcher.percentAbove,
    butcherValePercentBelow: butcher.percentBelow,
    digitalCashSurchargePercent: normalizeSurchargePercent(data.digitalCashSurchargePercent),
    updatedAt,
  }
}

/**
 * Descuentos (efectivo y vales de carniceros): gana el cambio más nuevo, no la PC.
 * Va aparte del resto del local para que editar el horario en una PC atrasada no
 * suba un descuento viejo, ni un descuento viejo de la nube pise uno más nuevo de acá.
 *
 * Devuelve true si esta PC tiene uno más nuevo y hay que volver a subirlo.
 */
function reconcileDiscountRules(
  id: string,
  existing: { syncedAt: string | null; discountRulesUpdatedAt: string | null; discountRulesPending: boolean },
  remote: RemoteDiscountRules,
): boolean {
  const localTs = existing.discountRulesUpdatedAt ?? ''
  const localNewer = remote.updatedAt < localTs
  if (localNewer || (remote.updatedAt === localTs && existing.discountRulesPending)) {
    if (!localNewer) return false
    const syncedAt = existing.syncedAt === STORE_SYNC_UNARCHIVE ? existing.syncedAt : null
    getDb().update(stores).set({ discountRulesPending: true, syncedAt }).where(eq(stores.id, id)).run()
    log.info('[storeSync] Descuentos de esta PC más nuevos que los de la nube: se vuelven a subir', { id })
    return true
  }
  getDb().update(stores).set({
    cashDiscountMinAmount: remote.cashDiscountMinAmount,
    cashDiscountPercent: remote.cashDiscountPercent,
    cashDiscountSchedule: remote.cashDiscountSchedule,
    butcherValeMinAmount: remote.butcherValeMinAmount,
    butcherValePercentAbove: remote.butcherValePercentAbove,
    butcherValePercentBelow: remote.butcherValePercentBelow,
    digitalCashSurchargePercent: remote.digitalCashSurchargePercent,
    discountRulesUpdatedAt: remote.updatedAt || null,
    discountRulesPending: false,
  }).where(eq(stores.id, id)).run()
  return false
}

interface RemoteCashMargin {
  margin: number | null
  /** '' = la nube no lo tiene. */
  updatedAt: string
  updatedBy: string | null
}

function remoteCashMargin(data: RemoteStoreDoc): RemoteCashMargin {
  const updatedAt = typeof data.cashMarginUpdatedAt === 'string' ? data.cashMarginUpdatedAt.trim() : ''
  return {
    margin: optionalNumber(data.cashMargin),
    updatedAt,
    updatedBy: typeof data.cashMarginUpdatedBy === 'string' ? data.cashMarginUpdatedBy : null,
  }
}

/**
 * Margen de la caja: gana el cambio más nuevo, como los descuentos.
 * Devuelve true si esta PC tiene uno más nuevo y hay que volver a subirlo.
 */
function reconcileCashMargin(
  id: string,
  existing: { syncedAt: string | null; cashMarginUpdatedAt: string | null; cashMarginPending: boolean },
  remote: RemoteCashMargin,
): boolean {
  const localTs = existing.cashMarginUpdatedAt ?? ''
  if (remote.updatedAt < localTs) {
    if (existing.cashMarginPending) return false
    const syncedAt = existing.syncedAt === STORE_SYNC_UNARCHIVE ? existing.syncedAt : null
    getDb().update(stores).set({ cashMarginPending: true, syncedAt }).where(eq(stores.id, id)).run()
    return true
  }
  if (remote.updatedAt === localTs) return false
  getDb().update(stores).set({
    cashMargin: remote.margin,
    cashMarginUpdatedAt: remote.updatedAt,
    cashMarginUpdatedBy: remote.updatedBy,
    cashMarginPending: false,
  }).where(eq(stores.id, id)).run()
  return false
}

/**
 * true si el local quedó archivado y hay que volver a empujar esa baja
 * (otro dispositivo había republicado el placeholder como activo).
 */
function upsertStoreFromRemote(data: RemoteStoreDoc, docId: string, tenantId: string): boolean {
  const db = getDb()
  const now = new Date().toISOString()
  const id = data.id || docId
  const hoursSchedule = hoursScheduleForSqlite(data.hoursSchedule)
  const discountRules = remoteDiscountRules(data)
  const remoteArchived = data.archivedAt ?? null
  const reactivatedAt = typeof data.reactivatedAt === 'string' ? data.reactivatedAt : null

  const existing = db
    .select({
      syncedAt: stores.syncedAt,
      archivedAt: stores.archivedAt,
      discountRulesUpdatedAt: stores.discountRulesUpdatedAt,
      discountRulesPending: stores.discountRulesPending,
      cashMarginUpdatedAt: stores.cashMarginUpdatedAt,
      cashMarginPending: stores.cashMarginPending,
    })
    .from(stores)
    .where(eq(stores.id, id))
    .get()
  const cashMargin = remoteCashMargin(data)

  let repushDiscounts = false
  if (existing) {
    mergeRemoteAudits(id, parseRemoteAudits(data.cashDiscountAudits))
    repushDiscounts = reconcileDiscountRules(id, existing, discountRules)
    if (reconcileCashMargin(id, existing, cashMargin)) repushDiscounts = true
    if (repushDiscounts) existing.syncedAt = existing.syncedAt === STORE_SYNC_UNARCHIVE ? existing.syncedAt : null
  }

  if (existing?.archivedAt && !remoteArchived) {
    const restoreWins = reactivatedAt != null && reactivatedAt > existing.archivedAt
    if (!restoreWins) {
      if (existing.syncedAt !== null && existing.syncedAt !== STORE_SYNC_UNARCHIVE) {
        db.update(stores).set({ syncedAt: null }).where(eq(stores.id, id)).run()
        return true
      }
      return repushDiscounts
    }
  } else if (existing && keepLocalStoreEdit(existing, remoteArchived)) {
    return repushDiscounts
  }
  const isNew = !existing

  db.insert(stores).values({
    id,
    name: data.name,
    address: data.address ?? null,
    createdAt: data.createdAt,
    archivedAt: data.archivedAt ?? null,
    morningStart: data.morningStart ?? null,
    morningEnd: data.morningEnd ?? null,
    afternoonStart: data.afternoonStart ?? null,
    afternoonEnd: data.afternoonEnd ?? null,
    hoursSchedule,
    cashDiscountMinAmount: discountRules.cashDiscountMinAmount,
    cashDiscountPercent: discountRules.cashDiscountPercent,
    cashDiscountSchedule: discountRules.cashDiscountSchedule,
    butcherValeMinAmount: discountRules.butcherValeMinAmount,
    butcherValePercentAbove: discountRules.butcherValePercentAbove,
    butcherValePercentBelow: discountRules.butcherValePercentBelow,
    digitalCashSurchargePercent: discountRules.digitalCashSurchargePercent,
    discountRulesUpdatedAt: discountRules.updatedAt || null,
    discountRulesPending: false,
    cashMargin: cashMargin.margin,
    cashMarginUpdatedAt: cashMargin.updatedAt || null,
    cashMarginUpdatedBy: cashMargin.updatedBy,
    cashMarginPending: false,
    syncedAt: now,
  })
    .onConflictDoUpdate({
      target: stores.id,
      set: {
        name: data.name,
        address: data.address ?? null,
        archivedAt: data.archivedAt ?? null,
        morningStart: data.morningStart ?? null,
        morningEnd: data.morningEnd ?? null,
        afternoonStart: data.afternoonStart ?? null,
        afternoonEnd: data.afternoonEnd ?? null,
        hoursSchedule,
        syncedAt: now,
      },
    })
    .run()

  if (!existing) mergeRemoteAudits(id, parseRemoteAudits(data.cashDiscountAudits))

  if (isNew) {
    // El local ya existe en la nube: la lista de fábrica es solo un relleno
    // (fecha vieja) y no se publica. Se baja el catálogo real del local, que le gana.
    const seedUserId = ensureCatalogSeedUser(now)
    seedCatalogOntoStore({ storeId: id, createdByUserId: seedUserId })
    if (!remoteArchived) {
      syncCatalogWithFirestore(tenantId, id).catch(err =>
        log.warn('[storeSync] Sync del catálogo al alta remota falló (no bloqueante)', { id, err }),
      )
    }
  }
  return repushDiscounts
}

/**
 * Una edición local todavía no empujada no se pisa con un snapshot activo viejo.
 * Si el remoto está eliminado y el local sigue activo, gana la baja compartida:
 * el placeholder que cada PC crea al arrancar no es una restauración.
 */
function keepLocalStoreEdit(
  existing: { syncedAt: string | null; archivedAt: string | null },
  remoteArchived: string | null,
): boolean {
  if (existing.syncedAt === STORE_SYNC_UNARCHIVE) return true
  if (existing.syncedAt !== null) return false
  if (existing.archivedAt && !remoteArchived) return true
  if (!existing.archivedAt && !remoteArchived) return true
  if (!existing.archivedAt && remoteArchived) return false
  return true
}

// ---------------------------------------------------------------------------
// Push: stores locales → Firestore
// ---------------------------------------------------------------------------

/**
 * Envía locales con syncedAt=null a Firestore y marca syncedAt tras éxito.
 */
export async function pushUnsyncedStores(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return

  const db = getDb()
  const pending = db.select().from(stores).where(
    or(isNull(stores.syncedAt), eq(stores.syncedAt, STORE_SYNC_UNARCHIVE)),
  ).all()

  if (pending.length === 0) return

  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const now = new Date().toISOString()

  for (const s of pending) {
    try {
      const ref = doc(firestore, 'licenses', tenantId, 'stores', s.id)
      const payload: RemoteStoreDoc = {
        id: s.id,
        name: s.name,
        address: s.address ?? null,
        createdAt: s.createdAt,
        archivedAt: s.archivedAt ?? null,
        morningStart: s.morningStart ?? null,
        morningEnd: s.morningEnd ?? null,
        afternoonStart: s.afternoonStart ?? null,
        afternoonEnd: s.afternoonEnd ?? null,
        hoursSchedule: parseHoursSchedule(s.hoursSchedule) ?? null,
      }
      // Los descuentos suben solo si se cambiaron acá. Si no, `merge` deja los de la nube.
      const pushDiscounts = s.discountRulesPending
      if (pushDiscounts) {
        payload.cashDiscountMinAmount = s.cashDiscountMinAmount ?? 0
        payload.cashDiscountPercent = s.cashDiscountPercent ?? 0
        payload.cashDiscountSchedule = parseCashDiscountSchedule(s.cashDiscountSchedule)
        payload.butcherValeMinAmount = s.butcherValeMinAmount ?? 0
        payload.butcherValePercentAbove = s.butcherValePercentAbove ?? 0
        payload.butcherValePercentBelow = s.butcherValePercentBelow ?? 0
        payload.digitalCashSurchargePercent = s.digitalCashSurchargePercent ?? 0
        // Sin fecha (dato de antes de esta versión): las PCs usan el último cambio anotado.
        payload.discountRulesUpdatedAt = s.discountRulesUpdatedAt ?? null
        payload.cashDiscountAudits = auditsForPush(s.id)
      }
      // El margen sube solo si se cambió acá, igual que los descuentos.
      const pushMargin = s.cashMarginPending && s.cashMarginUpdatedAt != null
      if (pushMargin) {
        payload.cashMargin = s.cashMargin ?? null
        payload.cashMarginUpdatedAt = s.cashMarginUpdatedAt
        payload.cashMarginUpdatedBy = s.cashMarginUpdatedBy ?? null
      }
      if (s.syncedAt === STORE_SYNC_UNARCHIVE) {
        payload.reactivatedAt = new Date().toISOString()
      }
      await setDoc(ref, payload, { merge: true })

      db.update(stores)
        .set({
          syncedAt: now,
          ...(pushDiscounts ? { discountRulesPending: false } : {}),
          ...(pushMargin ? { cashMarginPending: false } : {}),
        })
        .where(eq(stores.id, s.id))
        .run()
    } catch (err) {
      log.error('[storeSync] Error al pushear store', { id: s.id, err })
    }
  }

  log.info('[storeSync] Stores pusheados', { count: pending.length })
}

// ---------------------------------------------------------------------------
// Pull bloqueante: Firestore → cache local (antes del store picker)
// ---------------------------------------------------------------------------

/**
 * Trae todos los locales del tenant y los upsertea en SQLite.
 * Usar en login (await) para que getStores() vea nombres/datos actualizados.
 */
export async function pullStoresFromFirestore(tenantId: string): Promise<{ ok: boolean; ids: string[] }> {
  if (!isFirebaseAvailable()) return { ok: false, ids: [] }

  try {
    const app = getFirebaseApp()
    const firestore = getFirestore(app)
    const col = collection(firestore, 'licenses', tenantId, 'stores')
    const snap = await getDocs(col)
    const ids: string[] = []

    for (const d of snap.docs) {
      ids.push(d.id)
      try {
        const data = d.data() as RemoteStoreDoc
        if (!data.name || !data.createdAt) {
          log.warn('[storeSync] Documento store incompleto, omitido', { id: d.id })
          continue
        }
        upsertStoreFromRemote(data, d.id, tenantId)
      } catch (err) {
        log.error('[storeSync] Error al upsertear store en pull', { id: d.id, err })
      }
    }

    log.info('[storeSync] Stores bajados de Firestore', { count: snap.size })
    return { ok: true, ids }
  } catch (err) {
    log.error('[storeSync] Error en pullStoresFromFirestore', err)
    return { ok: false, ids: [] }
  }
}

/**
 * El placeholder de arranque solo se publica si Firestore todavía no tiene ese id.
 * Si el remoto ya lo conoce (aunque esté eliminado), el pull ya lo aplicó.
 */
function promoteBootstrapsMissingFromRemote(remoteIds: string[]): void {
  const known = new Set(remoteIds)
  const db = getDb()
  const bootstraps = db.select({ id: stores.id })
    .from(stores)
    .where(eq(stores.syncedAt, STORE_SYNC_BOOTSTRAP))
    .all()
  for (const row of bootstraps) {
    if (known.has(row.id)) continue
    db.update(stores).set({ syncedAt: null }).where(eq(stores.id, row.id)).run()
  }
}

/**
 * Pull primero, después push. Así un placeholder local no pisa una baja ya compartida.
 * Debe await-earse en login antes de que el renderer llame getStores().
 */
export async function ensureStoresSynced(tenantId: string): Promise<void> {
  const pulled = await pullStoresFromFirestore(tenantId)
  if (pulled.ok) promoteBootstrapsMissingFromRemote(pulled.ids)
  await pushUnsyncedStores(tenantId)
  startStoreSyncListener(tenantId)
}

/**
 * Copia los locales activos de SQLite a cada cuenta de carnicero.
 * El celu viejo solo muestra `authorizedStores` del perfil, no el local habitual.
 */
export async function publishButcherStoreList(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return
  const ids = getDb()
    .select({ id: stores.id })
    .from(stores)
    .where(isNull(stores.archivedAt))
    .all()
    .map(row => row.id)
  const { syncButcherAuthorizedStores } = await import('./tenantAuth')
  await syncButcherAuthorizedStores(tenantId, ids)
}

// ---------------------------------------------------------------------------
// Listener: Firestore → cache local
// ---------------------------------------------------------------------------

/**
 * Inicia un onSnapshot sobre la colección stores del tenant.
 * Cada cambio remoto se upsertea en la cache local.
 */
export function startStoreSyncListener(tenantId: string): void {
  if (!isFirebaseAvailable()) {
    log.info('[storeSync] Firebase no disponible (dev) — listener omitido')
    return
  }

  // Evitar listeners duplicados si se llama más de una vez (login + select-store).
  if (listeners.length > 0) {
    log.info('[storeSync] Listener ya activo — omitido')
    return
  }

  try {
    const app = getFirebaseApp()
    const firestore = getFirestore(app)
    const col = collection(firestore, 'licenses', tenantId, 'stores')

    const unsub = onSnapshot(col, snapshot => {
      for (const change of snapshot.docChanges()) {
        if (change.type === 'removed') continue

        try {
          const data = change.doc.data() as RemoteStoreDoc
          if (!data.name || !data.createdAt) continue
          if (upsertStoreFromRemote(data, change.doc.id, tenantId)) {
            void pushUnsyncedStores(tenantId)
          }
        } catch (err) {
          log.error('[storeSync] Error al upsertear store desde snapshot', {
            id: change.doc.id,
            err,
          })
        }
      }
    }, err => {
      log.error('[storeSync] Error en listener de stores', err)
    })

    listeners.push(unsub)
    log.info('[storeSync] Listener de stores iniciado')
  } catch (err) {
    log.error('[storeSync] No se pudo iniciar el listener', err)
  }
}

/** Detiene todos los listeners activos de storeSync. */
export function stopStoreSyncListener(): void {
  for (const unsub of listeners) {
    try {
      unsub()
    } catch (err) {
      log.warn('[storeSync] Error al detener listener', err)
    }
  }
  listeners.length = 0
  log.info('[storeSync] Listeners detenidos')
}
