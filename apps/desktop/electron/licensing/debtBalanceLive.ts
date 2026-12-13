/**
 * Listener padre/hijo de saldo (DT-07).
 *
 * Padre: documentos de checkpoint.
 * Hijo: eventos con createdAtServer > checkpointAt. Si la frontera cambia,
 * se desuscribe el hijo, se vacía la cola y se vuelve a suscribir — nunca
 * se combina un checkpoint nuevo con eventos de la query anterior.
 *
 * Cada par sabe si su saldo está confirmado: vino del servidor y la PC sigue
 * conectada. Los listeners piden los cambios de metadatos (no cuestan
 * lecturas): al cortarse internet, Firestore manda el mismo resultado con
 * `fromCache`, y el par pasa a «sin confirmar». El saldo confirmado de un
 * proveedor queda guardado en la PC para cuando abra sin internet.
 */
import {
  getFirestore,
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  Timestamp,
  type Firestore,
  type Query,
  type QuerySnapshot,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore'
import log from 'electron-log'
import {
  CUSTOMER_DEBT_CHECKPOINTS_COL,
  CUSTOMER_DEBT_EVENTS_COL,
  DEBT_CHECKPOINT_TAILS_COL,
  DEBT_EVENT_SERVER_TS_FIELD,
  PROVIDER_DEBT_CHECKPOINTS_COL,
  PROVIDER_DEBT_EVENTS_COL,
  debtCheckpointDocId,
  emptyCheckpoint,
  entityIdField,
  liveSaldoFromCheckpoint,
  parseCheckpointData,
  parseCompactableEvent,
  shouldRebindDebtEventsListener,
  type CompactableDebtEvent,
  type CustomerLivePair,
  type DebtCheckpointFields,
  type DebtCheckpointKind,
  type TsRank,
} from '@carniceria/shared'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import { applyRemoteProviderDebtEvent } from './providerSync'
import { applyRemoteCustomerDebtEvent } from './customerDebtSync'
import { notifyRenderer } from './notifyRenderer'
import { saveDebtBalanceSnapshot } from './debtBalanceSnapshots'
import { reconnectedRecently } from './connectionWatch'
import { IPC } from '../ipc/channels'

interface PairChild {
  generation: number
  bound: TsRank | null
  checkpoint: DebtCheckpointFields
  events: Map<string, CompactableDebtEvent>
  unsub: Unsubscribe | null
  /** Todavía no llegó un resultado del servidor, o se cortó internet. */
  fromCache: boolean
}

export interface LiveDebtState {
  /** Saldo de la nube (corte + cola). No incluye lo que esta PC no subió. */
  balance: number
  /** Vino del servidor y la PC sigue conectada. */
  confirmed: boolean
}

export interface StartDebtBalanceLiveOptions {
  firestore?: Firestore
  /**
   * Cajera: de fiados escucha solo los de su local (menos lecturas).
   * Null o ausente: todos los locales (jefes).
   */
  customerStoreId?: string | null
}

const children = new Map<string, PairChild>()
const unsubs: Unsubscribe[] = []
const saldoCache = new Map<string, number>()
const parentFromCache: Record<DebtCheckpointKind, boolean> = { provider: true, customer: true }
let running = false
let customerScope: string | null = null

const LISTEN_OPTIONS = { includeMetadataChanges: true } as const
/** Después de volver internet, cuánto se le pregunta a la nube aunque el listener no haya contestado. */
const RECONNECT_GRACE_MS = 30_000

function snapshotFromCache(snap: QuerySnapshot<DocumentData>): boolean {
  // Un resultado sin metadatos (pruebas) se toma como del servidor.
  return snap.metadata?.fromCache === true
}

/** Solo los documentos que cambiaron. Un cambio de metadatos no trae ninguno. */
function changedDocs(snap: QuerySnapshot<DocumentData>) {
  if (typeof snap.docChanges !== 'function') return snap.docs
  return snap.docChanges().filter(change => change.type !== 'removed').map(change => change.doc)
}

function customerInScope(storeId: string): boolean {
  return customerScope == null || customerScope === storeId
}

function pairConfirmed(child: PairChild): boolean {
  return !child.fromCache && !parentFromCache[child.checkpoint.kind]
}

function pairKey(kind: DebtCheckpointKind, entityId: string, storeId: string): string {
  return `${kind}:${debtCheckpointDocId(entityId, storeId)}`
}

function rankToTimestamp(rank: TsRank): Timestamp {
  return new Timestamp(rank.seconds, rank.nanos)
}

/** Recalcula el saldo del par. No avisa a la pantalla: lo hace quien llama, una vez. */
function updatePair(key: string, child: PairChild): void {
  const saldo = liveSaldoFromCheckpoint(
    child.checkpoint.kind,
    child.checkpoint,
    [...child.events.values()],
  )
  saldoCache.set(key, saldo)
  // Fiados guarda su saldo al armar la cuenta: ahí se completa la fecha de cada movimiento.
  if (child.checkpoint.kind === 'provider' && pairConfirmed(child)) {
    saveDebtBalanceSnapshot('provider', child.checkpoint.entityId, child.checkpoint.storeId, saldo)
  }
}

function notifyDebtsChanged(): void {
  notifyRenderer(IPC.DEBT_SYNC_UPDATED)
}

function unbind(key: string): void {
  const child = children.get(key)
  if (!child) return
  child.generation += 1
  try { child.unsub?.() } catch { /* already gone */ }
  children.delete(key)
  saldoCache.delete(key)
}

function bindPair(
  firestore: Firestore,
  tenantId: string,
  checkpoint: DebtCheckpointFields,
): void {
  const key = pairKey(checkpoint.kind, checkpoint.entityId, checkpoint.storeId)
  const bound = checkpoint.checkpointAt
  const existing = children.get(key)
  if (existing && !shouldRebindDebtEventsListener(existing.bound, bound)) {
    existing.checkpoint = checkpoint
    updatePair(key, existing)
    return
  }

  const generation = (existing?.generation ?? 0) + 1
  existing?.unsub?.()

  const child: PairChild = {
    generation,
    bound,
    checkpoint,
    events: new Map(),
    unsub: null,
    fromCache: true,
  }
  children.set(key, child)

  const idField = entityIdField(checkpoint.kind)
  const colName = checkpoint.kind === 'provider' ? PROVIDER_DEBT_EVENTS_COL : CUSTOMER_DEBT_EVENTS_COL
  const constraints = [
    where(idField, '==', checkpoint.entityId),
    where('storeId', '==', checkpoint.storeId),
    orderBy(DEBT_EVENT_SERVER_TS_FIELD, 'asc'),
  ]
  if (bound) {
    constraints.splice(2, 0, where(DEBT_EVENT_SERVER_TS_FIELD, '>', rankToTimestamp(bound)))
  }
  const q: Query<DocumentData> = query(collection(firestore, 'licenses', tenantId, colName), ...constraints)

  child.unsub = onSnapshot(q, LISTEN_OPTIONS, snap => {
    const live = children.get(key)
    if (!live || live.generation !== generation) return
    live.fromCache = snapshotFromCache(snap)
    live.events.clear()
    for (const d of snap.docs) {
      const parsed = parseCompactableEvent(checkpoint.kind, d.id, d.data() as Record<string, unknown>)
      if (parsed) live.events.set(d.id, parsed)
    }
    // A SQLite solo van los que cambiaron: un corte de internet no reescribe nada.
    for (const d of changedDocs(snap)) {
      const data = d.data() as Record<string, unknown>
      if (checkpoint.kind === 'provider') {
        applyRemoteProviderDebtEvent({
          id: (data['id'] as string | undefined) ?? d.id,
          storeId: data['storeId'] as string | undefined,
          providerId: data['providerId'] as string | null | undefined,
          provider: data['provider'] as string | undefined,
          type: data['type'] as 'debt' | 'payment' | undefined,
          amount: data['amount'] as number | undefined,
          expenseId: data['expenseId'] as string | null | undefined,
          shiftId: data['shiftId'] as string | null | undefined,
          createdAt: data['createdAt'] as string | undefined,
          date: data['date'] as string | undefined,
          createdBy: data['createdBy'] as string | undefined,
          deleted: data['deleted'] as boolean | undefined,
          description: data['description'] as string | null | undefined,
          notes: data['notes'] as string | null | undefined,
          correctsIntakeId: data['correctsIntakeId'] as string | null | undefined,
          correctsOldDebt: data['correctsOldDebt'] === true,
          saleId: (data['saleId'] as string | null | undefined) ?? null,
        }, d.id)
      } else {
        applyRemoteCustomerDebtEvent({
          id: (data['id'] as string | undefined) ?? d.id,
          customerId: data['customerId'] as string,
          saleId: (data['saleId'] as string | null | undefined) ?? null,
          storeId: data['storeId'] as string,
          eventType: data['eventType'] as 'created' | 'debt' | 'partial_payment' | 'paid' | 'cancelled' | 'reopened',
          amount: data['amount'] as number,
          dueDate: (data['dueDate'] as string | null | undefined) ?? null,
          notes: (data['notes'] as string | null | undefined) ?? null,
          paymentMethod: (data['paymentMethod'] as 'cash' | 'debit' | 'wallet' | 'credit' | null | undefined) ?? null,
          shiftId: (data['shiftId'] as string | null | undefined) ?? null,
          createdAt: data['createdAt'] as string | undefined,
          createdBy: data['createdBy'] as string | undefined,
          deviceHint: (data['deviceHint'] as string | null | undefined) ?? null,
          createdByName: (data['createdByName'] as string | null | undefined) ?? null,
          voidsEventId: (data['voidsEventId'] as string | null | undefined) ?? null,
          deleted: data['deleted'] as boolean | undefined,
        }, d.id)
      }
    }
    updatePair(key, live)
    notifyDebtsChanged()
  }, err => {
    log.error('[debtBalanceLive] Error en listener de eventos', { key, err })
    const live = children.get(key)
    if (live && live.generation === generation) {
      live.fromCache = true
      notifyDebtsChanged()
    }
  })
}

function listenCheckpoints(
  firestore: Firestore,
  tenantId: string,
  kind: DebtCheckpointKind,
): Unsubscribe {
  const colName = kind === 'provider' ? PROVIDER_DEBT_CHECKPOINTS_COL : CUSTOMER_DEBT_CHECKPOINTS_COL
  const col = collection(firestore, 'licenses', tenantId, colName)
  const target: Query<DocumentData> = kind === 'customer' && customerScope != null
    ? query(col, where('storeId', '==', customerScope))
    : col
  return onSnapshot(target, LISTEN_OPTIONS, snap => {
    const fromCache = snapshotFromCache(snap)
    if (fromCache !== parentFromCache[kind]) {
      log.info(fromCache ? '[debtBalanceLive] Saldos sin confirmar' : '[debtBalanceLive] Saldos confirmados por la nube', { kind })
    }
    parentFromCache[kind] = fromCache
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>
      const entityId = typeof data['entityId'] === 'string' ? data['entityId'] : ''
      const storeId = typeof data['storeId'] === 'string' ? data['storeId'] : ''
      if (!entityId || !storeId) continue
      if (kind === 'customer' && !customerInScope(storeId)) continue
      bindPair(firestore, tenantId, parseCheckpointData(kind, entityId, storeId, data))
    }
    // Un cambio de conexión cambia si cada par está confirmado.
    for (const [key, child] of children) {
      if (child.checkpoint.kind === kind) updatePair(key, child)
    }
    notifyDebtsChanged()
  }, err => {
    log.error('[debtBalanceLive] Error en listener de checkpoints', { kind, err })
    parentFromCache[kind] = true
    notifyDebtsChanged()
  })
}

