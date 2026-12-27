/**
 * Sync de conteos de stock.
 * Un documento por conteo finalizado; los borradores no salen de la PC.
 * Los renglones van como texto JSON: así Firestore no arma un índice por cada producto.
 *
 * El pull lee solo lo que llegó a la nube después de lo último que bajó esta PC
 * (`syncedAt`, hora del servidor). No hay listener.
 *
 * Path: licenses/{tenantId}/stockCounts/{id}
 */
import {
  Timestamp,
  collection,
  doc,
  getDocsFromServer,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore'
import log from 'electron-log'
import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { v4 as uuidv4 } from 'uuid'
import { getDb } from '../db/client'
import { stockCountItems, stockCounts } from '../db/schema'
import { knownUserNames } from '../lib/sessionAuthor'
import { ensureUserStub, existingStoreIdOrNull } from './syncUserStub'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'

const PULL_LIMIT = 200

const quantitySchema = z.number().int().min(0).max(999_999_999).nullable()

const remoteItemSchema = z.object({
  catalogProductId: z.string().min(1).max(128).nullable(),
  pluNumber: z.number().int().positive(),
  productName: z.string().min(1).max(200),
  quantityKg: quantitySchema,
  quantityUnits: quantitySchema,
  notes: z.string().max(500).nullable(),
  countedAt: z.string().max(40).nullable(),
})

const remoteCountSchema = z.object({
  storeId: z.string().min(1).max(128),
  countDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recordedBy: z.string().min(1).max(128),
  recordedByName: z.string().max(200).nullish(),
  createdAt: z.string().min(1).max(40),
  updatedAt: z.string().max(40).nullish(),
  lastEditedBy: z.string().max(128).nullish(),
  lastEditedByName: z.string().max(200).nullish(),
  lastEditedAt: z.string().max(40).nullish(),
  items: z.string().max(400_000),
  originalItems: z.string().max(400_000).nullish(),
})

/** Texto que se ordena igual que la hora del servidor, sin perder precisión. */
function stampText(ts: Timestamp): string {
  return `${String(ts.seconds).padStart(12, '0')}.${String(ts.nanoseconds).padStart(9, '0')}`
}

function stampFromText(text: string): Timestamp | null {
  const match = /^(\d{12})\.(\d{9})$/.exec(text)
  return match ? new Timestamp(Number(match[1]), Number(match[2])) : null
}

function parseItems(raw: string): z.infer<typeof remoteItemSchema>[] | null {
  try {
    const parsed = z.array(remoteItemSchema).max(500).safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export async function pushUnsyncedStockCounts(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return

  const db = getDb()
  const pending = db.select().from(stockCounts)
    .where(and(isNull(stockCounts.syncedAt), eq(stockCounts.status, 'final')))
    .all()
  if (pending.length === 0) return

  const firestore = getFirestore(getFirebaseApp())
  // El nombre viaja para que otra PC muestre quién contó, aunque no conozca a esa cajera.
  const names = knownUserNames(db, pending.flatMap(row => [row.recordedBy, row.lastEditedBy ?? '']))
  let pushed = 0

  for (const row of pending) {
    try {
      const items = db.select().from(stockCountItems).where(eq(stockCountItems.stockCountId, row.id)).all()
      await setDoc(doc(firestore, 'licenses', tenantId, 'stockCounts', row.id), {
        id: row.id,
        storeId: row.storeId,
        countDate: row.countDate,
        status: 'final',
        recordedBy: row.recordedBy,
        recordedByName: names.get(row.recordedBy) ?? null,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt ?? null,
        lastEditedBy: row.lastEditedBy ?? null,
        lastEditedByName: row.lastEditedBy ? (names.get(row.lastEditedBy) ?? null) : null,
        lastEditedAt: row.lastEditedAt ?? null,
        items: JSON.stringify(items.map(item => ({
          catalogProductId: item.catalogProductId ?? null,
          pluNumber: item.productId,
          productName: item.productName,
          quantityKg: item.quantityKg ?? null,
          quantityUnits: item.quantityUnits ?? null,
          notes: item.notes ?? null,
          countedAt: item.countedAt ?? null,
        }))),
        originalItems: row.originalItems ?? null,
        syncedAt: serverTimestamp(),
      })
      // Si se volvió a guardar mientras subía, sigue pendiente y sube en la próxima.
      db.update(stockCounts)
        .set({ syncedAt: new Date().toISOString() })
        .where(and(
          eq(stockCounts.id, row.id),
          row.updatedAt === null ? isNull(stockCounts.updatedAt) : eq(stockCounts.updatedAt, row.updatedAt),
        ))
        .run()
      pushed += 1
    } catch (err) {
      log.error('[stockCountSync] Error al subir conteo', { id: row.id, err })
    }
  }

  if (pushed > 0) log.info('[stockCountSync] Conteos subidos', { count: pushed })
}

/** Baja los conteos nuevos o corregidos en otra PC. Falla sin internet: no responde con datos viejos. */
export async function pullStockCounts(tenantId: string): Promise<number> {
  if (!isFirebaseAvailable()) return 0

  const db = getDb()
  const last = db.select({ stamp: stockCounts.cloudStamp }).from(stockCounts)
    .where(isNotNull(stockCounts.cloudStamp))
    .orderBy(desc(stockCounts.cloudStamp))
    .limit(1)
    .get()
  const since = last?.stamp ? stampFromText(last.stamp) : null

  const ref = collection(getFirestore(getFirebaseApp()), 'licenses', tenantId, 'stockCounts')
  const snap = await getDocsFromServer(since
    ? query(ref, where('syncedAt', '>', since), orderBy('syncedAt'), limit(PULL_LIMIT))
    : query(ref, orderBy('syncedAt'), limit(PULL_LIMIT)))

  let saved = 0
  for (const item of snap.docs) {
    const data = item.data() as Record<string, unknown>
    const syncedAt = data['syncedAt']
    if (!(syncedAt instanceof Timestamp)) continue
    const parsed = remoteCountSchema.safeParse(data)
    const items = parsed.success ? parseItems(parsed.data.items) : null
    if (!parsed.success || !items) {
      log.error('[stockCountSync] Conteo de la nube ilegible', { id: item.id })
      continue
    }
    const remote = parsed.data
    if (!existingStoreIdOrNull(remote.storeId)) {
      // El local todavía no bajó a esta PC: se corta acá para volver a leerlo la próxima vez.
      log.warn('[stockCountSync] Conteo de un local que esta PC no tiene', { id: item.id })
      break
    }

    const local = db.select({ syncedAt: stockCounts.syncedAt }).from(stockCounts)
      .where(eq(stockCounts.id, item.id)).get()
    if (local && local.syncedAt === null) continue

    ensureUserStub(remote.recordedBy, remote.storeId, remote.recordedByName)
    if (remote.lastEditedBy) ensureUserStub(remote.lastEditedBy, remote.storeId, remote.lastEditedByName)

    const values = {
      storeId: remote.storeId,
      countDate: remote.countDate,
      recordedBy: remote.recordedBy,
      createdAt: remote.createdAt,
      status: 'final' as const,
      updatedAt: remote.updatedAt ?? null,
      originalItems: remote.originalItems ?? null,
      lastEditedBy: remote.lastEditedBy ?? null,
      lastEditedAt: remote.lastEditedAt ?? null,
      syncedAt: new Date().toISOString(),
      cloudStamp: stampText(syncedAt),
    }
    db.transaction(tx => {
      tx.insert(stockCounts).values({ id: item.id, ...values })
        .onConflictDoUpdate({ target: stockCounts.id, set: values }).run()
      tx.delete(stockCountItems).where(eq(stockCountItems.stockCountId, item.id)).run()
      for (const line of items) {
        tx.insert(stockCountItems).values({
          id: uuidv4(),
          stockCountId: item.id,
          catalogProductId: line.catalogProductId,
          productId: line.pluNumber,
          productName: line.productName,
          quantityKg: line.quantityKg,
          quantityUnits: line.quantityUnits,
          notes: line.notes,
          countedAt: line.countedAt,
        }).run()
      }
    })
    saved += 1
  }

  if (saved > 0) log.info('[stockCountSync] Conteos bajados', { count: saved })
  return saved
}
