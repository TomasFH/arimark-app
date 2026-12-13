/**
 * Sync de clientes de fiado + ledger debt_events con Firestore.
 * Paths:
 *   licenses/{tenant}/customers/{id}
 *   licenses/{tenant}/customerDebtEvents/{id}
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
import { eq, isNull } from 'drizzle-orm'
import { getDb } from '../db/client'
import { customers, debtEvents, sales, shifts } from '../db/schema'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import { ensureUserStub } from './syncUserStub'
import { notifyRenderer } from './notifyRenderer'
import { IPC } from '../ipc/channels'
import { writeDebtEventOnce } from './debtCheckpoint'
import { touchDebtCheckpointTail } from './debtCheckpointTail'

interface RemoteCustomerDoc {
  id: string
  storeId: string
  name: string
  dni?: string | null
  phone?: string | null
  type?: 'restaurant' | 'wholesale' | 'other' | null
  notes?: string | null
  active?: boolean
  createdAt?: string
  createdBy?: string
  deleted?: boolean
}

interface RemoteDebtEventDoc {
  id: string
  customerId: string
  saleId?: string | null
  storeId: string
  eventType: 'created' | 'debt' | 'partial_payment' | 'paid' | 'cancelled' | 'reopened'
  amount: number
  dueDate?: string | null
  notes?: string | null
  paymentMethod?: 'cash' | 'debit' | 'wallet' | 'credit' | null
  shiftId?: string | null
  createdAt?: string
  createdBy?: string
  /** PC que escribió el evento. Ausente en los del celu y en los viejos. */
  deviceHint?: string | null
  /** Quién lo hizo, guardado en el momento. Ausente en los viejos y en los del celu. */
  createdByName?: string | null
  /** En un 'reopened': el cobro que anula. */
  voidsEventId?: string | null
  deleted?: boolean
}

const customerListeners: Unsubscribe[] = []
const debtListeners: Unsubscribe[] = []

const MAX_PENDING_EVENTS = 500
const pendingDebtEvents = new Map<string, { data: RemoteDebtEventDoc; docId: string }>()

function notifyDebtsUpdated(): void {
  notifyRenderer(IPC.DEBT_SYNC_UPDATED)
}

function upsertCustomerFromRemote(data: RemoteCustomerDoc, docId: string): void {
  const db = getDb()
  const now = new Date().toISOString()
  const id = data.id || docId

  if (data.deleted) {
    // No hard-delete si hay eventos locales; marcar inactivo
    db.update(customers).set({ active: false, syncedAt: now }).where(eq(customers.id, id)).run()
    return
  }

  const createdBy = data.createdBy || 'remote-debt-unknown'
  const createdAt = data.createdAt || now
  ensureUserStub(createdBy, data.storeId)

  db.insert(customers)
    .values({
      id,
      storeId: data.storeId,
      name: data.name,
      dni: data.dni ?? null,
      phone: data.phone ?? null,
      type: data.type ?? null,
      notes: data.notes ?? null,
      active: data.active ?? true,
      createdAt,
      createdBy,
      syncedAt: now,
    })
    .onConflictDoUpdate({
      target: customers.id,
      set: {
        storeId: data.storeId,
        name: data.name,
        dni: data.dni ?? null,
        phone: data.phone ?? null,
        type: data.type ?? null,
        notes: data.notes ?? null,
        active: data.active ?? true,
        syncedAt: now,
      },
    })
    .run()

  retryPendingDebtEvents()
  notifyDebtsUpdated()
}

function queuePendingDebtEvent(data: RemoteDebtEventDoc, docId: string): void {
  if (pendingDebtEvents.size >= MAX_PENDING_EVENTS && !pendingDebtEvents.has(docId)) {
    const oldest = pendingDebtEvents.keys().next().value
    if (oldest) pendingDebtEvents.delete(oldest)
  }
  pendingDebtEvents.set(docId, { data, docId })
}

function retryPendingDebtEvents(): void {
  for (const [id, item] of [...pendingDebtEvents.entries()]) {
    if (upsertDebtEventFromRemote(item.data, item.docId, false)) {
      pendingDebtEvents.delete(id)
    }
  }
}

export function applyRemoteCustomerDebtEvent(data: RemoteDebtEventDoc, docId: string): boolean {
  return upsertDebtEventFromRemote(data, docId)
}

