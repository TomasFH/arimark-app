/**
 * Semanas de resumen ya guardadas en esta PC.
 * La semana en curso no se marca. Corregir un cierre borra solo la marca de esa semana.
 * Una marca vale solo si se bajó cuando la semana ya había terminado: una semana
 * marcada antes de tiempo (en curso o futura) se vuelve a pedir una vez.
 */
import { and, eq, gte, lt } from 'drizzle-orm'
import { mondayWeekContaining, soldHoursJson, type SummaryShiftCard } from '@carniceria/shared'
import { getDb } from '../db/client'
import { ceboWeekPulls, merchWeekPulls, summaryShiftCache, summaryWeekPulls } from '../db/schema'
import type { RemoteSummaryShift } from '../licensing/summaryRemote'

type AppDb = ReturnType<typeof getDb>

/** La bajada se hizo con la semana ya terminada: lo guardado está completo. */
export function pulledAfterWeekEnd(pulledAt: string | null | undefined, weekEndIso: string): boolean {
  return typeof pulledAt === 'string' && pulledAt >= weekEndIso
}

export function summaryWeekIsMarked(db: AppDb, storeId: string, weekStartIso: string, weekEndIso: string): boolean {
  const row = db.select({ pulledAt: summaryWeekPulls.pulledAt }).from(summaryWeekPulls).where(and(
    eq(summaryWeekPulls.storeId, storeId),
    eq(summaryWeekPulls.weekStartIso, weekStartIso),
  )).get()
  return pulledAfterWeekEnd(row?.pulledAt, weekEndIso)
}

/** Igual que la de arriba, para la mercadería de la semana. */
export function merchWeekIsMarked(db: AppDb, storeId: string, weekStartIso: string, weekEndIso: string): boolean {
  const row = db.select({ pulledAt: merchWeekPulls.pulledAt }).from(merchWeekPulls).where(and(
    eq(merchWeekPulls.storeId, storeId),
    eq(merchWeekPulls.weekStartIso, weekStartIso),
  )).get()
  return pulledAfterWeekEnd(row?.pulledAt, weekEndIso)
}

/** Igual, para el sebo y los huesos de la semana. */
export function ceboWeekIsMarked(db: AppDb, storeId: string, weekStartIso: string, weekEndIso: string): boolean {
  const row = db.select({ pulledAt: ceboWeekPulls.pulledAt }).from(ceboWeekPulls).where(and(
    eq(ceboWeekPulls.storeId, storeId),
    eq(ceboWeekPulls.weekStartIso, weekStartIso),
  )).get()
  return pulledAfterWeekEnd(row?.pulledAt, weekEndIso)
}

export function markCeboWeek(db: AppDb, storeId: string, weekStartIso: string, pulledAt: string): void {
  db.insert(ceboWeekPulls).values({ storeId, weekStartIso, pulledAt }).onConflictDoUpdate({
    target: [ceboWeekPulls.storeId, ceboWeekPulls.weekStartIso],
    set: { pulledAt },
  }).run()
}

export function readCachedSummaryWeek(
  db: AppDb,
  storeId: string,
  weekStartIso: string,
  weekEndIso: string,
): RemoteSummaryShift[] {
  const rows = db.select().from(summaryShiftCache).where(and(
    eq(summaryShiftCache.storeId, storeId),
    gte(summaryShiftCache.startedAt, weekStartIso),
    lt(summaryShiftCache.startedAt, weekEndIso),
  )).all()
  return rows.map(row => ({
    id: row.id,
    cashierName: row.cashierName,
    shiftType: row.shiftType,
    startedAt: row.startedAt,
    closedAt: row.closedAt,
    openingCash: row.openingCash,
    cashLeft: row.cashLeft,
    deliveredAmount: row.deliveredAmount,
    soldTotal: row.soldTotal,
    cashTotal: row.cashTotal,
    cardWalletTotal: row.cardWalletTotal,
    debtTotal: row.debtTotal,
    expenseTotal: row.expenseTotal,
    contributionTotal: row.contributionTotal,
    walletCashTotal: row.walletCashTotal,
    debitTotal: row.debitTotal,
    walletTotal: row.walletTotal,
    creditTotal: row.creditTotal,
    moneySnapshottedAt: row.moneySnapshottedAt,
    soldHoursJson: row.soldHoursJson,
    providerExpenseTotal: row.providerExpenseTotal,
    sobreAparteTotal: row.sobreAparteTotal,
    providerAccountTotal: row.providerAccountTotal,
    priceChangedSales: row.priceChangedSales,
  }))
}