function listenTails(firestore: Firestore, tenantId: string): Unsubscribe {
  return onSnapshot(collection(firestore, 'licenses', tenantId, DEBT_CHECKPOINT_TAILS_COL), LISTEN_OPTIONS, snap => {
    for (const d of changedDocs(snap)) {
      const data = d.data() as Record<string, unknown>
      const kind = data['kind'] === 'customer' ? 'customer' : data['kind'] === 'provider' ? 'provider' : null
      const entityId = typeof data['entityId'] === 'string' ? data['entityId'] : ''
      const storeId = typeof data['storeId'] === 'string' ? data['storeId'] : ''
      if (!kind || !entityId || !storeId) continue
      if (kind === 'customer' && !customerInScope(storeId)) continue
      const key = pairKey(kind, entityId, storeId)
      if (children.has(key)) continue
      bindPair(firestore, tenantId, emptyCheckpoint(kind, entityId, storeId))
    }
  }, err => {
    log.error('[debtBalanceLive] Error en listener de tails', err)
  })
}

export function startDebtBalanceLiveSync(tenantId: string, options: StartDebtBalanceLiveOptions = {}): void {
  const { firestore } = options
  if (!isFirebaseAvailable() && !firestore) return
  const scope = options.customerStoreId ?? null
  if (running) {
    if (scope === customerScope) return
    // Otra cajera u otro local: se vuelve a escuchar con el alcance nuevo.
    stopDebtBalanceLiveSync()
  }
  try {
    const db = firestore ?? getFirestore(getFirebaseApp())
    customerScope = scope
    running = true
    unsubs.push(listenCheckpoints(db, tenantId, 'provider'))
    unsubs.push(listenCheckpoints(db, tenantId, 'customer'))
    unsubs.push(listenTails(db, tenantId))
    log.info('[debtBalanceLive] Listeners de checkpoint iniciados', { customerStoreId: scope })
  } catch (err) {
    log.error('[debtBalanceLive] No se pudieron iniciar listeners', err)
  }
}

