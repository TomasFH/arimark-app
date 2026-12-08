/**
 * Precio vigente de cada producto en un local.
 * Vigente = valid_from <= now y (valid_to vacío o > now); gana el valid_from más reciente.
 */
import { and, eq, gt, isNull, lte, or } from 'drizzle-orm'
import { productPrices } from './schema'
import type { getDb } from './client'

export function buildCurrentPriceMap(
  db: ReturnType<typeof getDb>,
  storeId: string,
  now: string,
): Map<string, number> {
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
        or(isNull(productPrices.validTo), gt(productPrices.validTo, now)),
      ),
    )
    .all()

  const map = new Map<string, { price: number; validFrom: string }>()
  for (const row of priceRows) {
    const prev = map.get(row.productId)
    if (!prev || row.validFrom > prev.validFrom) {
      map.set(row.productId, { price: row.price, validFrom: row.validFrom })
    }
  }
  return new Map([...map.entries()].map(([id, v]) => [id, v.price]))
}
