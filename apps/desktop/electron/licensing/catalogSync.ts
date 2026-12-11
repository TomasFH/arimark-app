/**
 * Sincroniza el catálogo publicado en Firestore con SQLite local.
 *
 * Ruta: licenses/{licenseKey}/catalog/{storeId}
 *
 * Merge por producto (no hay una PC “maestra”):
 *  - Alta en cualquier dispositivo → llega a los demás.
 *  - Precio/nombre más nuevo gana por ítem.
 *  - Baja global (soft-delete) se propaga vía deletedProductIds.
 *  - Visibilidad por local (`available`) viaja en cada ítem del catálogo de ese local.
 *  - Un precio de la lista de fábrica («Sistema (catálogo)») es solo un relleno de PC
 *    nueva: lleva una fecha vieja y cualquier precio publicado le gana.
 *  - Vínculo oferta → corte: el que llega se guarda; uno vacío no borra el de esta PC
 *    (ver `db/cutLinks.ts`).
 * Después del merge one-shot se republica el union **solo si el contenido
 * (precios/ficha/visibilidad) difiere**, y sin archivar versión. El login/↺
 * no genera entradas en Versiones. El listener en vivo
 * solo republica si el snapshot está incompleto (altas locales con precio
 * que el remoto no trae); un eco de nuestra publicación no vuelve a publicar.
 */
import { getFirestore, doc, getDoc, onSnapshot, type Unsubscribe } from 'firebase/firestore'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { and, eq, isNull, ne } from 'drizzle-orm'
import { getDb } from '../db/client'
import { catalogAuditEvents, products, productPrices, storeProducts, stores } from '../db/schema'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import { getActiveSession } from '../activeSession'
import { publishCatalog, buildPublishedCatalog, catalogContentFingerprint, unionDeletedProductIds } from './catalogPublish'
import { notifyRenderer } from './notifyRenderer'
import { IPC } from '../ipc/channels'
import { ensureUserStubWith } from './syncUserStub'
import { mergeRemotePriceHistory, parseRemotePriceHistory, type RemotePriceHistoryRow } from './priceHistoryMerge'
import { readRemoteBaseProductId } from './cutLinkMerge'
import { applyCutLinks } from '../db/cutLinks'
import { CATALOG_SEED_USER_ID, ensureCatalogSeedUser, productIdForPlu } from '../db/seedStoreCatalog'
import { catalogNameKey, mergeProductInto } from '../db/productMerge'

/**
 * Listener en vivo (BLOQUE I-A). El renderer recarga lista/POS con
 * `useCatalogSyncReload` (`apps/desktop/src/lib/useCatalogSyncReload.ts`).
 * AdminScreen (otro agente / I-B): usar ese hook; no mutar ítems ya en el ticket.
 */

interface CatalogProduct {
  productId: string
  pluNumber: number
  name: string
  category: string
  unit: string
  price: number
  /** Edición de ficha. Si coincide con updatedAt del documento, es sello de lote viejo — no pisar nombres. */
  updatedAt?: string
  priceUpdatedAt?: string
  /** Visibilidad en este local. Ausente = no tocar (compat con snapshots viejos). */
  available?: boolean
  /**
   * Corte suelto. Ausente o null = la PC que publicó no tenía vínculo: no se toca
   * el de esta PC (ver `db/cutLinks.ts`).
   */
  baseProductId?: string | null
  /** Envase del proveedor. Ausente = snapshot viejo: no pisar el valor local. */
  purchasePackLabel?: string | null
  purchasePackContents?: number | null
}

/**
 * Envase del proveedor de un ítem remoto, solo los campos que vinieron y son válidos.
 * Antes no se aplicaba nunca: dos PCs con distinto envase se republicaban sin fin.
 */
function remotePackFields(p: CatalogProduct): { purchasePackLabel?: string | null; purchasePackContents?: number | null } {
  const out: { purchasePackLabel?: string | null; purchasePackContents?: number | null } = {}
  if ('purchasePackLabel' in p) {
    const label = p.purchasePackLabel
    if (label === null) out.purchasePackLabel = null
    else if (typeof label === 'string' && label.trim().length <= 40) out.purchasePackLabel = label.trim() || null
  }
  if ('purchasePackContents' in p) {
    const contents = p.purchasePackContents
    if (contents === null) out.purchasePackContents = null
    else if (typeof contents === 'number' && Number.isInteger(contents) && contents > 0 && contents <= 99_999) {
      out.purchasePackContents = contents
    }
  }
  return out
}

