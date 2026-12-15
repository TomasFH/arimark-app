/**
 * Sebo y huesos de un local en un rango, para el Resumen de los jefes.
 * Baja de la nube cada semana una sola vez después de terminada; la en curso, siempre.
 */
import { and, asc, eq, gte, lt } from 'drizzle-orm'
import log from 'electron-log'
import { mondayWeeksInRange } from '@carniceria/shared'
import { getDb } from '../db/client'
import { ceboEntries, salePayments, sales } from '../db/schema'
import { isFirebaseAvailable } from '../licensing/firebase'
import { getBusinessConfig } from '../businessConfig'
import { pullCeboForStoreWeek } from '../licensing/ceboSync'
import { ceboWeekIsMarked, markCeboWeek } from './summaryWeekCache'
import { knownUserNames } from '../lib/sessionAuthor'

type AppDb = ReturnType<typeof getDb>

export interface SummaryCeboEntry {
  id: string
  createdAt: string
  seboKg: number
  bonesKg: number
  notes: string | null
  createdByName: string | null
  /** Solo si el cobro está en esta PC y sigue confirmado. */
  amount: number | null
  paymentMethod: 'cash' | 'debit' | 'wallet' | 'credit' | null
}

export interface SummaryCeboTotals {
  seboKg: number
  bonesKg: number
  entries: SummaryCeboEntry[]
}

function asPaymentMethod(value: string | null): SummaryCeboEntry['paymentMethod'] {
  if (value === 'cash' || value === 'debit' || value === 'wallet' || value === 'credit') return value
  return null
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
  const rows = db.select({
    id: ceboEntries.id,
    createdAt: ceboEntries.createdAt,
    seboKg: ceboEntries.quantityKg,
    bonesKg: ceboEntries.bonesKg,
    notes: ceboEntries.notes,
    createdBy: ceboEntries.createdBy,
    saleStatus: sales.status,
    paymentAmount: salePayments.amount,
    paymentMethod: salePayments.paymentMethod,
  })
    .from(ceboEntries)
    .leftJoin(sales, eq(ceboEntries.saleId, sales.id))
    .leftJoin(salePayments, eq(salePayments.saleId, sales.id))
    .where(and(
      eq(ceboEntries.storeId, storeId),
      gte(ceboEntries.createdAt, startIso),
      lt(ceboEntries.createdAt, endIso),
    ))
    .orderBy(asc(ceboEntries.createdAt))
    .all()
  const names = knownUserNames(db, rows.map(row => row.createdBy))
  const entries: SummaryCeboEntry[] = rows.map(row => {
    const method = row.saleStatus === 'confirmed' ? asPaymentMethod(row.paymentMethod) : null
    return {
      id: row.id,
      createdAt: row.createdAt,
      seboKg: row.seboKg,
      bonesKg: row.bonesKg,
      notes: row.notes,
      createdByName: names.get(row.createdBy) ?? null,
      amount: method != null ? row.paymentAmount : null,
      paymentMethod: method,
    }
  })
  return {
    seboKg: roundKg(entries.reduce((sum, entry) => sum + entry.seboKg, 0)),
    bonesKg: roundKg(entries.reduce((sum, entry) => sum + entry.bonesKg, 0)),
    entries,
  }
}
