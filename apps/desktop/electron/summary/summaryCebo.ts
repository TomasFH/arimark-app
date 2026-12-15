/**
 * Sebo y huesos de un local en un rango, para el Resumen de los jefes.
 * Baja de la nube cada semana una sola vez después de terminada; la en curso, siempre.
 */
import { and, eq, gte, lt, sql } from 'drizzle-orm'
import log from 'electron-log'
import { mondayWeeksInRange } from '@carniceria/shared'
import { getDb } from '../db/client'
import { ceboEntries } from '../db/schema'
import { isFirebaseAvailable } from '../licensing/firebase'
import { getBusinessConfig } from '../businessConfig'
import { pullCeboForStoreWeek } from '../licensing/ceboSync'
import { ceboWeekIsMarked, markCeboWeek } from './summaryWeekCache'

type AppDb = ReturnType<typeof getDb>

export interface SummaryCeboTotals {
  seboKg: number
  bonesKg: number
}

function roundKg(kg: number): number {
  return Math.round(kg * 1000) / 1000
}

async function pullMissingWeeks(
  db: AppDb,
  storeId: string,
  startIso: string,
  endIso: string,
  now: Date,
): Promise<void> {
  if (!isFirebaseAvailable()) return
  const nowIso = now.toISOString()
  const tenant = getBusinessConfig().tenant_id
  for (const week of mondayWeeksInRange(startIso, endIso)) {
    if (week.startIso > nowIso) continue
    const ended = week.endIso <= nowIso
    if (ended && ceboWeekIsMarked(db, storeId, week.startIso, week.endIso)) continue
    try {
      await pullCeboForStoreWeek(tenant, storeId, week.startIso, week.endIso)
      markCeboWeek(db, storeId, week.startIso, nowIso)
    } catch (err) {
      log.warn('[summary] No se pudo bajar el sebo de la semana', { storeId, week: week.startYmd, err })
    }
  }
}

export async function loadSummaryCebo(
  db: AppDb,
  storeId: string,
  startIso: string,
  endIso: string,
  now: Date,
): Promise<SummaryCeboTotals> {
  await pullMissingWeeks(db, storeId, startIso, endIso, now)
  const row = db.select({
    seboKg: sql<number>`coalesce(sum(${ceboEntries.quantityKg}), 0)`,
    bonesKg: sql<number>`coalesce(sum(${ceboEntries.bonesKg}), 0)`,
  }).from(ceboEntries).where(and(
    eq(ceboEntries.storeId, storeId),
    gte(ceboEntries.createdAt, startIso),
    lt(ceboEntries.createdAt, endIso),
  )).get()
  return {
    seboKg: roundKg(Number(row?.seboKg ?? 0)),
    bonesKg: roundKg(Number(row?.bonesKg ?? 0)),
  }
}
