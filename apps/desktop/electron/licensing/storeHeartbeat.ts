/**
 * Última conexión de cada local, para avisarles a los jefes antes de
 * «Ajustar deuda» que un local puede tener pagos sin subir.
 *
 * La PC de la caja escribe un documento chico cada 15 minutos mientras
 * tiene internet (unas 60 escrituras por PC por día, menos del 1 % de lo
 * gratis). Nadie lo escucha en vivo: solo se lee al abrir el ajuste.
 * Va en `ops`, que las reglas ya dejan escribir a los usuarios activos.
 */
import {
  doc,
  getDoc,
  getFirestore,
  serverTimestamp,
  setDoc,
  type Firestore,
} from 'firebase/firestore'
import log from 'electron-log'
import { DEBT_CHECKPOINT_JOB_COL } from '@carniceria/shared'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import { withDebtReadTimeout } from './providerStoreBalance'

export const STORE_HEARTBEAT_INTERVAL_MS = 15 * 60_000

export function storeHeartbeatDocId(storeId: string): string {
  return `connection-${storeId}`
}

let timer: ReturnType<typeof setInterval> | null = null
let current: { tenantId: string; storeId: string } | null = null
/** Sin internet, Firestore guarda la escritura hasta que vuelve: no se apilan más. */
let inFlight = false
let firestoreOverride: Firestore | null = null

function firestoreFor(): Firestore {
  return firestoreOverride ?? getFirestore(getFirebaseApp())
}

function beat(): void {
  if (!current || inFlight || !isFirebaseAvailable()) return
  const { tenantId, storeId } = current
  inFlight = true
  const ref = doc(firestoreFor(), 'licenses', tenantId, DEBT_CHECKPOINT_JOB_COL, storeHeartbeatDocId(storeId))
  setDoc(ref, {
    kind: 'store-connection',
    storeId,
    lastSeenAt: serverTimestamp(),
    lastSeenLocal: new Date().toISOString(),
  }, { merge: true })
    .catch(err => log.warn('[storeHeartbeat] No se pudo avisar la conexión del local', { storeId, err }))
    .finally(() => { inFlight = false })
}

export function startStoreHeartbeat(
  tenantId: string,
  storeId: string,
  options: { firestore?: Firestore } = {},
): void {
  stopStoreHeartbeat()
  firestoreOverride = options.firestore ?? null
  current = { tenantId, storeId }
  beat()
  timer = setInterval(beat, STORE_HEARTBEAT_INTERVAL_MS)
}

export function stopStoreHeartbeat(): void {
  if (timer) clearInterval(timer)
  timer = null
  current = null
  inFlight = false
  firestoreOverride = null
}

function isoFrom(value: unknown): string | null {
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: unknown }).toDate === 'function') {
    const date = (value as { toDate: () => Date }).toDate()
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }
  return typeof value === 'string' && value ? value : null
}

/** Una lectura. Null si el local nunca avisó (versión vieja) o la nube no contesta. */
export async function readStoreLastSeen(
  tenantId: string,
  storeId: string,
  options: { firestore?: Firestore } = {},
): Promise<string | null> {
  const firestore = options.firestore ?? getFirestore(getFirebaseApp())
  const snap = await withDebtReadTimeout(getDoc(
    doc(firestore, 'licenses', tenantId, DEBT_CHECKPOINT_JOB_COL, storeHeartbeatDocId(storeId)),
  ))
  if (!snap.exists()) return null
  const data = snap.data() as Record<string, unknown>
  return isoFrom(data['lastSeenAt']) ?? isoFrom(data['lastSeenLocal'])
}