type CatalogAuditAction = 'create' | 'update_identity' | 'hide_store' | 'show_store' | 'retire_global' | 'restore_revision'

const AUDIT_ACTIONS = new Set<CatalogAuditAction>([
  'create',
  'update_identity',
  'hide_store',
  'show_store',
  'retire_global',
  'restore_revision',
])

interface RemoteAuditEvent {
  id: string
  productId: string
  storeId: string | null
  action: CatalogAuditAction
  actorUserId: string
  actorName: string
  summary: string
  createdAt: string
}

interface RemoteCatalog {
  products: CatalogProduct[]
  updatedAt: string | null
  deletedProductIds: string[]
  auditEvents: RemoteAuditEvent[] | null
  priceHistory: RemotePriceHistoryRow[] | null
  /** Si está, este snapshot es un restore: pisar precios/ficha locales más nuevos. */
  restoredAt: string | null
}

type DbTx = ReturnType<typeof getDb>

function applyRemotePrice(
  tx: DbTx,
  productId: string,
  storeId: string,
  price: number,
  userId: string,
  now: string,
): void {
  tx.update(productPrices)
    .set({ validTo: now })
    .where(
      and(
        eq(productPrices.productId, productId),
        eq(productPrices.storeId, storeId),
        isNull(productPrices.validTo),
      ),
    )
    .run()

  tx.insert(productPrices)
    .values({
      id: uuidv4(),
      productId,
      storeId,
      price,
      validFrom: now,
      validTo: null,
      createdBy: userId,
    })
    .run()
}

/**
 * Dos ids para el mismo producto (mismo PLU y mismo nombre): cuál queda.
 * El de la lista de fábrica, si es uno de los dos; si no, el id menor. Todas las PCs
 * eligen el mismo, así no se pasan el PLU de una a otra.
 */
function keepsOver(candidateId: string, otherId: string, pluNumber: number): boolean {
  const factoryId = productIdForPlu(pluNumber)
  if (candidateId === factoryId) return true
  if (otherId === factoryId) return false
  return candidateId < otherId
}

function sameCatalogName(a: string, b: string): boolean {
  return catalogNameKey(a) === catalogNameKey(b)
}

/**
 * Llega de otra PC un producto con un PLU que acá tiene otro producto.
 * - Mismo nombre: es el mismo producto con otro id (cargado a mano acá y después
 *   sumado a la lista de fábrica). El de acá se une en el que llega: su mercadería,
 *   stock y memoria de proveedores pasan a ese, y se da de baja.
 * - Otro nombre: el de acá queda sin PLU, con un aviso en su auditoría para los jefes.
 * Va después de guardar el que llega, para que exista al unir.
 */
function resolvePluClashes(
  tx: DbTx,
  p: CatalogProduct,
  clashing: Array<{ id: string; name: string; active: boolean }>,
  now: string,
): void {
  if (clashing.length === 0) return
  const actor = ensureCatalogSeedUser(now)
  for (const local of clashing) {
    if (!local.active) continue
    if (sameCatalogName(local.name, p.name)) {
      mergeProductInto(tx, {
        fromId: local.id,
        intoId: p.productId,
        actorUserId: actor,
        summary: `"${local.name}" unido en el del PLU ${p.pluNumber} que llegó de otra PC: su mercadería pasó a ese`,
        now,
      })
      log.info('[catalogSync] Producto repetido unido en el que llegó de otra PC', {
        fromId: local.id, intoId: p.productId, plu: p.pluNumber,
      })
      continue
    }
    tx.insert(catalogAuditEvents).values({
      id: uuidv4(),
      productId: local.id,
      storeId: null,
      action: 'update_identity',
      actorUserId: actor,
      summary: `Quedó sin PLU: el ${p.pluNumber} llegó de otra PC para "${p.name}"`.slice(0, 200),
      createdAt: now,
    }).run()
    log.warn('[catalogSync] Producto local sin PLU: el número llegó de otra PC con otro nombre', {
      productId: local.id, name: local.name, plu: p.pluNumber, remoteName: p.name,
    })
  }
}

/**
 * El que llega es una copia de un producto que acá ya tiene ese PLU y ese nombre, y el
 * que queda es el de acá. No se guarda; si esta PC también tenía esa copia, se une acá.
 */
