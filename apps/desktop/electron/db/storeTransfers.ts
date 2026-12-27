/**
 * Alta, confirmación y cancelación de una transferencia.
 * Una sola transacción por acto: un envío de varios productos entra entero o no entra. No toca gastos, deuda ni ingresos.
 */
import { and, eq, inArray } from 'drizzle-orm'
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import {
  STORE_TRANSFER_NAME_MAX,
  cancelStoreTransfer,
  confirmStoreTransfer,
  validateStoreTransferDraft,
  type StoreTransferActorRole,
  type StoreTransferDraftError,
} from '@carniceria/shared'
import * as schema from './schema'
import { products, storeTransfers, stores } from './schema'

export type StoreTransferDb = BetterSQLite3Database<typeof schema>

type StoreTransferTx = Parameters<Parameters<StoreTransferDb['transaction']>[0]>[0]

export type StoreTransferWriteError =
  | StoreTransferDraftError
  | 'ID'
  | 'STORES'
  | 'DUPLICATE'
  | 'NOT_FOUND'
  | 'NOT_PENDING'
  | 'QUANTITY'
  | 'FORBIDDEN'
  | 'NOT_IN_CATALOG'

type WriteResult<T> = { ok: true } & T | { ok: false; reason: StoreTransferWriteError }

function openStores(
  tx: StoreTransferTx,
  fromStoreId: string,
  toStoreId: string,
): boolean {
  const rows = tx.select({ id: stores.id, archivedAt: stores.archivedAt })
    .from(stores)
    .where(inArray(stores.id, [fromStoreId, toStoreId]))
    .all()
  const from = rows.find(row => row.id === fromStoreId)
  const to = rows.find(row => row.id === toStoreId)
  return Boolean(from && to && !from.archivedAt && !to.archivedAt)
}

class WriteRejected extends Error {
  constructor(readonly reason: StoreTransferWriteError) {
    super(reason)
  }
}

/** Corre `write` por cada producto del envío. Si uno no se puede, no queda ninguno. */
export function writeAllStoreTransfers<I, T extends object>(
  db: StoreTransferDb,
  inputs: I[],
  write: (tx: StoreTransferDb | StoreTransferTx, input: I) => WriteResult<T>,
): { ok: true; results: T[] } | { ok: false; reason: StoreTransferWriteError } {
  try {
    const results = db.transaction(tx => inputs.map(input => {
      const result = write(tx, input)
      if (!result.ok) throw new WriteRejected(result.reason)
      return result
    }))
    return { ok: true, results }
  } catch (err) {
    if (err instanceof WriteRejected) return { ok: false, reason: err.reason }
    throw err
  }
}

export function createStoreTransfer(
  db: StoreTransferDb | StoreTransferTx,
  input: {
    id: string
    productName: string
    productId?: string | null
    pluNumber?: number | null
    quantity: number
    unit: string
    fromStoreId: string
    toStoreId: string
    occurredAt: string
    notes: string | null
    estimatedValue: number | null
    createdBy: string
    createdAt: string
  },
): WriteResult<{ id: string }> {
  const id = input.id.trim()
  if (id.length < 1 || id.length > 128) return { ok: false, reason: 'ID' }
  const parsed = validateStoreTransferDraft(input)
  if (!parsed.ok) return parsed
  const draft = parsed.draft

  return db.transaction(tx => {
    const existing = tx.select({ id: storeTransfers.id }).from(storeTransfers).where(eq(storeTransfers.id, id)).get()
    if (existing) return { ok: false, reason: 'DUPLICATE' as const }
    if (!openStores(tx, draft.fromStoreId, draft.toStoreId)) return { ok: false, reason: 'STORES' as const }
    tx.insert(storeTransfers).values({
      id,
      productName: draft.productName,
      productId: draft.productId,
      pluNumber: draft.pluNumber,
      quantity: draft.quantity,
      unit: draft.unit,
      fromStoreId: draft.fromStoreId,
      toStoreId: draft.toStoreId,
      occurredAt: draft.occurredAt,
      notes: draft.notes,
      estimatedValue: draft.estimatedValue,
      status: 'pending',
      receivedQuantity: null,
      hasDifference: false,
      confirmedAt: null,
      confirmedBy: null,
      createdAt: input.createdAt,
      createdBy: input.createdBy,
      updatedAt: null,
      updatedBy: null,
      syncedAt: null,
    }).run()
    return { ok: true, id }
  })
}