export function replaceSummaryWeek(
  db: AppDb,
  storeId: string,
  weekStartIso: string,
  weekEndIso: string,
  shifts: RemoteSummaryShift[],
  pulledAt: string,
): void {
  db.transaction(tx => {
    tx.delete(summaryShiftCache).where(and(
      eq(summaryShiftCache.storeId, storeId),
      gte(summaryShiftCache.startedAt, weekStartIso),
      lt(summaryShiftCache.startedAt, weekEndIso),
    )).run()
    for (const shift of shifts) {
      if (shift.startedAt < weekStartIso || shift.startedAt >= weekEndIso) continue
      tx.insert(summaryShiftCache).values({
        id: shift.id,
        storeId,
        cashierName: shift.cashierName,
        shiftType: shift.shiftType,
        startedAt: shift.startedAt,
        closedAt: shift.closedAt,
        openingCash: shift.openingCash,
        cashLeft: shift.cashLeft,
        deliveredAmount: shift.deliveredAmount,
        soldTotal: shift.soldTotal,
        cashTotal: shift.cashTotal,
        cardWalletTotal: shift.cardWalletTotal,
        debtTotal: shift.debtTotal,
        expenseTotal: shift.expenseTotal,
        contributionTotal: shift.contributionTotal,
        walletCashTotal: shift.walletCashTotal,
        debitTotal: shift.debitTotal,
        walletTotal: shift.walletTotal,
        creditTotal: shift.creditTotal,
        moneySnapshottedAt: shift.moneySnapshottedAt,
        soldHoursJson: shift.soldHoursJson,
        providerExpenseTotal: shift.providerExpenseTotal,
        sobreAparteTotal: shift.sobreAparteTotal,
        providerAccountTotal: shift.providerAccountTotal,
        priceChangedSales: shift.priceChangedSales ?? null,
      }).run()
    }
    tx.insert(summaryWeekPulls).values({ storeId, weekStartIso, pulledAt }).onConflictDoUpdate({
      target: [summaryWeekPulls.storeId, summaryWeekPulls.weekStartIso],
      set: { pulledAt },
    }).run()
  })
}

/** Escribe la plata resuelta en una ficha que ya estaba cacheada. */
export function patchCachedSummaryShift(db: AppDb, card: SummaryShiftCard): void {
  if (card.live || card.moneySnapshottedAt == null || card.soldTotal == null) return
  db.update(summaryShiftCache).set({
    cashierName: card.cashierName,
    closedAt: card.closedAt,
    openingCash: card.openingCash,
    cashLeft: card.cashLeft,
    deliveredAmount: card.withdrawn,
    soldTotal: card.soldTotal,
    cashTotal: card.cashTotal,
    cardWalletTotal: card.cardWalletTotal,
    debtTotal: card.debtTotal,
    expenseTotal: card.expenseTotal,
    contributionTotal: card.contributionTotal,
    walletCashTotal: card.walletCashTotal,
    ...(card.paymentSplit
      ? {
        debitTotal: card.paymentSplit.debit,
        walletTotal: card.paymentSplit.wallet,
        creditTotal: card.paymentSplit.credit,
      }
      : {}),
    moneySnapshottedAt: card.moneySnapshottedAt,
    soldHoursJson: soldHoursJson(card.soldHours),
    ...(typeof card.providerExpenseTotal === 'number'
      ? { providerExpenseTotal: card.providerExpenseTotal }
      : {}),
    ...(typeof card.sobreAparteTotal === 'number'
      ? { sobreAparteTotal: card.sobreAparteTotal }
      : {}),
    ...(typeof card.providerAccountTotal === 'number'
      ? { providerAccountTotal: card.providerAccountTotal }
      : {}),
    ...(typeof card.priceChangedSales === 'number'
      ? { priceChangedSales: card.priceChangedSales }
      : {}),
  }).where(eq(summaryShiftCache.id, card.id)).run()
}

/** Saca la marca de la semana de ese turno. Las otras semanas quedan. */
export function invalidateSummaryWeek(db: AppDb, storeId: string, startedAt: string): void {
  const week = mondayWeekContaining(startedAt)
  db.delete(summaryWeekPulls).where(and(
    eq(summaryWeekPulls.storeId, storeId),
    eq(summaryWeekPulls.weekStartIso, week.startIso),
  )).run()
}