function declineRemoteCopy(tx: DbTx, p: CatalogProduct, keptId: string, now: string): void {
  const copy = tx
    .select({ active: products.active })
    .from(products)
    .where(eq(products.id, p.productId))
    .get()
  if (copy?.active) {
    mergeProductInto(tx, {
      fromId: p.productId,
      intoId: keptId,
      actorUserId: ensureCatalogSeedUser(now),
      summary: `Copia de "${p.name}" unida en la del PLU ${p.pluNumber}: su mercadería pasó a esa`,
      now,
    })
  }
  log.info('[catalogSync] Copia remota de un producto con el mismo PLU y nombre: queda la de esta PC', {
    remoteId: p.productId, keptId, plu: p.pluNumber,
  })
}

/** @returns false si el producto que llegó no se guardó (era una copia de uno de acá). */
function applyRemoteIdentity(tx: DbTx, p: CatalogProduct, now: string): boolean {
  const clashing = tx
    .select({ id: products.id, name: products.name, active: products.active })
    .from(products)
    .where(and(eq(products.pluNumber, p.pluNumber), ne(products.id, p.productId)))
    .all()
  const keptLocal = clashing.find(c =>
    c.active && sameCatalogName(c.name, p.name) && keepsOver(c.id, p.productId, p.pluNumber),
  )
  if (keptLocal) {
    declineRemoteCopy(tx, p, keptLocal.id, now)
    return false
  }
  if (clashing.length > 0) {
    tx.update(products)
      .set({ pluNumber: null })
      .where(and(eq(products.pluNumber, p.pluNumber), ne(products.id, p.productId)))
      .run()
  }

  const pack = remotePackFields(p)
  tx.insert(products)
    .values({
      id: p.productId,
      name: p.name,
      category: p.category as 'beef_cut' | 'poultry' | 'pork' | 'other' | 'bags',
      unit: p.unit as 'kg' | 'unit',
      pluNumber: p.pluNumber,
      active: true,
      createdAt: now,
      updatedAt: p.updatedAt ?? now,
      ...pack,
    })
    .onConflictDoUpdate({
      target: products.id,
      set: {
        name: p.name,
        pluNumber: p.pluNumber,
        category: p.category as 'beef_cut' | 'poultry' | 'pork' | 'other' | 'bags',
        unit: p.unit as 'kg' | 'unit',
        active: true,
        updatedAt: p.updatedAt ?? now,
        ...pack,
      },
    })
    .run()
  resolvePluClashes(tx, p, clashing, now)
  return true
}

/**
 * Baja que llega de otra PC. Si acá hay otro producto activo con PLU y el mismo nombre
 * (la PC que la dio de baja lo unió en ese), la mercadería pasa a ese.
 * @returns true si estaba activo acá.
 */
function retireRemoteDeletion(tx: DbTx, id: string, now: string): boolean {
  const row = tx.select({ name: products.name, active: products.active }).from(products).where(eq(products.id, id)).get()
  if (!row || !row.active) return false
  const twin = tx
    .select({ id: products.id, name: products.name, pluNumber: products.pluNumber })
    .from(products)
    .where(and(eq(products.active, true), ne(products.id, id)))
    .all()
    .filter(c => c.pluNumber != null && sameCatalogName(c.name, row.name))
  if (twin.length === 1 && twin[0]) {
    mergeProductInto(tx, {
      fromId: id,
      intoId: twin[0].id,
      actorUserId: ensureCatalogSeedUser(now),
      summary: `Dado de baja en otra PC: "${row.name}" unido en el del PLU ${twin[0].pluNumber}`,
      now,
    })
    return true
  }
  tx.update(products)
    .set({ active: false, pluNumber: null })
    .where(eq(products.id, id))
    .run()
  return true
}

function applyRemoteAvailability(tx: DbTx, productId: string, storeId: string, available: boolean): boolean {
  const existing = tx
    .select({ productId: storeProducts.productId, available: storeProducts.available })
    .from(storeProducts)
    .where(and(eq(storeProducts.storeId, storeId), eq(storeProducts.productId, productId)))
    .get()
  if (existing) {
    if (Boolean(existing.available) === Boolean(available)) return false
    tx.update(storeProducts)
      .set({ available })
      .where(and(eq(storeProducts.storeId, storeId), eq(storeProducts.productId, productId)))
      .run()
    return true
  }
  tx.insert(storeProducts).values({ storeId, productId, available }).run()
  return true
}

function applyRemoteProduct(
  tx: DbTx,
  p: CatalogProduct,
  storeId: string,
  userId: string,
  now: string,
  opts?: { skipPrice?: boolean },
): void {
  if (!applyRemoteIdentity(tx, p, now)) return
  if (!opts?.skipPrice) applyRemotePrice(tx, p.productId, storeId, p.price, userId, now)
  if (p.available !== undefined) applyRemoteAvailability(tx, p.productId, storeId, p.available)
}

