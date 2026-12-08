/**
 * Catálogo que se manda a las balanzas (Kretz y Systel): productos activos con
 * PLU y su precio vigente en un local. Una sola consulta para las dos marcas,
 * así las dos balanzas reciben exactamente lo mismo.
 */
import { and, asc, eq, gt, isNotNull, isNull, lte, or } from 'drizzle-orm'
import { getDb } from '../db/client'
import { products, productPrices } from '../db/schema'

export interface CatalogPluRow {
  pluNumber: number
  name: string
  unit: 'kg' | 'unit'
  price: number | null
}

/**
 * Lee los productos activos con PLU del catálogo, con su precio vigente en el
 * local dado. Ordenados por número de PLU ascendente.
 */
export function readCatalogForStore(
  db: ReturnType<typeof getDb>,
  storeId: string
): CatalogPluRow[] {
  const now = new Date().toISOString()

  const productRows = db
    .select({
      id: products.id,
      name: products.name,
      unit: products.unit,
      pluNumber: products.pluNumber,
    })
    .from(products)
    .where(and(isNotNull(products.pluNumber), eq(products.active, true)))
    .orderBy(asc(products.pluNumber))
    .all()

  const priceRows = db
    .select({
      productId: productPrices.productId,
      price: productPrices.price,
      validFrom: productPrices.validFrom,
    })
    .from(productPrices)
    .where(
      and(
        eq(productPrices.storeId, storeId),
        lte(productPrices.validFrom, now),
        or(isNull(productPrices.validTo), gt(productPrices.validTo, now))
      )
    )
    .all()

  const priceMap = new Map<string, { price: number; validFrom: string }>()
  for (const row of priceRows) {
    const prev = priceMap.get(row.productId)
    if (!prev || row.validFrom > prev.validFrom) {
      priceMap.set(row.productId, { price: row.price, validFrom: row.validFrom })
    }
  }

  return productRows.map(r => ({
    pluNumber: r.pluNumber as number,
    name: r.name,
    unit: r.unit,
    price: priceMap.get(r.id)?.price ?? null,
  }))
}
