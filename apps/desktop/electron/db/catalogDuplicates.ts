/**
 * Copias repetidas sin PLU.
 *
 * Productos creados a mano en un local (con su propio id) se agregaron después a la
 * lista de fábrica con otro id fijo. Cuando una PC nueva subió la lista, las PCs que
 * ya tenían el original le dieron el PLU a la copia de la lista y el original quedó
 * activo y sin número: el mismo producto dos veces, y la mercadería seguía entrando
 * al original. El original sin PLU solo existe en esa PC (sin número no se publica).
 *
 * Se une en el que tiene PLU si tiene el mismo nombre y el mismo precio vigente en cada
 * local donde tiene precio: su mercadería, su stock y lo que recuerda cada proveedor
 * pasan al del PLU, y la copia se da de baja (ver `productMerge.ts`). Con otro precio
 * no se toca: queda para que un jefe elija a mano cuál vale.
 */
import { and, eq, isNull } from 'drizzle-orm'
import log from 'electron-log'
import { getDb } from './client'
import { productPrices, products } from './schema'
import { ensureCatalogSeedUser } from './seedStoreCatalog'
import { catalogNameKey, mergeProductInto } from './productMerge'

function openPricesByStore(productId: string): Map<string, number> {
  const rows = getDb()
    .select({ storeId: productPrices.storeId, price: productPrices.price, validFrom: productPrices.validFrom })
    .from(productPrices)
    .where(and(eq(productPrices.productId, productId), isNull(productPrices.validTo)))
    .all()
    .sort((a, b) => (a.validFrom < b.validFrom ? 1 : a.validFrom > b.validFrom ? -1 : 0))
  const map = new Map<string, number>()
  for (const r of rows) if (!map.has(r.storeId)) map.set(r.storeId, r.price)
  return map
}

export interface MergedDuplicate {
  id: string
  name: string
  keptProductId: string
  keptPlu: number
}

/** Corre al arrancar, en una transacción. Volver a correrla no cambia nada. */
export function mergeUnnumberedDuplicates(now = new Date().toISOString()): MergedDuplicate[] {
  const db = getDb()
  const active = db
    .select({ id: products.id, name: products.name, pluNumber: products.pluNumber })
    .from(products)
    .where(eq(products.active, true))
    .all()

  const numberedByName = new Map<string, { id: string; pluNumber: number }>()
  for (const p of active) {
    if (p.pluNumber == null) continue
    const key = catalogNameKey(p.name)
    // Dos productos con número y el mismo nombre: no hay a cuál unir, no se toca.
    if (numberedByName.has(key)) numberedByName.set(key, { id: '', pluNumber: -1 })
    else numberedByName.set(key, { id: p.id, pluNumber: p.pluNumber })
  }

  const merged: MergedDuplicate[] = []
  const skipped: string[] = []
  for (const p of active) {
    if (p.pluNumber != null) continue
    const kept = numberedByName.get(catalogNameKey(p.name))
    if (!kept || !kept.id) continue

    const orphanPrices = openPricesByStore(p.id)
    const keptPrices = openPricesByStore(kept.id)
    const samePrices = [...orphanPrices].every(([storeId, price]) => keptPrices.get(storeId) === price)
    if (!samePrices) {
      skipped.push(p.name)
      continue
    }
    merged.push({ id: p.id, name: p.name, keptProductId: kept.id, keptPlu: kept.pluNumber })
  }

  if (merged.length > 0) {
    const actor = ensureCatalogSeedUser(now)
    db.transaction(tx => {
      for (const m of merged) {
        mergeProductInto(tx as unknown as ReturnType<typeof getDb>, {
          fromId: m.id,
          intoId: m.keptProductId,
          actorUserId: actor,
          summary: `Copia repetida sin PLU de "${m.name}" unida en la del PLU ${m.keptPlu}: su mercadería pasó a esa`,
          now,
        })
      }
    })
    log.info('[catalogDuplicates] Copias repetidas sin PLU unidas en la del PLU', {
      count: merged.length,
      names: merged.map(m => m.name),
    })
  }
  if (skipped.length > 0) {
    log.warn('[catalogDuplicates] Copias repetidas sin PLU con otro precio: quedan para revisar a mano', {
      names: skipped,
    })
  }
  return merged
}