/**
 * Misma ficha en las dos PCs pero el envase solo en una (versiones viejas no lo
 * aplicaban): completar el que falta. No pisa un envase local que ya existe.
 */
function fillMissingPackFromRemote(tx: DbTx, p: CatalogProduct): void {
  const pack = remotePackFields(p)
  if (pack.purchasePackLabel == null && pack.purchasePackContents == null) return
  const row = tx
    .select({ label: products.purchasePackLabel, contents: products.purchasePackContents })
    .from(products)
    .where(eq(products.id, p.productId))
    .get()
  if (!row || row.label != null || row.contents != null) return
  tx.update(products)
    .set({
      purchasePackLabel: pack.purchasePackLabel ?? null,
      purchasePackContents: pack.purchasePackContents ?? null,
    })
    .where(eq(products.id, p.productId))
    .run()
}

function localIdentityTs(tx: DbTx, productId: string): string | null {
  const row = tx
    .select({ createdAt: products.createdAt, updatedAt: products.updatedAt })
    .from(products)
    .where(eq(products.id, productId))
    .get()
  if (!row) return null
  return row.updatedAt ?? row.createdAt
}

function localPriceTs(tx: DbTx, productId: string, storeId: string): string | null {
  const price = tx
    .select({ validFrom: productPrices.validFrom })
    .from(productPrices)
    .where(
      and(
        eq(productPrices.productId, productId),
        eq(productPrices.storeId, storeId),
        isNull(productPrices.validTo),
      ),
    )
    .get()
  return price?.validFrom ?? null
}

/**
 * true si el precio vigente local es de la lista de fábrica y la nube trae otro.
 * La lista es solo un relleno para una PC nueva: el catálogo publicado siempre le gana.
 */
function localListPriceDiffers(tx: DbTx, productId: string, storeId: string, remotePrice: number): boolean {
  const open = tx
    .select({ price: productPrices.price, createdBy: productPrices.createdBy })
    .from(productPrices)
    .where(
      and(
        eq(productPrices.productId, productId),
        eq(productPrices.storeId, storeId),
        isNull(productPrices.validTo),
      ),
    )
    .get()
  return open?.createdBy === CATALOG_SEED_USER_ID && open.price !== remotePrice
}

/** Sin precio vigente local, o solo el de la lista de fábrica: tomar el del ítem remoto. */
function needsRemoteItemPrice(tx: DbTx, productId: string, storeId: string, remotePrice: number): boolean {
  // Una copia remota que no se guardó (o un producto dado de baja acá) no lleva precio.
  const product = tx.select({ active: products.active }).from(products).where(eq(products.id, productId)).get()
  if (!product?.active) return false
  const open = tx
    .select({ id: productPrices.id })
    .from(productPrices)
    .where(
      and(
        eq(productPrices.productId, productId),
        eq(productPrices.storeId, storeId),
        isNull(productPrices.validTo),
      ),
    )
    .get()
  return !open || localListPriceDiffers(tx, productId, storeId, remotePrice)
}

function isBatchStamp(p: CatalogProduct, remote: RemoteCatalog): boolean {
  return p.updatedAt != null && remote.updatedAt != null && p.updatedAt === remote.updatedAt
}

function hasPricedLocalCatalog(storeId: string): boolean {
  const db = getDb()
  const priced = db
    .select({ productId: productPrices.productId })
    .from(productPrices)
    .where(and(eq(productPrices.storeId, storeId), isNull(productPrices.validTo)))
    .all()
  if (priced.length === 0) return false

  const pricedIds = new Set(priced.map(r => r.productId))
  const active = db
    .select({ id: products.id })
    .from(products)
    .all()
    .filter(p => pricedIds.has(p.id))
  return active.length > 0
}

function normalizeRemoteProduct(raw: unknown): CatalogProduct {
  const product = (raw && typeof raw === 'object' ? raw : {}) as CatalogProduct
  const link = readRemoteBaseProductId(raw)
  if (link === undefined) {
    if (product && typeof product === 'object' && 'baseProductId' in product) {
      const copy = { ...product }
      delete copy.baseProductId
      return copy
    }
    return product
  }
  return { ...product, baseProductId: link }
}

