/**
 * Unir un producto repetido en otro: la mercadería (visitas y envíos entre locales), el
 * stock y lo que recuerda cada proveedor pasan al que queda, y el repetido se da de baja
 * con su auditoría.
 *
 * Lo usan la limpieza al arrancar (`catalogDuplicates.ts`) y el sync del catálogo,
 * cuando llega de otra PC un producto con el mismo PLU y el mismo nombre que uno de acá.
 *
 * Quedan como están, a propósito:
 *  - las ventas (`sale_items`, `scale_tickets`) y los pedidos: son historial;
 *  - los precios, la visibilidad por local y la auditoría del repetido: son su ficha,
 *    y un producto dado de baja no se publica ni se vende.
 *
 * Las visitas de mercadería ya subidas a la nube no se vuelven a subir: otra PC pudo
 * corregirlas y esta copia podría estar atrasada. Al bajarlas, cada PC lee el id viejo
 * como el producto que quedó (`activeProducts.ts`). Con los envíos es igual.
 */
import { randomUUID } from 'node:crypto'
import { and, eq, ne } from 'drizzle-orm'
import { merchProductKey } from '@carniceria/shared'
import type { getDb } from './client'
import {
  catalogAuditEvents,
  merchandiseIntakeLines,
  products,
  providerPurchasePrices,
  stockEntries,
  storeTransfers,
} from './schema'

type Db = ReturnType<typeof getDb>

/** Nombre comparable del catálogo: sin mayúsculas ni espacios de más. */
export function catalogNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * Lo que la próxima visita de cada proveedor recuerda del repetido pasa al que queda.
 * Si ya recordaba los dos, gana el más nuevo. Queda pendiente de subir.
 */
function movePurchaseMemory(tx: Db, fromId: string, intoId: string, intoName: string): void {
  const fromKey = merchProductKey(fromId, '')
  const intoKey = merchProductKey(intoId, '')
  const rows = tx.select().from(providerPurchasePrices).where(eq(providerPurchasePrices.productKey, fromKey)).all()
  for (const row of rows) {
    const kept = tx.select().from(providerPurchasePrices).where(and(
      eq(providerPurchasePrices.providerId, row.providerId),
      eq(providerPurchasePrices.productKey, intoKey),
    )).get()
    if (!kept || row.updatedAt > kept.updatedAt) {
      const values = {
        name: intoName.slice(0, 80),
        costUnit: row.costUnit,
        unitCost: row.unitCost,
        packContents: row.packContents,
        packKg: row.packKg,
        packLabel: row.packLabel,
        weighMode: row.weighMode,
        notForSale: row.notForSale,
        updatedAt: row.updatedAt,
        syncedAt: null,
      }
      tx.insert(providerPurchasePrices)
        .values({ providerId: row.providerId, productKey: intoKey, ...values })
        .onConflictDoUpdate({
          target: [providerPurchasePrices.providerId, providerPurchasePrices.productKey],
          set: values,
        })
        .run()
    }
    tx.delete(providerPurchasePrices).where(and(
      eq(providerPurchasePrices.providerId, row.providerId),
      eq(providerPurchasePrices.productKey, fromKey),
    )).run()
  }
}

export interface MergeProductInput {
  fromId: string
  intoId: string
  actorUserId: string
  summary: string
  now: string
}

/**
 * Pasa las referencias de `fromId` a `intoId` y da de baja `fromId`.
 * Va dentro de la transacción de quien llama. Volver a llamarla no cambia nada.
 */
export function mergeProductInto(tx: Db, input: MergeProductInput): void {
  const { fromId, intoId, now } = input
  if (fromId === intoId) return
  const into = tx.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, intoId)).get()
  if (!into) throw new Error(`mergeProductInto: no existe el producto que queda (${intoId})`)

  tx.update(merchandiseIntakeLines)
    .set({ productId: intoId })
    .where(eq(merchandiseIntakeLines.productId, fromId))
    .run()
  tx.update(merchandiseIntakeLines)
    .set({ rubroId: intoId })
    .where(eq(merchandiseIntakeLines.rubroId, fromId))
    .run()
  tx.update(stockEntries)
    .set({ productId: intoId })
    .where(eq(stockEntries.productId, fromId))
    .run()
  // El nombre y el PLU del envío quedan como se anotaron ese día.
  tx.update(storeTransfers)
    .set({ productId: intoId })
    .where(eq(storeTransfers.productId, fromId))
    .run()
  // Ofertas del repetido: pasan al que queda. El que queda no puede ser oferta de sí mismo.
  tx.update(products)
    .set({ baseProductId: intoId, updatedAt: now })
    .where(and(eq(products.baseProductId, fromId), ne(products.id, intoId)))
    .run()
  tx.update(products)
    .set({ baseProductId: null, updatedAt: now })
    .where(and(eq(products.id, intoId), eq(products.baseProductId, fromId)))
    .run()
  movePurchaseMemory(tx, fromId, intoId, into.name)

  tx.update(products)
    .set({ active: false, pluNumber: null, updatedAt: now })
    .where(eq(products.id, fromId))
    .run()
  tx.insert(catalogAuditEvents).values({
    id: randomUUID(),
    productId: fromId,
    storeId: null,
    action: 'retire_global',
    actorUserId: input.actorUserId,
    summary: input.summary.slice(0, 200),
    createdAt: now,
  }).run()
}