function upsertDebtEventFromRemote(
  data: RemoteDebtEventDoc,
  docId: string,
  enqueueIfOrphan = true,
): boolean {
  const db = getDb()
  const now = new Date().toISOString()
  const id = data.id || docId

  if (data.deleted) {
    db.delete(debtEvents).where(eq(debtEvents.id, id)).run()
    pendingDebtEvents.delete(id)
    notifyDebtsUpdated()
    return true
  }

  const customer = db.select({ id: customers.id }).from(customers).where(eq(customers.id, data.customerId)).all()[0]
  if (!customer) {
    log.warn('[customerDebtSync] Debt event sin cliente local — en cola', { id, customerId: data.customerId })
    if (enqueueIfOrphan) queuePendingDebtEvent(data, docId)
    return false
  }

  const createdBy = data.createdBy || 'remote-debt-unknown'
  ensureUserStub(createdBy, data.storeId)

  const existing = db
    .select({ syncedAt: debtEvents.syncedAt })
    .from(debtEvents)
    .where(eq(debtEvents.id, id))
    .get()
  if (existing && existing.syncedAt === null) return true

  let saleId: string | null = data.saleId ?? null
  if (saleId) {
    const sale = db.select({ id: sales.id }).from(sales).where(eq(sales.id, saleId)).all()[0]
    if (!sale) saleId = null
  }

  let shiftId: string | null = data.shiftId ?? null
  if (shiftId) {
    const shift = db.select({ id: shifts.id }).from(shifts).where(eq(shifts.id, shiftId)).all()[0]
    if (!shift) shiftId = null
  }

  const eventType = data.eventType === 'debt' ? 'created' : data.eventType
  const absAmount = Math.abs(data.amount)
  const amount = eventType === 'created' || eventType === 'reopened' ? absAmount : -absAmount
  const createdAt = data.createdAt || now

  db.insert(debtEvents)
    .values({
      id,
      customerId: data.customerId,
      saleId,
      storeId: data.storeId,
      eventType,
      amount,
      dueDate: data.dueDate ?? null,
      notes: data.notes ?? null,
      paymentMethod: data.paymentMethod ?? null,
      shiftId,
      deviceHint: data.deviceHint ?? null,
      createdByName: data.createdByName ?? null,
      voidsEventId: data.voidsEventId ?? null,
      createdAt,
      createdBy,
      syncedAt: now,
    })
    .onConflictDoUpdate({
      target: debtEvents.id,
      set: {
        customerId: data.customerId,
        saleId,
        storeId: data.storeId,
        eventType,
        amount,
        dueDate: data.dueDate ?? null,
        notes: data.notes ?? null,
        paymentMethod: data.paymentMethod ?? null,
        shiftId,
        deviceHint: data.deviceHint ?? null,
        createdByName: data.createdByName ?? null,
        voidsEventId: data.voidsEventId ?? null,
        syncedAt: now,
      },
    })
    .run()

  notifyDebtsUpdated()
  return true
}

/**
 * Altas de fiado anteriores a 2026-08-24 no guardaban shiftId.
 * Completa el campo desde la venta y deja syncedAt=null para re-pushear.
 * Si el evento ya estaba en la nube, la subida no lo toca (no se recuenta):
 * el turno queda completo solo en esta PC.
 */
export function backfillDebtEventShiftIdsFromSales(): number {
  const db = getDb()
  const rows = db
    .select({
      id: debtEvents.id,
      saleId: debtEvents.saleId,
      shiftId: debtEvents.shiftId,
    })
    .from(debtEvents)
    .all()

  let updated = 0
  for (const row of rows) {
    if (row.shiftId || !row.saleId) continue
    const sale = db.select({ shiftId: sales.shiftId }).from(sales).where(eq(sales.id, row.saleId)).get()
    if (!sale?.shiftId) continue
    db.update(debtEvents)
      .set({ shiftId: sale.shiftId, syncedAt: null })
      .where(eq(debtEvents.id, row.id))
      .run()
    updated += 1
  }
  if (updated > 0) {
    log.info('[customerDebtSync] Backfill shiftId en fiados', { count: updated })
  }
  return updated
}

export async function pushUnsyncedCustomers(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return

  const db = getDb()
  const pending = db.select().from(customers).where(isNull(customers.syncedAt)).all()
  if (pending.length === 0) return

  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const now = new Date().toISOString()

  for (const row of pending) {
    try {
      const ref = doc(firestore, 'licenses', tenantId, 'customers', row.id)
      await setDoc(ref, {
        id: row.id,
        storeId: row.storeId,
        name: row.name,
        dni: row.dni ?? null,
        phone: row.phone ?? null,
        type: row.type ?? null,
        notes: row.notes ?? null,
        active: row.active,
        createdAt: row.createdAt,
        createdBy: row.createdBy,
        deleted: false,
      }, { merge: true })

      db.update(customers).set({ syncedAt: now }).where(eq(customers.id, row.id)).run()
    } catch (err) {
      log.error('[customerDebtSync] Error al pushear customer', { id: row.id, err })
    }
  }

  log.info('[customerDebtSync] Customers pusheados', { count: pending.length })
}