export function stopDebtBalanceLiveSync(): void {
  for (const key of [...children.keys()]) unbind(key)
  for (const u of unsubs) {
    try { u() } catch (err) {
      log.warn('[debtBalanceLive] Error al detener listener', err)
    }
  }
  unsubs.length = 0
  saldoCache.clear()
  parentFromCache.provider = true
  parentFromCache.customer = true
  running = false
  customerScope = null
}

export function isDebtBalanceLiveRunning(): boolean {
  return running
}

/**
 * Windows avisó que la PC se quedó sin internet. La conexión con la nube
 * puede tardar minutos en notarlo y, mientras tanto, daría por confirmado un
 * saldo viejo. Pasa todo a «sin confirmar» ya. Vuelve a confirmarse solo
 * cuando la nube contesta de nuevo (el listener manda `fromCache: false`).
 */
export function markDebtBalanceLiveOffline(): void {
  if (!running) return
  parentFromCache.provider = true
  parentFromCache.customer = true
  notifyDebtsChanged()
}

/**
 * El saldo en vivo está prendido pero sin conexión con la nube: preguntar
 * ahora solo haría esperar hasta el tiempo límite.
 */
export function isDebtBalanceLiveOffline(kind: DebtCheckpointKind): boolean {
  return running && parentFromCache[kind] && !reconnectedRecently(RECONNECT_GRACE_MS)
}