/**
 * Alta desde la pantalla: el producto es uno del catálogo de esta PC, y el nombre y
 * el PLU salen de ahí (no de lo que mande la pantalla).
 */
export function createStoreTransferFromCatalog(
  db: StoreTransferDb | StoreTransferTx,
  input: Omit<Parameters<typeof createStoreTransfer>[1], 'productName' | 'productId' | 'pluNumber'> & { productId: string },
): WriteResult<{ id: string }> {
  const product = db.select({ name: products.name, pluNumber: products.pluNumber })
    .from(products)
    .where(and(eq(products.id, input.productId), eq(products.active, true)))
    .get()
  if (!product) return { ok: false, reason: 'NOT_IN_CATALOG' }
  return createStoreTransfer(db, {
    ...input,
    // En el catálogo un nombre puede ser más largo que en un envío.
    productName: product.name.trim().slice(0, STORE_TRANSFER_NAME_MAX),
    pluNumber: product.pluNumber,
  })
}

export function confirmStoreTransferRow(
  db: StoreTransferDb | StoreTransferTx,
  input: {
    id: string
    receivedQuantity: number
    actorId: string
    confirmedAt: string
  },
): WriteResult<{ hasDifference: boolean }> {
  return db.transaction(tx => {
    const row = tx.select().from(storeTransfers).where(eq(storeTransfers.id, input.id)).get()
    if (!row) return { ok: false, reason: 'NOT_FOUND' as const }
    const next = confirmStoreTransfer(row, input.receivedQuantity)
    if (!next.ok) return next
    tx.update(storeTransfers).set({
      status: next.status,
      receivedQuantity: next.receivedQuantity,
      hasDifference: next.hasDifference,
      confirmedAt: input.confirmedAt,
      confirmedBy: input.actorId,
      updatedAt: input.confirmedAt,
      updatedBy: input.actorId,
      syncedAt: null,
    }).where(and(
      eq(storeTransfers.id, input.id),
      eq(storeTransfers.status, 'pending'),
    )).run()
    const saved = tx.select().from(storeTransfers).where(eq(storeTransfers.id, input.id)).get()
    if (!saved || saved.status !== 'confirmed') return { ok: false, reason: 'NOT_PENDING' as const }
    return { ok: true, hasDifference: saved.hasDifference }
  })
}

export function cancelStoreTransferRow(
  db: StoreTransferDb | StoreTransferTx,
  input: {
    id: string
    actorId: string
    role: StoreTransferActorRole
    cancelledAt: string
  },
): { ok: true } | { ok: false; reason: StoreTransferWriteError } {
  return db.transaction((tx): { ok: true } | { ok: false; reason: StoreTransferWriteError } => {
    const row = tx.select().from(storeTransfers).where(eq(storeTransfers.id, input.id)).get()
    if (!row) return { ok: false, reason: 'NOT_FOUND' as const }
    const next = cancelStoreTransfer(row, { userId: input.actorId, role: input.role })
    if (!next.ok) return next
    tx.update(storeTransfers).set({
      status: next.status,
      receivedQuantity: null,
      hasDifference: false,
      updatedAt: input.cancelledAt,
      updatedBy: input.actorId,
      syncedAt: null,
    }).where(and(
      eq(storeTransfers.id, input.id),
      eq(storeTransfers.status, 'pending'),
    )).run()
    const saved = tx.select().from(storeTransfers).where(eq(storeTransfers.id, input.id)).get()
    if (!saved || saved.status !== 'cancelled') return { ok: false, reason: 'NOT_PENDING' as const }
    return { ok: true }
  })
}