export async function pushUnsyncedCustomerDebtEvents(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return

  backfillDebtEventShiftIdsFromSales()

  const db = getDb()
  const pending = db.select().from(debtEvents).where(isNull(debtEvents.syncedAt)).all()
  if (pending.length === 0) return

  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const now = new Date().toISOString()

  for (const row of pending) {
    try {
      const ref = doc(firestore, 'licenses', tenantId, 'customerDebtEvents', row.id)
      const plan = await writeDebtEventOnce(ref, {
        id: row.id,
        customerId: row.customerId,
        saleId: row.saleId ?? null,
        storeId: row.storeId,
        eventType: row.eventType,
        amount: row.amount,
        dueDate: row.dueDate ?? null,
        notes: row.notes ?? null,
        paymentMethod: row.paymentMethod ?? null,
        shiftId: row.shiftId ?? null,
        deviceHint: row.deviceHint ?? null,
        createdByName: row.createdByName ?? null,
        voidsEventId: row.voidsEventId ?? null,
        createdAt: row.createdAt,
        createdBy: row.createdBy,
        deleted: false,
      })

      if (plan !== 'skip') {
        await touchDebtCheckpointTail({
          tenantId,
          kind: 'customer',
          entityId: row.customerId,
          storeId: row.storeId,
        })
      }

      db.update(debtEvents).set({ syncedAt: now }).where(eq(debtEvents.id, row.id)).run()
    } catch (err) {
      log.error('[customerDebtSync] Error al pushear debt event', { id: row.id, err })
    }
  }

  log.info('[customerDebtSync] Customer debt events pusheados', { count: pending.length })
}

export async function pullCustomersFromFirestore(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return

  try {
    const app = getFirebaseApp()
    const firestore = getFirestore(app)
    const col = collection(firestore, 'licenses', tenantId, 'customers')
    const snap = await getDocs(col)

    for (const d of snap.docs) {
      try {
        upsertCustomerFromRemote(d.data() as RemoteCustomerDoc, d.id)
      } catch (err) {
        log.error('[customerDebtSync] Error al upsertear customer en pull', { id: d.id, err })
      }
    }

    log.info('[customerDebtSync] Customers bajados', { count: snap.size })
  } catch (err) {
    log.error('[customerDebtSync] Error en pullCustomersFromFirestore', err)
  }
}

export async function pullCustomerDebtEventsFromFirestore(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return

  try {
    const app = getFirebaseApp()
    const firestore = getFirestore(app)
    const col = collection(firestore, 'licenses', tenantId, 'customerDebtEvents')
    const snap = await getDocs(col)

    for (const d of snap.docs) {
      try {
        upsertDebtEventFromRemote(d.data() as RemoteDebtEventDoc, d.id)
      } catch (err) {
        log.error('[customerDebtSync] Error al upsertear debt event en pull', { id: d.id, err })
      }
    }

    log.info('[customerDebtSync] Customer debt events bajados', { count: snap.size })
  } catch (err) {
    log.error('[customerDebtSync] Error en pullCustomerDebtEventsFromFirestore', err)
  }
}

export function startCustomerDebtSyncListener(tenantId: string): void {
  if (!isFirebaseAvailable()) return
  if (customerListeners.length > 0 || debtListeners.length > 0) {
    log.info('[customerDebtSync] Listeners ya activos — omitido')
    return
  }

  try {
    const app = getFirebaseApp()
    const firestore = getFirestore(app)

    const customersCol = collection(firestore, 'licenses', tenantId, 'customers')
    const unsubCustomers = onSnapshot(customersCol, snapshot => {
      for (const change of snapshot.docChanges()) {
        if (change.type === 'removed') continue
        try {
          upsertCustomerFromRemote(change.doc.data() as RemoteCustomerDoc, change.doc.id)
        } catch (err) {
          log.error('[customerDebtSync] Error snapshot customer', { id: change.doc.id, err })
        }
      }
    }, err => log.error('[customerDebtSync] Error listener customers', err))

    customerListeners.push(unsubCustomers)
    log.info('[customerDebtSync] Listener de customers iniciado')
  } catch (err) {
    log.error('[customerDebtSync] No se pudieron iniciar listeners', err)
  }
}

export function stopCustomerDebtSyncListener(): void {
  for (const unsub of [...customerListeners, ...debtListeners]) {
    try { unsub() } catch (err) {
      log.warn('[customerDebtSync] Error al detener listener', err)
    }
  }
  customerListeners.length = 0
  debtListeners.length = 0
  pendingDebtEvents.clear()
  log.info('[customerDebtSync] Listeners detenidos')
}

/** Push customers → push events → pull customers → pull events → listeners. */
export async function ensureCustomerDebtsSynced(tenantId: string): Promise<void> {
  backfillDebtEventShiftIdsFromSales()
  await pushUnsyncedCustomers(tenantId)
  await pushUnsyncedCustomerDebtEvents(tenantId)
  await pullCustomersFromFirestore(tenantId)
  retryPendingDebtEvents()
  startCustomerDebtSyncListener(tenantId)
  notifyDebtsUpdated()
}

export async function pushUnsyncedCustomerDebtOps(tenantId: string): Promise<void> {
  await pushUnsyncedCustomers(tenantId)
  await pushUnsyncedCustomerDebtEvents(tenantId)
}
