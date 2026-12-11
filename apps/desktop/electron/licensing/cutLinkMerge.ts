/**
 * Lectura del vínculo oferta → corte que viaja en el catálogo de cada local
 * (`licenses/{tenant}/catalog/{storeId}`, campo `baseProductId` de cada producto).
 *
 * El vínculo es del producto, pero viaja dentro del catálogo de cada local. Lo leen
 * el sync (al recibir un catálogo) y la publicación (antes de subirlo). Lo que se
 * hace con él lo decide `applyCutLinks` (`db/cutLinks.ts`): un vínculo vacío no borra.
 */
import log from 'electron-log'
import { z } from 'zod'
import type { CutLink } from '../db/cutLinks'

/** Texto o null. Un número u otro tipo no es un id y no se aplica. */
export const remoteBaseProductIdSchema = z.string().trim().min(1).max(64).nullable()

/**
 * Lee el enlace de corte de un ítem remoto.
 * undefined = el campo no vino o no es válido.
 */
export function readRemoteBaseProductId(product: unknown): string | null | undefined {
  if (!product || typeof product !== 'object' || !('baseProductId' in product)) return undefined
  const parsed = remoteBaseProductIdSchema.safeParse(
    (product as { baseProductId: unknown }).baseProductId,
  )
  if (!parsed.success) {
    const productId = 'productId' in product
      ? (product as { productId: unknown }).productId
      : undefined
    log.warn('[cutLinkMerge] baseProductId remoto inválido', { productId })
    return undefined
  }
  return parsed.data
}

/** Vínculos de la lista `products` de un documento de catálogo tal como llega de Firestore. */
export function parseRemoteCutLinks(rawProducts: unknown): CutLink[] {
  if (!Array.isArray(rawProducts)) return []
  const links: CutLink[] = []
  for (const item of rawProducts) {
    if (!item || typeof item !== 'object') continue
    const productId = (item as { productId?: unknown }).productId
    if (typeof productId !== 'string' || productId.length === 0) continue
    const baseProductId = readRemoteBaseProductId(item)
    if (baseProductId == null) continue
    links.push({ productId, baseProductId })
  }
  return links
}
