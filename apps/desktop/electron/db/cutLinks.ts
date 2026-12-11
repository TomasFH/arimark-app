/**
 * Vínculo oferta → corte suelto (`products.base_product_id`): Asado x2kg → Asado.
 * Con él, en un pedido la etiqueta de la oferta ocupa el renglón del corte común,
 * y las ofertas no se ofrecen en la visita del proveedor ni en los envíos.
 *
 * Los 35 vínculos de octubre se perdieron entre PCs (en la nube estaban el 22/10 y ya
 * no el 23/11): una PC instalada de cero arrancaba sin vínculos, porque la migración
 * 0055 corrió con la tabla de productos vacía; publicaba el catálogo con el vínculo
 * vacío, y las demás PCs, al recibirlo, borraban el suyo.
 *
 * Fase 8 (familias) reemplaza este vínculo: revisar este archivo entonces.
 */
import log from 'electron-log'
import { and, eq, isNotNull } from 'drizzle-orm'
import { getDb } from './client'
import { products } from './schema'
import { loadMasterCatalog, productIdForPlu } from './seedStoreCatalog'

type DbTx = ReturnType<typeof getDb>

/** Vínculo a guardar. Ausente o null: no hay vínculo que guardar. */
export interface CutLink {
  productId: string
  baseProductId?: string | null
}

/**
 * Guarda vínculos que llegan de otra PC (catálogo de la nube) o de la lista de fábrica.
 * Va después de las fichas, para que el corte ya exista.
 *
 * Un vínculo vacío o ausente no borra el de esta PC: hoy nadie puede sacar un vínculo
 * desde la app, así que un vacío solo quiere decir que la PC que publicó no lo tenía.
 * Fase 8 (decisión 17): sacar un producto de una familia tiene que viajar con su fecha,
 * para distinguirlo de «esta PC no lo tenía».
 *
 * No arma cadenas: el corte no puede ser oferta de otro, y una oferta no puede ser
 * corte de otra.
 *
 * @returns cuántos productos cambiaron de vínculo.
 */
export function applyCutLinks(tx: DbTx, links: readonly CutLink[]): number {
  let changed = 0
  for (const link of links) {
    const target = link.baseProductId
    if (target == null) continue
    if (target === link.productId) {
      log.warn('[cutLinks] Enlace de corte a sí mismo omitido', { productId: link.productId })
      continue
    }

    const row = tx
      .select({ active: products.active, baseProductId: products.baseProductId })
      .from(products)
      .where(eq(products.id, link.productId))
      .get()
    if (!row?.active) continue
    if (row.baseProductId === target) continue

    const destination = tx
      .select({ id: products.id, baseProductId: products.baseProductId })
      .from(products)
      .where(eq(products.id, target))
      .get()
    if (!destination) {
      log.warn('[cutLinks] Enlace de corte sin destino', {
        productId: link.productId,
        baseProductId: target,
      })
      continue
    }
    if (destination.baseProductId != null) {
      log.warn('[cutLinks] Enlace de corte en cadena omitido', {
        productId: link.productId,
        baseProductId: target,
      })
      continue
    }

    const dependent = tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.baseProductId, link.productId))
      .get()
    if (dependent) {
      log.warn('[cutLinks] Enlace de corte en cadena omitido', {
        productId: link.productId,
        baseProductId: target,
      })
      continue
    }

    tx.update(products)
      .set({ baseProductId: target })
      .where(eq(products.id, link.productId))
      .run()
    changed += 1
  }
  return changed
}

/**
 * Repone los vínculos de la lista de fábrica (`basePlu` en `catalog-2026-08.json`)
 * en una PC que no tiene ninguno, como una instalada de cero. Si ya tiene alguno,
 * llegaron de la nube o de la migración y no se tocan.
 *
 * 313 (Falda puchero), 343 (Milanesas x3kg) y 406 (Bola/cuadrada) no llevan `basePlu`:
 * quedan sueltos. No cambia la fecha de los productos ni escribe auditoría.
 */
export function restoreFactoryCutLinks(params?: { filePath?: string }): { linked: number } {
  const db = getDb()
  if (hasActiveCutLink(db)) return { linked: 0 }

  const catalog = loadMasterCatalog(params?.filePath)
  const pairs = (catalog?.products ?? []).flatMap(p =>
    p.basePlu === undefined ? [] : [{ plu: p.plu, basePlu: p.basePlu }],
  )
  if (pairs.length === 0) return { linked: 0 }

  let linked = 0
  db.transaction(tx => {
    const t = tx as unknown as DbTx
    if (hasActiveCutLink(t)) return
    const links: CutLink[] = []
    for (const { plu, basePlu } of pairs) {
      const productId = productIdForPlu(plu)
      const baseProductId = productIdForPlu(basePlu)
      if (!isActiveNumbered(t, productId) || !isActiveNumbered(t, baseProductId)) continue
      links.push({ productId, baseProductId })
    }
    linked = applyCutLinks(t, links)
  })

  if (linked > 0) log.info('[cutLinks] Vínculos oferta → corte de fábrica repuestos', { linked })
  return { linked }
}

function hasActiveCutLink(db: DbTx): boolean {
  const row = db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.active, true), isNotNull(products.baseProductId)))
    .get()
  return row != null
}

/** Activo y con PLU: uno sin PLU no se escanea y, si fuera corte, no se podría jubilar como repetido. */
function isActiveNumbered(db: DbTx, productId: string): boolean {
  const row = db
    .select({ active: products.active, pluNumber: products.pluNumber })
    .from(products)
    .where(eq(products.id, productId))
    .get()
  return row != null && row.active && row.pluNumber != null
}