function parseRemoteCatalogData(data: unknown): RemoteCatalog {
  const raw = data && typeof data === 'object' ? (data as Record<string, unknown>) : {}
  const productsList = Array.isArray(raw['products'])
    ? raw['products'].map(item => normalizeRemoteProduct(item))
    : []
  const deletedRaw = raw['deletedProductIds']
  const deletedProductIds = Array.isArray(deletedRaw)
    ? deletedRaw.filter((id): id is string => typeof id === 'string')
    : []
  const updatedAt = typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : null
  const restoredAt = typeof raw['restoredAt'] === 'string' && raw['restoredAt'].trim()
    ? raw['restoredAt']
    : null
  return {
    products: productsList,
    updatedAt,
    deletedProductIds,
    auditEvents: parseRemoteAuditEvents(raw['auditEvents']),
    priceHistory: parseRemotePriceHistory(raw['priceHistory']),
    restoredAt,
  }
}

function parseRemoteAuditEvents(raw: unknown): RemoteAuditEvent[] | null {
  if (!Array.isArray(raw)) return null
  const rows: RemoteAuditEvent[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const id = typeof r.id === 'string' ? r.id : ''
    const productId = typeof r.productId === 'string' ? r.productId : ''
    const action = typeof r.action === 'string' && AUDIT_ACTIONS.has(r.action as CatalogAuditAction)
      ? (r.action as CatalogAuditAction)
      : null
    const actorUserId = typeof r.actorUserId === 'string' ? r.actorUserId : ''
    const summary = typeof r.summary === 'string' ? r.summary : ''
    const createdAt = typeof r.createdAt === 'string' ? r.createdAt : ''
    if (!id || !productId || !action || !actorUserId || !summary || !createdAt) continue
    rows.push({
      id,
      productId,
      storeId: typeof r.storeId === 'string' ? r.storeId : null,
      action,
      actorUserId,
      actorName: typeof r.actorName === 'string' && r.actorName.trim() ? r.actorName : actorUserId,
      summary,
      createdAt,
    })
  }
  return rows
}

function mergeRemoteAuditEvents(tx: DbTx, storeId: string, events: RemoteAuditEvent[]): void {
  for (const event of events) {
    ensureUserStubWith(tx, event.actorUserId, storeId, event.actorName)
    const existing = tx
      .select({ id: catalogAuditEvents.id })
      .from(catalogAuditEvents)
      .where(eq(catalogAuditEvents.id, event.id))
      .get()
    if (existing) continue
    try {
      tx.insert(catalogAuditEvents)
        .values({
          id: event.id,
          productId: event.productId,
          storeId: event.storeId,
          action: event.action,
          actorUserId: event.actorUserId,
          summary: event.summary,
          createdAt: event.createdAt,
        })
        .run()
    } catch (err) {
      log.warn('[catalogSync] Auditoría remota omitida', { id: event.id, productId: event.productId, err })
    }
  }
}

function applySnapshotForced(
  tx: DbTx,
  storeId: string,
  remote: RemoteCatalog,
  userId: string,
  now: string,
): { applied: number; deleted: number; availabilityChanged: number; linksChanged: number } {
  ensureUserStubWith(tx, userId, storeId)
  let applied = 0
  let deleted = 0
  let availabilityChanged = 0
  const remoteIds = new Set(remote.products.map(p => p.productId))

  for (const p of remote.products) {
    if (!applyRemoteIdentity(tx, p, now)) continue
    applyRemotePrice(tx, p.productId, storeId, p.price, userId, now)
    applied += 1
    if (p.available !== undefined && applyRemoteAvailability(tx, p.productId, storeId, p.available)) {
      availabilityChanged += 1
    }
  }

  const linksChanged = applyCutLinks(tx, remote.products)

  for (const id of remote.deletedProductIds) {
    if (remoteIds.has(id)) continue
    if (retireRemoteDeletion(tx, id, now)) deleted += 1
  }

  if (remote.auditEvents) mergeRemoteAuditEvents(tx, storeId, remote.auditEvents)
  return { applied, deleted, availabilityChanged, linksChanged }
}

async function readRemoteCatalog(licenseKey: string, storeId: string): Promise<RemoteCatalog | null> {
  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const catalogRef = doc(firestore, 'licenses', licenseKey, 'catalog', storeId)
  const snap = await getDoc(catalogRef)
  if (!snap.exists()) return null
  return parseRemoteCatalogData(snap.data())
}

/**
 * Aplica el snapshot remoto completo (restore / PC sin catálogo local).
 */
