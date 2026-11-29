/**
 * Último costo de compra por proveedor. Colección chica (1 doc por proveedor).
 * Path: licenses/{tenantId}/providerPurchasePrices/{providerId}
 */
import { getFirestore, doc, setDoc, getDoc } from 'firebase/firestore'
import log from 'electron-log'
import { and, eq, isNull } from 'drizzle-orm'
import { getDb } from '../db/client'
import { providerPurchasePrices } from '../db/schema'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import {
  coerceMerchCostUnit,
  coerceMerchWeighMode,
  roundPurchaseUnitCost,
  type MerchCostUnit,
  type MerchWeighMode,
} from '@carniceria/shared'

export interface PurchasePriceRow {
  providerId: string
  productKey: string
  name: string
  costUnit: MerchCostUnit
  unitCost: number
  packContents: number | null
  weighMode: MerchWeighMode | null
  notForSale: boolean
  updatedAt: string
}

function packContentsOf(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return null
  return value
}

export async function pullProviderPurchasePrices(
  tenantId: string,
  providerId: string,
): Promise<void> {
  if (!isFirebaseAvailable()) return
  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const snap = await getDoc(doc(firestore, 'licenses', tenantId, 'providerPurchasePrices', providerId))
  if (!snap.exists()) return
  const data = snap.data() as { items?: unknown }
  if (!data.items || typeof data.items !== 'object') return
  const db = getDb()
  const now = new Date().toISOString()
  const items = data.items as Record<string, unknown>
  for (const [productKey, raw] of Object.entries(items)) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as Record<string, unknown>
    const costUnit = coerceMerchCostUnit(row['costUnit'])
    const rawCost = row['unitCost']
    const unitCost = typeof rawCost === 'number' ? roundPurchaseUnitCost(rawCost) : Number.NaN
    const name = typeof row['name'] === 'string' ? row['name'].trim() : ''
    if (!costUnit || !Number.isFinite(unitCost) || unitCost < 0 || !name) continue
    const packContents = packContentsOf(row['packContents'])
    const weighMode = coerceMerchWeighMode(row['weighMode'])
    const notForSale = row['notForSale'] === true
    const updatedAt = typeof row['updatedAt'] === 'string' ? row['updatedAt'] : now
    const existing = db.select().from(providerPurchasePrices).where(and(
      eq(providerPurchasePrices.providerId, providerId),
      eq(providerPurchasePrices.productKey, productKey),
    )).get()
    if (existing && existing.syncedAt == null) continue
    db.insert(providerPurchasePrices).values({
      providerId,
      productKey,
      name: name.slice(0, 80),
      costUnit,
      unitCost,
      packContents,
      weighMode,
      notForSale,
      updatedAt,
      syncedAt: now,
    }).onConflictDoUpdate({
      target: [providerPurchasePrices.providerId, providerPurchasePrices.productKey],
      set: { name: name.slice(0, 80), costUnit, unitCost, packContents, weighMode, notForSale, updatedAt, syncedAt: now },
    }).run()
  }
}

export async function pushUnsyncedProviderPurchasePrices(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return
  const db = getDb()
  const pending = db.select().from(providerPurchasePrices).where(isNull(providerPurchasePrices.syncedAt)).all()
  if (pending.length === 0) return
  const byProvider = new Map<string, typeof pending>()
  for (const row of pending) {
    const list = byProvider.get(row.providerId) ?? []
    list.push(row)
    byProvider.set(row.providerId, list)
  }
  const app = getFirebaseApp()
  const firestore = getFirestore(app)
  const now = new Date().toISOString()
  for (const [providerId, rows] of byProvider) {
    try {
      const all = db.select().from(providerPurchasePrices).where(eq(providerPurchasePrices.providerId, providerId)).all()
      const items: Record<string, {
        name: string
        costUnit: string
        unitCost: number
        packContents: number | null
        weighMode: string | null
        notForSale: boolean
        updatedAt: string
      }> = {}
      for (const row of all) {
        items[row.productKey] = {
          name: row.name,
          costUnit: row.costUnit,
          unitCost: row.unitCost,
          packContents: row.packContents,
          weighMode: row.weighMode,
          notForSale: row.notForSale,
          updatedAt: row.updatedAt,
        }
      }
      await setDoc(doc(firestore, 'licenses', tenantId, 'providerPurchasePrices', providerId), {
        providerId,
        items,
        updatedAt: now,
      }, { merge: true })
      for (const row of rows) {
        db.update(providerPurchasePrices)
          .set({ syncedAt: now })
          .where(and(
            eq(providerPurchasePrices.providerId, providerId),
            eq(providerPurchasePrices.productKey, row.productKey),
          ))
          .run()
      }
    } catch (err) {
      log.error('[purchasePriceSync] Error al pushear costos', { providerId, err })
    }
  }
}

export function localPurchasePrices(providerId: string): PurchasePriceRow[] {
  const db = getDb()
  return db.select().from(providerPurchasePrices)
    .where(eq(providerPurchasePrices.providerId, providerId))
    .all()
    .map(r => ({
      providerId: r.providerId,
      productKey: r.productKey,
      name: r.name,
      costUnit: r.costUnit,
      unitCost: r.unitCost,
      packContents: r.packContents,
      weighMode: coerceMerchWeighMode(r.weighMode),
      notForSale: r.notForSale,
      updatedAt: r.updatedAt,
    }))
}

export function applyPurchasePrices(
  tx: Pick<ReturnType<typeof getDb>, 'insert' | 'select'>,
  opts: {
    providerId: string
    lines: Array<{
      productKey: string
      name: string
      costUnit: MerchCostUnit | null
      unitCost: number
      packContents?: number | null
      weighMode?: MerchWeighMode | null
      /** «No se vende»: la próxima visita lo ofrece así, sin pasar por el catálogo. */
      notForSale?: boolean
    }>
    acceptPriceUpdates: boolean
    now: string
  },
): void {
  for (const line of opts.lines) {
    const unitCost = roundPurchaseUnitCost(line.unitCost)
    if (!line.costUnit || !Number.isFinite(unitCost) || unitCost <= 0) continue
    const existing = tx.select().from(providerPurchasePrices).where(and(
      eq(providerPurchasePrices.providerId, opts.providerId),
      eq(providerPurchasePrices.productKey, line.productKey),
    )).get()
    const packContents = line.packContents != null && line.packContents > 0 ? Math.round(line.packContents) : null
    const weighMode = coerceMerchWeighMode(line.weighMode)
    const notForSale = line.notForSale === true
    const previous = existing ? roundPurchaseUnitCost(existing.unitCost) : null
    const shapeChanged = existing != null && (
      existing.costUnit !== line.costUnit
      || (existing.packContents ?? null) !== packContents
      || coerceMerchWeighMode(existing.weighMode) !== weighMode
    )
    const priceChanged = previous != null && previous !== unitCost
    if (existing && (priceChanged || shapeChanged) && !opts.acceptPriceUpdates) continue
    tx.insert(providerPurchasePrices).values({
      providerId: opts.providerId,
      productKey: line.productKey,
      name: line.name.slice(0, 80),
      costUnit: line.costUnit,
      unitCost,
      packContents,
      weighMode,
      notForSale,
      updatedAt: opts.now,
      syncedAt: null,
    }).onConflictDoUpdate({
      target: [providerPurchasePrices.providerId, providerPurchasePrices.productKey],
      set: {
        name: line.name.slice(0, 80),
        costUnit: line.costUnit,
        unitCost,
        packContents,
        weighMode,
        notForSale,
        updatedAt: opts.now,
        syncedAt: null,
      },
    }).run()
  }
}
