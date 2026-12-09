/**
 * Historial de precios que viaja en `licenses/{tenant}/catalog/{storeId}.priceHistory`.
 *
 * Lo usan el sync (al recibir el catálogo) y la publicación (antes de subirlo):
 * una PC con una copia vieja de un local primero suma los precios más nuevos
 * de la nube y recién después publica, así nunca sube precios atrasados.
 */
import log from 'electron-log'
import { and, eq, isNull } from 'drizzle-orm'
import type { getDb } from '../db/client'
import { products, productPrices, stores, users } from '../db/schema'
import { ensureUserStubWith } from './syncUserStub'

export interface RemotePriceHistoryRow {
  id: string
  productId: string
  price: number
  validFrom: string
  validTo: string | null
  createdBy: string
  createdByName: string
}

type DbTx = ReturnType<typeof getDb>

export function parseRemotePriceHistory(raw: unknown): RemotePriceHistoryRow[] | null {
  if (!Array.isArray(raw)) return null
  const rows: RemotePriceHistoryRow[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const id = typeof r.id === 'string' ? r.id : ''
    const productId = typeof r.productId === 'string' ? r.productId : ''
    const createdBy = typeof r.createdBy === 'string' ? r.createdBy : ''
    const validFrom = typeof r.validFrom === 'string' ? r.validFrom : ''
    const price = typeof r.price === 'number' && Number.isFinite(r.price) ? r.price : NaN
    if (!id || !productId || !createdBy || !validFrom || !Number.isFinite(price)) continue
    rows.push({
      id,
      productId,
      price,
      validFrom,
      validTo: typeof r.validTo === 'string' ? r.validTo : null,
      createdBy,
      createdByName: typeof r.createdByName === 'string' && r.createdByName.trim() ? r.createdByName : createdBy,
    })
  }
  return rows
}

/**
 * Inserta o actualiza las filas remotas por id y deja un solo precio vigente
 * por producto: el de `validFrom` más nuevo. Devuelve true si cambió algo.
 */
export function mergeRemotePriceHistory(
  tx: DbTx,
  storeId: string,
  rows: RemotePriceHistoryRow[],
): boolean {
  const storeRow = tx.select({ id: stores.id }).from(stores).where(eq(stores.id, storeId)).get()
  if (!storeRow) {
    log.warn('[catalogSync] Historial de precios omitido: local ausente', { storeId })
    return false
  }

  let changed = false
  for (const row of rows) {
    const product = tx.select({ id: products.id }).from(products).where(eq(products.id, row.productId)).get()
    if (!product) {
      log.warn('[catalogSync] Historial de precio omitido: producto ausente', {
        productId: row.productId,
        storeId,
      })
      continue
    }

    ensureUserStubWith(tx, row.createdBy, storeId, row.createdByName)
    const actor = tx.select({ id: users.id }).from(users).where(eq(users.id, row.createdBy)).get()
    if (!actor) {
      log.warn('[catalogSync] Historial de precio omitido: autor ausente', {
        createdBy: row.createdBy,
        productId: row.productId,
      })
      continue
    }

    const existing = tx
      .select({
        id: productPrices.id,
        price: productPrices.price,
        validTo: productPrices.validTo,
      })
      .from(productPrices)
      .where(eq(productPrices.id, row.id))
      .get()
    if (existing) {
      const remoteTo = row.validTo
      const localTo = existing.validTo ?? null
      if (existing.price !== row.price || localTo !== remoteTo) {
        try {
          tx.update(productPrices)
            .set({ price: row.price, validTo: remoteTo })
            .where(eq(productPrices.id, row.id))
            .run()
          changed = true
        } catch (err) {
          log.warn('[catalogSync] No se pudo actualizar precio remoto', { id: row.id, err })
        }
      }
      continue
    }
    try {
      tx.insert(productPrices)
        .values({
          id: row.id,
          productId: row.productId,
          storeId,
          price: row.price,
          validFrom: row.validFrom,
          validTo: row.validTo,
          createdBy: row.createdBy,
        })
        .run()
      changed = true
    } catch (err) {
      log.warn('[catalogSync] Precio remoto omitido', { id: row.id, productId: row.productId, storeId, err })
    }
  }

  const productIds = [...new Set(rows.map(r => r.productId))]
  for (const productId of productIds) {
    const open = tx
      .select({ id: productPrices.id, validFrom: productPrices.validFrom })
      .from(productPrices)
      .where(
        and(
          eq(productPrices.productId, productId),
          eq(productPrices.storeId, storeId),
          isNull(productPrices.validTo),
        ),
      )
      .all()
      .sort((a, b) => (a.validFrom < b.validFrom ? 1 : a.validFrom > b.validFrom ? -1 : 0))
    for (const extra of open.slice(1)) {
      try {
        tx.update(productPrices)
          .set({ validTo: open[0]?.validFrom ?? extra.validFrom })
          .where(eq(productPrices.id, extra.id))
          .run()
        changed = true
      } catch (err) {
        log.warn('[catalogSync] No se pudo cerrar precio duplicado', { id: extra.id, err })
      }
    }
  }

  return changed
}