export async function pullCatalogFromFirestore(licenseKey: string, storeId: string): Promise<void> {
  if (!isFirebaseAvailable()) {
    log.info('[catalogSync] Firebase no disponible — pull omitido')
    return
  }

  const session = getActiveSession()
  if (!session) {
    log.warn('[catalogSync] Sin sesión activa — pull omitido')
    return
  }

  try {
    const remote = await readRemoteCatalog(licenseKey, storeId)
    if (!remote || remote.products.length === 0) {
      log.info('[catalogSync] Catálogo aún no publicado o vacío', { storeId })
      return
    }

    const db = getDb()
    const now = new Date().toISOString()
    const userId = session.userId

    db.transaction(tx => {
      const t = tx as unknown as DbTx
      if (remote.restoredAt) {
        applySnapshotForced(t, storeId, remote, userId, now)
        return
      }
      const skipPrice = (remote.priceHistory?.length ?? 0) > 0
      for (const p of remote.products) {
        applyRemoteProduct(t, p, storeId, userId, now, { skipPrice })
      }
      if (remote.auditEvents) mergeRemoteAuditEvents(t, storeId, remote.auditEvents)
      if (remote.priceHistory) mergeRemotePriceHistory(t, storeId, remote.priceHistory)
      if (skipPrice) {
        for (const p of remote.products) {
          if (needsRemoteItemPrice(t, p.productId, storeId, p.price)) {
            try {
              applyRemotePrice(t, p.productId, storeId, p.price, userId, now)
            } catch (err) {
              log.warn('[catalogSync] Precio vigente de respaldo omitido', { productId: p.productId, storeId, err })
            }
          }
        }
      }
      applyCutLinks(t, remote.products)
    })

    log.info('[catalogSync] Catálogo sincronizado desde Firestore', {
      storeId,
      count: remote.products.length,
    })
  } catch (err) {
    log.error('[catalogSync] Error al sincronizar catálogo', err)
  }
}

function mergeRemoteIntoLocal(
  storeId: string,
  remote: RemoteCatalog,
  userId: string,
): { applied: number; keptLocal: number; deleted: number; availabilityChanged: number; linksChanged: number } {
  const db = getDb()
  const now = new Date().toISOString()
  const remoteIds = new Set(remote.products.map(p => p.productId))
  let applied = 0
  let keptLocal = 0
  let deleted = 0
  let availabilityChanged = 0
  let linksChanged = 0

  if (remote.restoredAt) {
    db.transaction(tx => {
      const stats = applySnapshotForced(tx as unknown as DbTx, storeId, remote, userId, now)
      applied = stats.applied
      deleted = stats.deleted
      availabilityChanged = stats.availabilityChanged
      linksChanged = stats.linksChanged
    })
    return { applied, keptLocal: 0, deleted, availabilityChanged, linksChanged }
  }

  const skipPrice = (remote.priceHistory?.length ?? 0) > 0

  db.transaction(tx => {
    const t = tx as unknown as DbTx
    for (const p of remote.products) {
      const local = t
        .select({ active: products.active })
        .from(products)
        .where(eq(products.id, p.productId))
        .get()
      if (local && !local.active) {
        keptLocal += 1
        continue
      }

      if (!local) {
        applyRemoteProduct(t, p, storeId, userId, now, { skipPrice })
        applied += 1
        continue
      }

      const localIdTs = localIdentityTs(t, p.productId)
      const remoteIdTs = p.updatedAt ?? ''
      const identityFromRemote =
        !isBatchStamp(p, remote)
        && remoteIdTs !== ''
        && localIdTs != null
        && remoteIdTs > localIdTs

      const localPTs = localPriceTs(t, p.productId, storeId)
      const remotePTs = p.priceUpdatedAt ?? (isBatchStamp(p, remote) ? '' : (p.updatedAt ?? ''))
      const priceFromRemote = localPTs == null
        || (remotePTs !== '' && remotePTs > localPTs)
        || localListPriceDiffers(t, p.productId, storeId, p.price)

      if (identityFromRemote) {
        if (!applyRemoteIdentity(t, p, now)) {
          keptLocal += 1
          continue
        }
      } else fillMissingPackFromRemote(t, p)
      if (!skipPrice && priceFromRemote) applyRemotePrice(t, p.productId, storeId, p.price, userId, now)
      if (p.available !== undefined && applyRemoteAvailability(t, p.productId, storeId, p.available)) {
        availabilityChanged += 1
      }

      if (identityFromRemote || (!skipPrice && priceFromRemote)) applied += 1
      else keptLocal += 1
    }

    for (const id of remote.deletedProductIds) {
      if (remoteIds.has(id)) continue
      if (retireRemoteDeletion(t, id, now)) deleted += 1
    }

    if (remote.auditEvents) mergeRemoteAuditEvents(t, storeId, remote.auditEvents)
    if (remote.priceHistory && mergeRemotePriceHistory(t, storeId, remote.priceHistory)) {
      applied += 1
    }
    if (skipPrice) {
      for (const p of remote.products) {
        if (needsRemoteItemPrice(t, p.productId, storeId, p.price)) {
          try {
            applyRemotePrice(t, p.productId, storeId, p.price, userId, now)
          } catch (err) {
            log.warn('[catalogSync] Precio vigente de respaldo omitido', { productId: p.productId, storeId, err })
          }
        }
      }
    }
    linksChanged = applyCutLinks(t, remote.products)
  })

  return { applied, keptLocal, deleted, availabilityChanged, linksChanged }
}

