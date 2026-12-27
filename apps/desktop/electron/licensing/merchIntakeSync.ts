/**
 * Sync del libro de mercadería con Firestore (colección que crece:
 * solo outbox por doc, nunca getDocs de toda la colección).
 *
 * Path: licenses/{tenantId}/merchandiseIntakes/{id}
 * El array `lines` viaja embebido (hechos para stats semanales/mensuales).
 */
import { getFirestore, doc, setDoc, updateDoc, collection, query, where, getDocs } from 'firebase/firestore'
import log from 'electron-log'
import { and, eq, isNull } from 'drizzle-orm'
import { getDb } from '../db/client'
import { merchandiseIntakeLines, merchandiseIntakes } from '../db/schema'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import {
  merchDbLineToSnapshot,
  replaceIntakeLines,
} from './merchIntakeDb'
import {
  coerceMerchIntakePaymentKind,
  merchLineToFirestore,
  parseMerchLinesFromUnknown,
  type MerchIntakeLineSnapshot,
} from '@carniceria/shared'
import { loadActiveProductIndex, mergedTargetFor, type ActiveProductIndex } from '../db/activeProducts'

function linesForIntake(
  db: ReturnType<typeof getDb>,
  intakeId: string,
): ReturnType<typeof merchDbLineToSnapshot>[] {
  return db
    .select()
    .from(merchandiseIntakeLines)
    .where(eq(merchandiseIntakeLines.intakeId, intakeId))
    .all()
    .map(merchDbLineToSnapshot)
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

/**
 * La nube guarda el id con el que se cargó cada renglón. Si en esta PC ese producto
 * se unió en otro (copia repetida sin PLU), el renglón queda en el que quedó.
 * La visita no se vuelve a subir por esto (ver `db/productMerge.ts`).
 */
function linesOnMergedProducts(
  db: ReturnType<typeof getDb>,
  index: ActiveProductIndex,
  lines: MerchIntakeLineSnapshot[],
): MerchIntakeLineSnapshot[] {
  return lines.map(line => {
    if (!line.productId) return line
    const target = mergedTargetFor(db, index, line.productId)
    if (!target) return line
    return {
      ...line,
      productId: target,
      rubroId: line.rubroId === line.productId ? target : line.rubroId,
    }
  })
}

/**
 * Una versión anterior de la app sube los renglones sin los kilos por envase. Si el
 * renglón es el mismo que ya estaba en esta PC, se conservan los de acá.
 */
function keepLocalPackKg(
  db: ReturnType<typeof getDb>,
  intakeId: string,
  rawLines: unknown,
  lines: MerchIntakeLineSnapshot[],
): MerchIntakeLineSnapshot[] {
  if (!Array.isArray(rawLines)) return lines
  const withField = new Set(rawLines.flatMap((raw: unknown) => {
    const row = raw as { id?: unknown; packKg?: unknown } | null
    return row && typeof row === 'object' && row.packKg !== undefined ? [row.id] : []
  }))
  if (lines.every(line => line.costUnit !== 'pack' || withField.has(line.id))) return lines
  const local = new Map(linesForIntake(db, intakeId).map(line => [line.id, line]))
  return lines.map(line => {
    if (withField.has(line.id)) return line
    const own = local.get(line.id)
    const same = own?.packKg != null && line.costUnit === 'pack'
      && own.packCount === line.packCount && own.netKg === line.netKg
    return same ? { ...line, packKg: own.packKg } : line
  })
}

export async function pushUnsyncedMerchandiseIntakes(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return

  const db = getDb()
  const pending = db.select().from(merchandiseIntakes).where(and(
    isNull(merchandiseIntakes.syncedAt),
    eq(merchandiseIntakes.status, 'confirmed'),
  )).all()
  if (pending.length === 0) return

  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const now = new Date().toISOString()

  for (const row of pending) {
    try {
      const lines = linesForIntake(db, row.id)
      const ref = doc(firestore, 'licenses', tenantId, 'merchandiseIntakes', row.id)
      await setDoc(ref, {
        id: row.id,
        storeId: row.storeId,
        shiftId: row.shiftId,
        notes: row.notes ?? null,
        paymentKind: row.paymentKind,
        paidAmount: row.paidAmount,
        debtAmount: row.debtAmount,
        overpaidAmount: row.overpaidAmount,
        providerId: row.providerId ?? null,
        providerName: row.providerName ?? null,
        expenseId: row.expenseId ?? null,
        status: row.status ?? 'confirmed',
        createdBy: row.createdBy,
        createdAt: row.createdAt,
        updatedBy: row.updatedBy ?? null,
        updatedAt: row.updatedAt ?? null,
        originalJson: row.originalJson ?? null,
        revisedAt: row.revisedAt ?? null,
        revisedBy: row.revisedBy ?? null,
        revisedByName: row.revisedByName ?? null,
        revisionReason: row.revisionReason ?? null,
        voided: row.voided,
        debtBefore: row.debtBefore ?? null,
        debtAfter: row.debtAfter ?? null,
        debtConfirmed: row.debtConfirmed ?? null,
        lines: lines.map(merchLineToFirestore),
        deleted: false,
      }, { merge: true })

      db.update(merchandiseIntakes)
        .set({ syncedAt: now })
        .where(eq(merchandiseIntakes.id, row.id))
        .run()
    } catch (err) {
      log.error('[merchIntakeSync] Error al pushear ingreso', { id: row.id, err })
    }
  }

  log.info('[merchIntakeSync] Ingresos pusheados', { count: pending.length })
}

/**
 * Baja ingresos de un local en un rango ISO (semana o mes). Nunca la colección entera.
 * No pisa filas locales pendientes de push.
 */
export async function pullMerchandiseIntakesForStoreWeek(
  tenantId: string,
  storeId: string,
  startIso: string,
  endIso: string,
): Promise<number> {
  if (!isFirebaseAvailable()) return 0

  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const q = query(
    collection(firestore, 'licenses', tenantId, 'merchandiseIntakes'),
    where('storeId', '==', storeId),
    where('createdAt', '>=', startIso),
    where('createdAt', '<', endIso),
  )
  const snap = await getDocs(q)
  const db = getDb()
  const productIndex = loadActiveProductIndex(db)
  let upserted = 0

  for (const d of snap.docs) {
    const data = d.data() as Record<string, unknown>
    if (data['deleted'] === true) continue
    if (data['status'] === 'draft') continue
    const paymentKind = coerceMerchIntakePaymentKind(data['paymentKind']) ?? 'none'
    const shiftId = typeof data['shiftId'] === 'string' ? data['shiftId'] : ''
    if (!shiftId) continue
    const id = typeof data['id'] === 'string' ? data['id'] : d.id
    const createdAt = typeof data['createdAt'] === 'string' ? data['createdAt'] : startIso
    const createdBy = typeof data['createdBy'] === 'string' ? data['createdBy'] : ''
    if (!createdBy) continue
    const lines = parseMerchLinesFromUnknown(data['lines'], {
      intakeId: id,
      category: data['category'],
      unit: data['unit'],
      quantity: data['quantity'],
    })
    // Una visita anulada queda sin renglones. Cualquier otra sin renglones está rota.
    const voided = data['voided'] === true
    if (lines.length === 0 && !voided) continue

    const existing = db.select({
      id: merchandiseIntakes.id,
      syncedAt: merchandiseIntakes.syncedAt,
    }).from(merchandiseIntakes).where(eq(merchandiseIntakes.id, id)).get()
    if (existing && existing.syncedAt === null) continue

    const paidAmount = Number(data['paidAmount'])
    const debtAmount = Number(data['debtAmount'])
    const overpaidAmount = Number(data['overpaidAmount'])
    const now = new Date().toISOString()
    const notes = typeof data['notes'] === 'string' ? data['notes'] : null
    const providerId = typeof data['providerId'] === 'string' ? data['providerId'] : null
    const providerName = typeof data['providerName'] === 'string' ? data['providerName'] : null
    const expenseId = typeof data['expenseId'] === 'string' ? data['expenseId'] : null
    const updatedBy = typeof data['updatedBy'] === 'string' ? data['updatedBy'] : null
    const updatedAt = typeof data['updatedAt'] === 'string' ? data['updatedAt'] : null
    const text = (key: string): string | null => (typeof data[key] === 'string' ? data[key] as string : null)
    const wholePesos = (key: string): number | null => {
      const value = data[key]
      return typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : null
    }
    const header = {
      storeId,
      shiftId,
      notes,
      paymentKind,
      paidAmount: Number.isFinite(paidAmount) ? Math.max(0, Math.round(paidAmount)) : 0,
      debtAmount: Number.isFinite(debtAmount) ? Math.max(0, Math.round(debtAmount)) : 0,
      overpaidAmount: Number.isFinite(overpaidAmount) ? Math.max(0, Math.round(overpaidAmount)) : 0,
      providerId,
      providerName,
      expenseId,
      status: 'confirmed' as const,
      createdBy,
      createdAt,
      updatedBy,
      updatedAt,
      originalJson: text('originalJson'),
      revisedAt: text('revisedAt'),
      revisedBy: text('revisedBy'),
      revisedByName: text('revisedByName'),
      revisionReason: text('revisionReason'),
      voided,
      debtBefore: wholePesos('debtBefore'),
      debtAfter: wholePesos('debtAfter'),
      debtConfirmed: typeof data['debtConfirmed'] === 'boolean' ? data['debtConfirmed'] : null,
      syncedAt: now,
    }

    const keptLines = keepLocalPackKg(db, id, data['lines'], lines)
    db.transaction(tx => {
      tx.insert(merchandiseIntakes).values({
        id,
        ...header,
      }).onConflictDoUpdate({
        target: merchandiseIntakes.id,
        set: {
          notes: header.notes,
          paymentKind: header.paymentKind,
          paidAmount: header.paidAmount,
          debtAmount: header.debtAmount,
          overpaidAmount: header.overpaidAmount,
          providerId: header.providerId,
          providerName: header.providerName,
          expenseId: header.expenseId,
          status: header.status,
          updatedBy: header.updatedBy,
          updatedAt: header.updatedAt,
          originalJson: header.originalJson,
          revisedAt: header.revisedAt,
          revisedBy: header.revisedBy,
          revisedByName: header.revisedByName,
          revisionReason: header.revisionReason,
          voided: header.voided,
          debtBefore: header.debtBefore,
          debtAfter: header.debtAfter,
          debtConfirmed: header.debtConfirmed,
          syncedAt: header.syncedAt,
        },
      }).run()
      replaceIntakeLines(tx, id, linesOnMergedProducts(db, productIndex, keptLines))
    })
    upserted += 1
  }

  if (upserted > 0) {
    log.info('[merchIntakeSync] Ingresos bajados del rango', { storeId, count: upserted })
  }
  return upserted
}

export async function markMerchandiseIntakesDeletedInFirestore(
  tenantId: string,
  ids: string[],
): Promise<void> {
  if (!isFirebaseAvailable() || ids.length === 0) return

  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const now = new Date().toISOString()

  for (const id of ids) {
    try {
      const ref = doc(firestore, 'licenses', tenantId, 'merchandiseIntakes', id)
      await updateDoc(ref, { deleted: true, deletedAt: now })
    } catch (err) {
      log.error('[merchIntakeSync] No se pudo marcar ingreso como eliminado', { id, err })
    }
  }
}
