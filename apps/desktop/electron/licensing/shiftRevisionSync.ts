/**
 * Correcciones de turnos cerrados en Firestore.
 * Outbox por documento: se suben las filas sin `syncedAt`.
 * Se bajan solo las de un turno, al abrir su detalle: nunca la colección entera.
 *
 * Path: licenses/{tenantId}/shiftRevisions/{id}
 */
import { collection, doc, getDocs, getFirestore, limit, query, setDoc, where } from 'firebase/firestore'
import log from 'electron-log'
import { eq, isNull } from 'drizzle-orm'
import { SHIFT_REVISION_REASON_MAX, isShiftRevisionKind } from '@carniceria/shared'
import { getDb } from '../db/client'
import { shiftRevisions } from '../db/schema'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'

/** Tope de correcciones que se bajan por turno. Un turno con más es un caso raro. */
export const SHIFT_REVISIONS_PER_SHIFT_LIMIT = 50

function text(value: unknown, max = 500): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed.slice(0, max) : null
}

export async function pushUnsyncedShiftRevisions(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return
  const db = getDb()
  const pending = db.select().from(shiftRevisions).where(isNull(shiftRevisions.syncedAt)).all()
  if (pending.length === 0) return
  const firestore = getFirestore(getFirebaseApp())
  const now = new Date().toISOString()
  for (const row of pending) {
    try {
      await setDoc(doc(firestore, 'licenses', tenantId, 'shiftRevisions', row.id), {
        id: row.id,
        shiftId: row.shiftId,
        storeId: row.storeId,
        kind: row.kind,
        reason: row.reason,
        beforeText: row.beforeText ?? null,
        afterText: row.afterText ?? null,
        refId: row.refId ?? null,
        createdBy: row.createdBy,
        createdByName: row.createdByName ?? null,
        createdAt: row.createdAt,
      })
      db.update(shiftRevisions).set({ syncedAt: now }).where(eq(shiftRevisions.id, row.id)).run()
    } catch (err) {
      log.error('[shiftRevisionSync] Error al subir una corrección', { id: row.id, err })
    }
  }
}

/**
 * Baja las correcciones de un turno y las guarda en esta PC.
 * No pisa una fila que todavía no subió.
 */
export async function pullShiftRevisions(tenantId: string, shiftId: string): Promise<number> {
  if (!isFirebaseAvailable()) return 0
  const firestore = getFirestore(getFirebaseApp())
  const snap = await getDocs(query(
    collection(firestore, 'licenses', tenantId, 'shiftRevisions'),
    where('shiftId', '==', shiftId),
    limit(SHIFT_REVISIONS_PER_SHIFT_LIMIT),
  ))
  const db = getDb()
  const now = new Date().toISOString()
  let saved = 0
  for (const docSnap of snap.docs) {
    const data = docSnap.data() as Record<string, unknown>
    const kind = data['kind']
    const reason = text(data['reason'], SHIFT_REVISION_REASON_MAX)
    const storeId = text(data['storeId'], 128)
    const createdBy = text(data['createdBy'], 128)
    const createdAt = text(data['createdAt'], 64)
    if (!isShiftRevisionKind(kind) || !reason || !storeId || !createdBy || !createdAt) continue
    const existing = db.select({ syncedAt: shiftRevisions.syncedAt }).from(shiftRevisions)
      .where(eq(shiftRevisions.id, docSnap.id)).get()
    if (existing && existing.syncedAt == null) continue
    const values = {
      shiftId,
      storeId,
      kind,
      reason,
      beforeText: text(data['beforeText']),
      afterText: text(data['afterText']),
      refId: text(data['refId'], 128),
      createdBy,
      createdByName: text(data['createdByName'], 100),
      createdAt,
      syncedAt: now,
    }
    db.insert(shiftRevisions).values({ id: docSnap.id, ...values })
      .onConflictDoUpdate({ target: shiftRevisions.id, set: values })
      .run()
    saved += 1
  }
  return saved
}
