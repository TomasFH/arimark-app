/**
 * Copias repetidas sin PLU.
 *
 * Productos creados a mano en un local (con su propio id) se agregaron después a la
 * lista de fábrica con otro id fijo. Cuando una PC nueva subió la lista, las PCs que
 * ya tenían el original le dieron el PLU a la copia de la lista y el original quedó
 * activo y sin número: el mismo producto dos veces. El original sin PLU solo existe
 * en esa PC (sin número no se publica), así que darlo de baja no toca a las demás.
 *
 * Se da de baja solo si tiene el mismo nombre que un producto activo con PLU, el
 * mismo precio vigente en cada local (o ningún precio) y no tiene mercadería cargada.
 * Si no, queda para que un jefe elija a mano cuál vale.
 */
import { randomUUID } from 'node:crypto'
import { and, eq, isNull } from 'drizzle-orm'
import log from 'electron-log'
import { getDb } from './client'
import { catalogAuditEvents, merchandiseIntakeLines, productPrices, products, stockEntries } from './schema'
import { ensureCatalogSeedUser } from './seedStoreCatalog'

function nameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

function hasMerchandise(productId: string): boolean {
  const db = getDb()
  const stock = db.select({ id: stockEntries.id }).from(stockEntries).where(eq(stockEntries.productId, productId)).get()
  if (stock) return true
  const intake = db
    .select({ id: merchandiseIntakeLines.id })
    .from(merchandiseIntakeLines)
    .where(eq(merchandiseIntakeLines.productId, productId))
    .get()
  return intake != null
}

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

export interface RetiredDuplicate {
  id: string
  name: string
  keptProductId: string
  keptPlu: number
}

export function retireUnnumberedDuplicates(now = new Date().toISOString()): RetiredDuplicate[] {
  const db = getDb()
  const active = db
    .select({ id: products.id, name: products.name, pluNumber: products.pluNumber, baseProductId: products.baseProductId })
    .from(products)
    .where(eq(products.active, true))
    .all()

  const numberedByName = new Map<string, { id: string; pluNumber: number }>()
  for (const p of active) {
    if (p.pluNumber == null) continue
    const key = nameKey(p.name)
    // Dos productos con número y el mismo nombre: no hay a cuál unir, no se toca.
    if (numberedByName.has(key)) numberedByName.set(key, { id: '', pluNumber: -1 })
    else numberedByName.set(key, { id: p.id, pluNumber: p.pluNumber })
  }
  const usedAsBase = new Set(active.map(p => p.baseProductId).filter((id): id is string => id != null))

  const retired: RetiredDuplicate[] = []
  const skipped: string[] = []
  for (const p of active) {
    if (p.pluNumber != null) continue
    const kept = numberedByName.get(nameKey(p.name))
    if (!kept || !kept.id) continue
    if (usedAsBase.has(p.id)) continue

    const orphanPrices = openPricesByStore(p.id)
    const keptPrices = openPricesByStore(kept.id)
    const samePrices = [...orphanPrices].every(([storeId, price]) => keptPrices.get(storeId) === price)
    if (!samePrices || hasMerchandise(p.id)) {
      skipped.push(p.name)
      continue
    }
    retired.push({ id: p.id, name: p.name, keptProductId: kept.id, keptPlu: kept.pluNumber })
  }

  if (retired.length > 0) {
    const actor = ensureCatalogSeedUser(now)
    db.transaction(tx => {
      for (const r of retired) {
        tx.update(products)
          .set({ active: false, pluNumber: null, updatedAt: now })
          .where(eq(products.id, r.id))
          .run()
        tx.insert(catalogAuditEvents).values({
          id: randomUUID(),
          productId: r.id,
          storeId: null,
          action: 'retire_global',
          actorUserId: actor,
          summary: `Copia repetida sin PLU de "${r.name}" dada de baja (quedó la del PLU ${r.keptPlu})`,
          createdAt: now,
        }).run()
      }
    })
    log.info('[catalogDuplicates] Copias repetidas sin PLU dadas de baja', {
      count: retired.length,
      names: retired.map(r => r.name),
    })
  }
  if (skipped.length > 0) {
    log.warn('[catalogDuplicates] Copias repetidas sin PLU con otro precio o con mercadería: quedan para revisar a mano', {
      names: skipped,
    })
  }
  return retired
}