/** Productos locales con precio vigente que el snapshot no trae y no marca como baja. */
function hasLocalOnlyPricedProducts(storeId: string, remote: RemoteCatalog): boolean {
  const remoteIds = new Set(remote.products.map(p => p.productId))
  const deleted = new Set(remote.deletedProductIds)
  const db = getDb()
  const priced = db
    .select({ productId: productPrices.productId })
    .from(productPrices)
    .where(and(eq(productPrices.storeId, storeId), isNull(productPrices.validTo)))
    .all()

  for (const row of priced) {
    if (remoteIds.has(row.productId) || deleted.has(row.productId)) continue
    const prod = db
      .select({ id: products.id, active: products.active })
      .from(products)
      .where(eq(products.id, row.productId))
      .get()
    if (prod?.active) return true
  }
  return false
}

interface CatalogDocSnap {
  exists: () => boolean
  data: () => unknown
}

async function applyLiveCatalogSnapshot(
  licenseKey: string,
  storeId: string,
  snap: CatalogDocSnap,
): Promise<void> {
  const session = getActiveSession()
  if (!session) {
    log.warn('[catalogSync] Sin sesión — snapshot de catálogo omitido', { storeId })
    return
  }

  const remote = snap.exists()
    ? parseRemoteCatalogData(snap.data())
    : { products: [], updatedAt: null, deletedProductIds: [], auditEvents: null, priceHistory: null, restoredAt: null }

  const stats = mergeRemoteIntoLocal(storeId, remote, session.userId)
  const incomplete = hasLocalOnlyPricedProducts(storeId, remote)

  // Anti-loop: republicar SOLO si el snapshot no trae altas locales (union incompleto).
  // Un eco de nuestra propia publicación ya es el union → applied/deleted 0 y no incompleto.
  if (incomplete) {
    log.info('[catalogSync] Snapshot incompleto — republicar union', { storeId, ...stats })
    await publishCatalog(licenseKey, storeId, { archive: false })
  } else {
    log.info('[catalogSync] Snapshot aplicado sin republicar', { storeId, ...stats, remoteCount: remote.products.length })
  }

  if (stats.applied > 0 || stats.deleted > 0 || stats.availabilityChanged > 0 || stats.linksChanged > 0) {
    notifyRenderer(IPC.CATALOG_SYNC_UPDATED, { storeId })
  }
}

/**
 * Sincroniza el catálogo de un local: merge por producto y republica el union.
 *
 * - SQLite vacío → baja el snapshot remoto.
 * - Firestore ausente y hay catálogo local → publica.
 * - Ambos existen → une altas, respeta el ítem más nuevo, aplica bajas, republica.
 */
export async function syncCatalogWithFirestore(licenseKey: string, storeId: string): Promise<void> {
  if (!isFirebaseAvailable()) {
    log.info('[catalogSync] Firebase no disponible — sync omitido')
    return
  }

  const session = getActiveSession()
  if (!session) {
    log.warn('[catalogSync] Sin sesión activa — sync omitido')
    return
  }

  const hasLocal = hasPricedLocalCatalog(storeId)

  let remote: RemoteCatalog | null = null
  try {
    remote = await readRemoteCatalog(licenseKey, storeId)
  } catch (err) {
    log.warn('[catalogSync] No se pudo leer catálogo remoto', { storeId, err })
  }

  if (!hasLocal) {
    log.info('[catalogSync] Sin catálogo local — pull', { storeId })
    await pullCatalogFromFirestore(licenseKey, storeId)
    return
  }

  if (!remote) {
    log.info('[catalogSync] Firestore ausente — publish', { storeId })
    await publishCatalog(licenseKey, storeId, { archive: false })
    return
  }

  const stats = mergeRemoteIntoLocal(storeId, remote, session.userId)
  log.info('[catalogSync] Merge catálogo', { storeId, ...stats, remoteCount: remote.products.length })

  const local = buildPublishedCatalog(storeId)
  const localDeleted = unionDeletedProductIds(local.deletedProductIds, remote.deletedProductIds)
  const localFp = catalogContentFingerprint(local.products, localDeleted)
  const remoteFp = catalogContentFingerprint(remote.products, remote.deletedProductIds)
  if (localFp === remoteFp) {
    log.info('[catalogSync] Catálogo igual al remoto — no se publica (login/↺ no genera versión)', { storeId })
    return
  }
  await publishCatalog(licenseKey, storeId, { archive: false })
}

