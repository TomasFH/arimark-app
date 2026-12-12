/**
 * Correcciones de turnos cerrados en el Resumen.
 *
 * La ficha sellada no cambia. Cada corrección guarda cuánto movió en la plata, y
 * acá se suma encima de la ficha. Solo las hechas después de sellarla: las de
 * antes ya están adentro (por ejemplo, una ficha completada después desde la nube).
 *
 * Lecturas: un turno se corrige hasta el domingo de la semana siguiente. Mientras
 * tanto, cada vez que se mira una semana se piden sus correcciones (una consulta
 * cada 30 turnos). Pasado ese plazo, se piden una última vez y quedan guardadas.
 */
import { and, eq, inArray } from 'drizzle-orm'
import log from 'electron-log'
import {
  addShiftMoneyDelta,
  applyShiftMoneyDelta,
  emptyShiftMoneyDelta,
  mondayWeekContaining,
  parseShiftMoneyDelta,
  type SummaryShiftCard,
} from '@carniceria/shared'
import { getDb } from '../db/client'
import { revisionWeekPulls, shiftRevisions } from '../db/schema'
import { fillMissingRevisionDeltas } from '../db/revisionMoneyDelta'
import { getBusinessConfig } from '../businessConfig'
import { isFirebaseAvailable } from '../licensing/firebase'
import { pullShiftRevisionsForShifts } from '../licensing/shiftRevisionSync'

type AppDb = ReturnType<typeof getDb>

const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** Desde cuándo ya no se puede corregir ningún turno de la semana: fin de la semana siguiente. */
export function correctionsFinalAt(weekEndIso: string): string {
  return new Date(new Date(weekEndIso).getTime() + WEEK_MS).toISOString()
}

function weekIsFinal(db: AppDb, storeId: string, weekStartIso: string, finalAt: string): boolean {
  const row = db.select({ pulledAt: revisionWeekPulls.pulledAt }).from(revisionWeekPulls).where(and(
    eq(revisionWeekPulls.storeId, storeId),
    eq(revisionWeekPulls.weekStartIso, weekStartIso),
  )).get()
  return typeof row?.pulledAt === 'string' && row.pulledAt >= finalAt
}

function markWeek(db: AppDb, storeId: string, weekStartIso: string, pulledAt: string): void {
  db.insert(revisionWeekPulls).values({ storeId, weekStartIso, pulledAt }).onConflictDoUpdate({
    target: [revisionWeekPulls.storeId, revisionWeekPulls.weekStartIso],
    set: { pulledAt },
  }).run()
}

/** Turnos cuya ficha sellada se muestra: solo a esos se les suman correcciones. */
function sealedCards(cards: SummaryShiftCard[]): SummaryShiftCard[] {
  return cards.filter(card => !card.live && card.closedAt != null && card.moneySnapshottedAt != null)
}

/** Trae de la nube las correcciones de las semanas que todavía pueden cambiar. */
async function pullOpenWeeks(db: AppDb, storeId: string, cards: SummaryShiftCard[], now: Date): Promise<void> {
  if (!isFirebaseAvailable()) return
  const byWeek = new Map<string, { endIso: string; ids: string[] }>()
  for (const card of cards) {
    const week = mondayWeekContaining(card.startedAt)
    const entry = byWeek.get(week.startIso) ?? { endIso: week.endIso, ids: [] }
    entry.ids.push(card.id)
    byWeek.set(week.startIso, entry)
  }
  const nowIso = now.toISOString()
  const tenant = getBusinessConfig().tenant_id
  for (const [weekStartIso, week] of byWeek) {
    if (weekIsFinal(db, storeId, weekStartIso, correctionsFinalAt(week.endIso))) continue
    try {
      await pullShiftRevisionsForShifts(tenant, week.ids)
      markWeek(db, storeId, weekStartIso, nowIso)
    } catch (err) {
      log.warn('[summary] No se pudieron bajar las correcciones de la semana', { storeId, weekStartIso, err })
    }
  }
}

/**
 * Las fichas con sus correcciones sumadas. `unknownMethodTotal` queda con lo
 * cargado «sin saber el medio»; `uncountedCorrections`, con las que no traen
 * el dato (una visita corregida con una versión anterior).
 */
export async function applySummaryCorrections(
  db: AppDb,
  storeId: string,
  cards: SummaryShiftCard[],
  now: Date,
): Promise<SummaryShiftCard[]> {
  const sealed = sealedCards(cards)
  if (sealed.length === 0) return cards
  await pullOpenWeeks(db, storeId, sealed, now)

  const ids = sealed.map(card => card.id)
  try {
    fillMissingRevisionDeltas(db, ids)
  } catch (err) {
    log.warn('[summary] No se pudieron completar correcciones viejas', err)
  }
  const rows = db.select({
    shiftId: shiftRevisions.shiftId,
    createdAt: shiftRevisions.createdAt,
    moneyDeltaJson: shiftRevisions.moneyDeltaJson,
  }).from(shiftRevisions).where(inArray(shiftRevisions.shiftId, ids)).all()

  const sealedAt = new Map(sealed.map(card => [card.id, card.moneySnapshottedAt!]))
  const sums = new Map<string, { delta: ReturnType<typeof emptyShiftMoneyDelta>; uncounted: number }>()
  for (const row of rows) {
    const at = sealedAt.get(row.shiftId)
    if (!at || row.createdAt <= at) continue
    const entry = sums.get(row.shiftId) ?? { delta: emptyShiftMoneyDelta(), uncounted: 0 }
    const delta = parseShiftMoneyDelta(row.moneyDeltaJson)
    if (delta) addShiftMoneyDelta(entry.delta, delta)
    else entry.uncounted += 1
    sums.set(row.shiftId, entry)
  }
  if (sums.size === 0) return cards
  return cards.map(card => {
    const entry = sums.get(card.id)
    if (!entry) return card
    return { ...applyShiftMoneyDelta(card, entry.delta), uncountedCorrections: entry.uncounted }
  })
}
