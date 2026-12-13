/**
 * Margen de la caja: hasta cuántos pesos un faltante o sobrante «dio bien».
 *
 * Es uno solo para todos los locales, pero se guarda en la ficha de cada local
 * (así viaja con los locales, que todas las PCs ya leen: sin lecturas nuevas
 * ni reglas nuevas). Vale el cambio más nuevo.
 */
import { and, isNotNull, ne, or, isNull, desc } from 'drizzle-orm'
import { DEFAULT_CASH_MARGIN, normalizeCashMargin } from '@carniceria/shared'
import type { getDb } from './client'
import { stores } from './schema'
import { STORE_SYNC_BOOTSTRAP, STORE_SYNC_UNARCHIVE } from '../licensing/storeSyncMarkers'

type AppDb = ReturnType<typeof getDb>

export interface CashMarginInfo {
  margin: number
  /** Null = nunca se cambió (es el de fábrica). */
  updatedAt: string | null
  updatedBy: string | null
}

export function currentCashMarginInfo(db: AppDb): CashMarginInfo {
  const row = db.select({
    cashMargin: stores.cashMargin,
    updatedAt: stores.cashMarginUpdatedAt,
    updatedBy: stores.cashMarginUpdatedBy,
  }).from(stores)
    .where(isNotNull(stores.cashMarginUpdatedAt))
    .orderBy(desc(stores.cashMarginUpdatedAt))
    .limit(1)
    .get()
  if (!row) return { margin: DEFAULT_CASH_MARGIN, updatedAt: null, updatedBy: null }
  return {
    margin: normalizeCashMargin(row.cashMargin),
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  }
}

/** Nunca traba un cierre: si no se puede leer, vale el de fábrica. */
export function currentCashMargin(db: AppDb): number {
  try {
    return currentCashMarginInfo(db).margin
  } catch {
    return DEFAULT_CASH_MARGIN
  }
}

/**
 * Pone el margen en todos los locales y los deja para subir. El relleno de
 * arranque de un local guarda el margen pero no se marca para subir:
 * subirlo publicaría un local que no existe. Si después se publica, lleva el margen.
 */
export function setCashMargin(db: AppDb, margin: number, actorName: string, now: string): void {
  const value = normalizeCashMargin(margin)
  const notBootstrap = or(isNull(stores.syncedAt), ne(stores.syncedAt, STORE_SYNC_BOOTSTRAP))
  db.transaction(tx => {
    tx.update(stores).set({
      cashMargin: value,
      cashMarginUpdatedAt: now,
      cashMarginUpdatedBy: actorName,
      cashMarginPending: true,
    }).run()
    // Se suben en el próximo envío de locales; una restauración pendiente conserva su marca.
    tx.update(stores).set({ syncedAt: null }).where(and(
      notBootstrap,
      or(isNull(stores.syncedAt), ne(stores.syncedAt, STORE_SYNC_UNARCHIVE)),
    )).run()
  })
}