/**
 * Sincroniza el catálogo de todos los locales activos.
 * Lo usa el admin al loguear o refrescar (no tiene un único storeId de trabajo).
 */
export async function syncAllStoreCatalogs(licenseKey: string): Promise<void> {
  if (!isFirebaseAvailable()) return

  const db = getDb()
  const rows = db
    .select({ id: stores.id })
    .from(stores)
    .where(isNull(stores.archivedAt))
    .all()

  for (const row of rows) {
    try {
      await syncCatalogWithFirestore(licenseKey, row.id)
    } catch (err) {
      log.error('[catalogSync] Sync de un local falló — se continúa con el resto', { storeId: row.id, err })
    }
  }
}

// ---------------------------------------------------------------------------
// Listener en vivo (BLOQUE I-A) — 1 doc por local, no 1 por producto
// ---------------------------------------------------------------------------

const catalogUnsubs: Unsubscribe[] = []
let catalogListenerTenant: string | null = null
let catalogListenerStoreKey = ''

function catalogStoreKey(ids: string[]): string {
  return [...ids].sort().join(',')
}

function resolveCatalogListenerStoreIds(): string[] {
  const session = getActiveSession()
  if (session?.role === 'cashier' && session.storeId) {
    return [session.storeId]
  }
  const db = getDb()
  return db
    .select({ id: stores.id })
    .from(stores)
    .where(isNull(stores.archivedAt))
    .all()
    .map(r => r.id)
}

/**
 * onSnapshot de `licenses/{tenant}/catalog/{storeId}`.
 * Cajera: el local de sesión. Admin o sin store: todos los locales activos.
 * Idempotente: mismo tenant + mismos locales → no duplica.
 */
export function startCatalogSyncListener(tenantId: string): void {
  if (!isFirebaseAvailable()) {
    log.info('[catalogSync] Firebase no disponible — listener de catálogo omitido')
    return
  }

  const storeIds = resolveCatalogListenerStoreIds()
  const storeKey = catalogStoreKey(storeIds)
  if (catalogUnsubs.length > 0 && catalogListenerTenant === tenantId && catalogListenerStoreKey === storeKey) {
    log.info('[catalogSync] Listener de catálogo ya activo — omitido')
    return
  }

  stopCatalogSyncListener()

  if (storeIds.length === 0) {
    log.info('[catalogSync] Sin locales para listener de catálogo')
    return
  }

  try {
    const app = getFirebaseApp()
    const firestore = getFirestore(app)

    for (const storeId of storeIds) {
      const catalogRef = doc(firestore, 'licenses', tenantId, 'catalog', storeId)
      const unsub = onSnapshot(
        catalogRef,
        snapshot => applyLiveCatalogSnapshot(tenantId, storeId, snapshot).catch(err => {
          log.error('[catalogSync] Error aplicando snapshot de catálogo', { storeId, err })
        }),
        err => {
          log.error('[catalogSync] Error en listener de catálogo', { storeId, err })
        },
      )
      catalogUnsubs.push(unsub)
    }

    catalogListenerTenant = tenantId
    catalogListenerStoreKey = storeKey
    log.info('[catalogSync] Listener de catálogo iniciado', { tenantId, storeIds })
  } catch (err) {
    stopCatalogSyncListener()
    log.error('[catalogSync] No se pudo iniciar el listener de catálogo', err)
  }
}

export function stopCatalogSyncListener(): void {
  for (const unsub of catalogUnsubs) {
    try {
      unsub()
    } catch (err) {
      log.warn('[catalogSync] Error al detener listener de catálogo', err)
    }
  }
  catalogUnsubs.length = 0
  catalogListenerTenant = null
  catalogListenerStoreKey = ''
  log.info('[catalogSync] Listener de catálogo detenido')
}

/** Sync one-shot existente + arranque del listener. */
export async function ensureCatalogSynced(tenantId: string, storeId?: string): Promise<void> {
  if (storeId) await syncCatalogWithFirestore(tenantId, storeId)
  else await syncAllStoreCatalogs(tenantId)
  startCatalogSyncListener(tenantId)
}
