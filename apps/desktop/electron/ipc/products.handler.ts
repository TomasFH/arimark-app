import { ipcMain } from 'electron'
import log from 'electron-log'
import { and, asc, eq, isNotNull } from 'drizzle-orm'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { products, storeProducts } from '../db/schema'
import { getActiveSession } from '../activeSession'
import type { IpcResult, ProductRow } from '../../src/types/hw-api'
import { buildCurrentPriceMap } from '../db/currentPrices'

/** Mismo ID que seed-sandbox.ts — fallback si no hay sesión activa. */
const DEFAULT_STORE_ID = '00000000-0000-0000-0000-000000000001'

/**
 * POS: sin fila de store_products → visible. `false` / 0 → oculto.
 * Se filtra en JS porque el boolean SQLite (0/1) no siempre coincide con
 * `ne(available, false)` de drizzle en el WHERE.
 */
export function isListedForStore(available: boolean | number | null | undefined): boolean {
  if (available == null) return true
  return Boolean(available)
}

export function registerProductsHandlers(): void {
  /**
   * Retorna productos activos con PLU y precio vigente en el local,
   * ordenados por plu_number ascendente.
   */
  ipcMain.handle(IPC.GET_PRODUCTS, (_event): IpcResult<ProductRow[]> => {
    try {
      const db = getDb()
      const storeId = getActiveSession()?.storeId ?? DEFAULT_STORE_ID
      const now = new Date().toISOString()

      const rows = db
        .select({
          id: products.id,
          name: products.name,
          category: products.category,
          unit: products.unit,
          pluNumber: products.pluNumber,
          baseProductId: products.baseProductId,
          purchasePackLabel: products.purchasePackLabel,
          purchasePackContents: products.purchasePackContents,
          available: storeProducts.available,
        })
        .from(products)
        .leftJoin(
          storeProducts,
          and(
            eq(storeProducts.productId, products.id),
            eq(storeProducts.storeId, storeId),
          )
        )
        .where(
          and(
            eq(products.active, true),
            isNotNull(products.pluNumber),
          )
        )
        .orderBy(asc(products.pluNumber))
        .all()

      const priceMap = buildCurrentPriceMap(db, storeId, now)
      const listed = rows.filter(r => isListedForStore(r.available))

      return {
        ok: true,
        data: listed.map(r => ({
          id: r.id,
          name: r.name,
          category: r.category,
          unit: r.unit,
          pluNumber: r.pluNumber as number,
          baseProductId: r.baseProductId ?? null,
          price: priceMap.get(r.id) ?? null,
          purchasePackLabel: r.purchasePackLabel,
          purchasePackContents: r.purchasePackContents,
        })),
      }
    } catch (err) {
      log.error('[ipc:get-products] Error al leer productos', err)
      return { ok: false, error: 'Error al leer el catálogo de productos.', code: 'DB_ERROR' }
    }
  })
}