/** Saldo de la nube de un par y si está confirmado. Null si el listener no lo tiene. */
export function getLiveDebtState(
  kind: DebtCheckpointKind,
  entityId: string,
  storeId: string,
): LiveDebtState | null {
  const key = pairKey(kind, entityId, storeId)
  const child = children.get(key)
  const balance = saldoCache.get(key)
  if (!child || balance == null) return null
  return { balance, confirmed: pairConfirmed(child) }
}

export function getLiveProviderStoreBalances(): Array<{ providerId: string; storeId: string; balance: number; confirmed: boolean }> {
  const out: Array<{ providerId: string; storeId: string; balance: number; confirmed: boolean }> = []
  for (const [key, child] of children) {
    if (child.checkpoint.kind !== 'provider') continue
    const balance = saldoCache.get(key)
    if (balance == null) continue
    out.push({
      providerId: child.checkpoint.entityId,
      storeId: child.checkpoint.storeId,
      balance,
      confirmed: pairConfirmed(child),
    })
  }
  return out
}

/**
 * Pares de fiado que el listener del login ya tiene en memoria.
 * No abre otra consulta: si la caché está vacía, la lista queda vacía.
 */
export interface LiveCustomerPair extends CustomerLivePair {
  /** Vino del servidor y la PC sigue conectada. */
  confirmed: boolean
}

export function getLiveCustomerPairs(): LiveCustomerPair[] {
  const out: LiveCustomerPair[] = []
  for (const child of children.values()) {
    if (child.checkpoint.kind !== 'customer') continue
    out.push({
      customerId: child.checkpoint.entityId,
      storeId: child.checkpoint.storeId,
      checkpoint: child.checkpoint,
      events: [...child.events.values()],
      confirmed: pairConfirmed(child),
    })
  }
  return out
}
