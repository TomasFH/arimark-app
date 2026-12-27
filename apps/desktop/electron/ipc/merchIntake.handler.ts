import { ipcMain } from 'electron'
import { z } from 'zod'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { and, asc, desc, eq, gte, inArray, isNull, lt } from 'drizzle-orm'
import { merchWeekIsMarked } from '../summary/summaryWeekCache'
import { IPC } from './channels'
import { getDb } from '../db/client'
import {
  expenses,
  merchandiseIntakeLines,
  merchandiseIntakeRubros,
  merchandiseIntakes,
  merchWeekPulls,
  products,
  providerDebtEvents,
  providers,
  stores,
  users,
  catalogAuditEvents,
} from '../db/schema'
import { getActiveSession } from '../activeSession'
import { getBusinessConfig } from '../businessConfig'
import {
  merchDbLineToSnapshot,
  replaceIntakeLines,
  ensureFactoryMerchRubros,
} from '../licensing/merchIntakeDb'
import {
  pullMerchandiseIntakesForStoreWeek,
  pushUnsyncedMerchandiseIntakes,
} from '../licensing/merchIntakeSync'
import {
  pushUnsyncedMerchandiseIntakeRubros,
} from '../licensing/merchRubroSync'
import {
  applyPurchasePrices,
  localPurchasePrices,
  pullProviderPurchasePrices,
  pushUnsyncedProviderPurchasePrices,
} from '../licensing/merchPurchasePriceSync'
import { pushUnsyncedExpenses } from '../licensing/expenseSync'
import { pushUnsyncedProviders, pushUnsyncedDebtEvents } from '../licensing/providerSync'
import { providerIdFromName, providerNameKey } from './providerUtils'
import { crossStorePaymentFits, expenseCashAmount, splitOldDebtPayments } from './expenseCash'
import { readVisitDebtPhoto } from './merchVisitDebt'
import {
  MERCH_INTAKE_MAX_LINES,
  MERCH_INTAKE_MAX_WEIGHTS,
  MERCH_INTAKE_NAME_MAX,
  MERCH_INTAKE_NOTES_MAX,
  MERCH_INTAKE_QUANTITY_MAX,
  buildMerchWeekBook,
  oldDebtByIntake,
  redactMerchWeekBook,
  lineEntersVisitTotal,
  merchIntakeExpenseConcept,
  merchProductKey,
  merchVisitTotal,
  mondayWeekRange,
  parseMerchVisitFormLines,
  resolveMerchVisitLines,
  visitOldDebtByStore,
  visitOldDebtTotal,
  isAdminPricedPieceLine,
  type MerchIntakeLineSnapshot,
  type MerchVisitFormLine,
  type MerchVisitLineDraft,
  MERCH_VISIT_KINDS,
  PROVIDER_INTAKE_KINDS,
} from '@carniceria/shared'
import { isFirebaseAvailable } from '../licensing/firebase'
import { correctableShift } from './shiftRevision.handler'
import { loadActiveProductIndex } from '../db/activeProducts'
import type { IpcError, IpcResult, MerchandiseIntakeRow, MerchRubroRow, MerchWeekBookResult } from '../../src/types/hw-api'

const listSchema = z.object({
  weekOffset: z.number().int().min(-104).max(0).optional(),
})

const listMerchWeekSchema = z.object({
  weekOffset: z.number().int().min(-104).max(0),
  storeIdFilter: z.string().min(1).max(128),
})

const MERCH_WEEK_STALE_WARNING = 'Puede faltar mercadería cargada en otra caja.'
const MERCH_WEEK_NO_COPY = 'Sin conexión. No hay una copia de esta semana en esta computadora.'

export const visitLineDraftSchema = z.object({
  productId: z.string().min(1).max(64).nullable(),
  name: z.string().min(1).max(MERCH_INTAKE_NAME_MAX),
  catalogUnit: z.enum(['kg', 'unit']).nullable(),
  purchasePackLabel: z.string().max(40).nullable(),
  purchasePackContents: z.number().int().positive().max(MERCH_INTAKE_QUANTITY_MAX).nullable(),
  kg: z.number().positive().max(MERCH_INTAKE_QUANTITY_MAX).nullable(),
  packCount: z.number().int().positive().max(MERCH_INTAKE_QUANTITY_MAX).nullable(),
  count: z.number().int().positive().max(MERCH_INTAKE_QUANTITY_MAX).nullable(),
  weightsKg: z.array(z.number().positive().max(MERCH_INTAKE_QUANTITY_MAX)).max(MERCH_INTAKE_MAX_WEIGHTS),
  unitCost: z.number().finite().nonnegative(),
  costUnit: z.enum(['kg', 'unit', 'pack']).nullable().optional(),
  /** Kilos que trae cada envase (bolsa de 5 kg). */
  packKg: z.number().positive().max(MERCH_INTAKE_QUANTITY_MAX).nullable().optional(),
  weighMode: z.enum(['each', 'total']).nullable().optional(),
  moneyRole: z.enum(['payable', 'informed', 'none']).nullable().optional(),
  deliveryPaid: z.number().int().nonnegative().nullable().optional(),
  notForSale: z.boolean().optional(),
})

const formLineSchema = z.object({
  key: z.string().min(1).max(80),
  productId: z.string().min(1).max(64).nullable(),
  name: z.string().max(MERCH_INTAKE_NAME_MAX),
  catalogUnit: z.enum(['kg', 'unit']).nullable(),
  purchasePackLabel: z.string().max(40).nullable(),
  purchasePackContents: z.number().int().positive().max(MERCH_INTAKE_QUANTITY_MAX).nullable(),
  kgRaw: z.string().max(32),
  packCountRaw: z.string().max(32),
  countRaw: z.string().max(32),
  weightRaws: z.array(z.string().max(32)).max(MERCH_INTAKE_MAX_WEIGHTS),
  unitCostRaw: z.string().max(32),
  deliveryPaidRaw: z.string().max(32).optional(),
  weighPieces: z.boolean(),
  costUnit: z.enum(['kg', 'unit', 'pack']).nullable().optional(),
  weighMode: z.enum(['each', 'total']).nullable().optional(),
  moneyRole: z.enum(['payable', 'informed', 'none']).nullable().optional(),
  notForSale: z.boolean().optional(),
  packKgRaw: z.string().max(32).optional(),
})

const saveDraftSchema = z.object({
  providerId: z.string().min(1).optional(),
  provider: z.string().max(100).transform(s => s.trim()).optional(),
  notes: z.string().max(MERCH_INTAKE_NOTES_MAX).optional(),
  lines: z.array(formLineSchema).max(MERCH_INTAKE_MAX_LINES),
})

const confirmSchema = z.object({
  lines: z.array(visitLineDraftSchema).min(1).max(MERCH_INTAKE_MAX_LINES),
  notes: z.string().max(MERCH_INTAKE_NOTES_MAX).optional(),
  providerId: z.string().min(1).optional(),
  provider: z.string().max(100).transform(s => s.trim()).optional(),
  concept: z.string().max(80).optional(),
  amount: z.number().int().min(0).optional(),
  newDebtAmount: z.number().min(0).optional(),
  paysOldDebt: z.number().min(0).optional(),
  debtStoreId: z.string().min(1).optional(),
  /**
   * Parte de paysOldDebt que se imputa a debtStoreId cuando es otro local.
   * El resto del exceso queda en el local de la sesión.
   */
  crossStorePayment: z.number().min(0).optional(),
  acceptPriceUpdates: z.boolean(),
  visitKind: z.enum(MERCH_VISIT_KINDS).optional(),
  clientRequestId: z.string().uuid().optional(),
  paymentChannel: z.enum(['cash', 'digital']).optional(),
}).refine(crossStorePaymentFits, { message: 'El pago de otro local no puede superar la deuda vieja pagada.' })

const setMediaResPaidSchema = z.object({
  lineId: z.string().uuid(),
  amount: z.number().int().min(0).max(999_999_999).nullable(),
})

const getPricesSchema = z.object({
  providerId: z.string().min(1),
})

const listRubrosSchema = z.object({
  includeArchived: z.boolean().optional(),
})

const createRubroSchema = z.object({
  name: z.string().min(1).max(MERCH_INTAKE_NAME_MAX).transform(s => s.trim()),
  template: z.enum(['pieces_weight', 'packs', 'weight', 'count']),
  packContents: z.number().int().positive().max(MERCH_INTAKE_QUANTITY_MAX).optional(),
  packTareKg: z.number().min(0).max(MERCH_INTAKE_QUANTITY_MAX).optional(),
  packLabel: z.string().max(40).transform(s => s.trim()).optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
})

const updateRubroSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(MERCH_INTAKE_NAME_MAX).transform(s => s.trim()).optional(),
  template: z.enum(['pieces_weight', 'packs', 'weight', 'count']).optional(),
  packContents: z.number().int().positive().max(MERCH_INTAKE_QUANTITY_MAX).nullable().optional(),
  packTareKg: z.number().min(0).max(MERCH_INTAKE_QUANTITY_MAX).nullable().optional(),
  packLabel: z.string().max(40).transform(s => s.trim()).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
})

const rubroIdSchema = z.object({
  id: z.string().min(1).max(64),
})

function canEditMerch(
  role: 'cashier' | 'admin',
  userId: string,
  createdBy: string,
): boolean {
  return role === 'admin' || createdBy === userId
}

/**
 * Deuda anterior pagada en cada gasto de visita, con sus correcciones.
 * Una corrección de la mercadería no es pagar deuda vieja.
 */
function oldDebtPaidByExpense(
  db: ReturnType<typeof getDb>,
  expenseIds: string[],
): Array<{ expenseId: string; amount: number }> {
  if (expenseIds.length === 0) return []
  const rows = db.select({
    expenseId: providerDebtEvents.expenseId,
    type: providerDebtEvents.type,
    amount: providerDebtEvents.amount,
    storeId: providerDebtEvents.storeId,
    correctsIntakeId: providerDebtEvents.correctsIntakeId,
    correctsOldDebt: providerDebtEvents.correctsOldDebt,
  }).from(providerDebtEvents).where(inArray(providerDebtEvents.expenseId, expenseIds)).all()
  const byExpense = new Map<string, typeof rows>()
  for (const row of rows) {
    if (!row.expenseId) continue
    const list = byExpense.get(row.expenseId) ?? []
    list.push(row)
    byExpense.set(row.expenseId, list)
  }
  return [...byExpense.entries()].map(([expenseId, list]) => ({ expenseId, amount: visitOldDebtTotal(list) }))
}

/** Total de la visita al confirmarla, guardado antes de la primera corrección. */
function originalTotalOf(raw: string | null): number | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { total?: unknown }
    return typeof parsed.total === 'number' && Number.isFinite(parsed.total) ? parsed.total : null
  } catch (err) {
    log.warn('[ipc:merch-intake] originalJson de una visita ilegible', err)
    return null
  }
}

/** Renglones de la visita al confirmarla, para mostrarlos tachados. Null si no se pueden leer. */
function originalLinesOf(raw: string | null): MerchIntakeLineSnapshot[] | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { lines?: unknown }
    if (!Array.isArray(parsed.lines)) return null
    const lines = parsed.lines.filter((line): line is MerchIntakeLineSnapshot =>
      typeof line === 'object' && line != null
      && typeof (line as MerchIntakeLineSnapshot).rubroName === 'string'
      && typeof (line as MerchIntakeLineSnapshot).costTotal === 'number')
    return lines.length === parsed.lines.length ? lines : null
  } catch {
    return null
  }
}

function namesById(db: ReturnType<typeof getDb>, ids: string[]): Map<string, string> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (unique.length === 0) return new Map()
  const rows = db.select({ id: users.id, name: users.name }).from(users).all()
    .filter(u => unique.includes(u.id))
  return new Map(rows.map(u => [u.id, u.name]))
}

function saleUnitForLine(line: MerchIntakeLineSnapshot): 'kg' | 'unit' {
  // Un envase anotado con sus kilos (bolsa de 5 kg) es algo que se vende por kilo.
  if (line.costUnit === 'pack' && line.packKg != null) return 'kg'
  if (line.costUnit === 'unit' || line.costUnit === 'pack') return 'unit'
  if (line.costUnit === 'kg' || line.template === 'weight' || line.template === 'pieces_weight') return 'kg'
  return 'unit'
}

/**
 * Crea el producto recién al confirmar, en la misma transacción.
 * Sin PLU y sin precio de venta. «No se vende» no crea nada.
 * La línea ya tiene su propia copia del nombre y del importe.
 *
 * Con varios productos activos del mismo nombre, la mercadería va al que tiene PLU.
 * Un renglón que apunta a uno dado de baja va al activo de ese nombre.
 */
export function attachVisitProducts(
  tx: Pick<ReturnType<typeof getDb>, 'insert' | 'select'>,
  lines: MerchIntakeLineSnapshot[],
  userId: string,
  now: string,
): void {
  const index = loadActiveProductIndex(tx)
  for (const line of lines) {
    if (line.notForSale) {
      line.productId = null
      continue
    }
    const kept = line.productId ? index.preferNumbered(line.productId) : null
    const named = kept ?? index.idForName(line.nameKey || line.rubroName)
    if (named) {
      if (line.productId !== named) {
        line.productId = named
        line.rubroId = named
      }
      continue
    }
    const id = uuidv4()
    const name = line.rubroName.slice(0, 80)
    tx.insert(products).values({
      id,
      name,
      category: 'other',
      unit: saleUnitForLine(line),
      pluNumber: null,
      active: true,
      createdAt: now,
      updatedAt: now,
    }).run()
    tx.insert(catalogAuditEvents).values({
      id: uuidv4(),
      productId: id,
      storeId: null,
      action: 'create',
      actorUserId: userId,
      summary: `Alta desde visita: ${name} (sin PLU)`.slice(0, 200),
      createdAt: now,
    }).run()
    line.productId = id
    line.rubroId = id
    index.add({ id, name: line.nameKey || name, pluNumber: null, createdAt: now })
  }
}

/**
 * Lo que la próxima visita de ese proveedor recuerda: un renglón por producto,
 * con precio. «No se vende» también se recuerda, marcado. Sin precio, no.
 */
export function purchaseMemoryLines(lines: MerchIntakeLineSnapshot[]) {
  const seenKeys = new Set<string>()
  const memoryLines = []
  for (const l of lines) {
    if (l.unitCost <= 0 || !l.costUnit) continue
    const productKey = merchProductKey(l.productId, l.rubroName)
    if (seenKeys.has(productKey)) continue
    seenKeys.add(productKey)
    memoryLines.push({
      productKey,
      name: l.rubroName,
      costUnit: l.costUnit,
      unitCost: l.unitCost,
      packContents: l.costUnit === 'pack' ? l.packContents : null,
      packKg: l.costUnit === 'pack' ? l.packKg : null,
      packLabel: l.costUnit === 'pack' ? l.packLabel : null,
      weighMode: l.weighMode,
      notForSale: l.notForSale,
    })
  }
  return memoryLines
}

function reactivateArchivedProviderIfNeeded(
  db: ReturnType<typeof getDb>,
  providerId: string,
  userId: string,
  now: string,
): void {
  const row = db.select({ archivedAt: providers.archivedAt }).from(providers).where(eq(providers.id, providerId)).get()
  if (!row?.archivedAt) return
  db.update(providers).set({
    archivedAt: null,
    updatedAt: now,
    updatedBy: userId,
    syncedAt: null,
  }).where(eq(providers.id, providerId)).run()
}

function resolveProvider(
  db: ReturnType<typeof getDb>,
  input: { providerId?: string; provider?: string; intakeKind?: (typeof PROVIDER_INTAKE_KINDS)[number] },
  userId: string,
  now: string,
): { id: string; name: string } | { error: IpcError } | null {
  if (input.providerId) {
    const prov = db.select({ id: providers.id, name: providers.name }).from(providers)
      .where(eq(providers.id, input.providerId)).get()
    if (!prov) {
      return { error: { ok: false, error: 'Proveedor no encontrado.', code: 'PROVIDER_NOT_FOUND' } }
    }
    reactivateArchivedProviderIfNeeded(db, prov.id, userId, now)
    return { id: prov.id, name: prov.name }
  }
  if (input.provider && input.provider.length > 0) {
    const provName = input.provider
    const id = providerIdFromName(provName)
    const existing = db.select().from(providers).where(eq(providers.id, id)).get()
    if (!existing) {
      db.insert(providers).values({
        id,
        name: provName,
        nameKey: providerNameKey(provName),
        intakeKind: input.intakeKind ?? null,
        createdAt: now,
        createdBy: userId,
        syncedAt: null,
      }).run()
    } else {
      reactivateArchivedProviderIfNeeded(db, id, userId, now)
    }
    if (input.intakeKind) {
      db.update(providers).set({
        intakeKind: input.intakeKind,
        updatedAt: now,
        updatedBy: userId,
        syncedAt: null,
      }).where(eq(providers.id, id)).run()
    }
    return { id, name: existing?.name ?? provName }
  }
  return null
}

export function schedulePushes(opts: {
  tenantId: string
  hasProvider: boolean
  hasExpense: boolean
  hasRubros?: boolean
  hasPrices?: boolean
}): void {
  pushUnsyncedMerchandiseIntakes(opts.tenantId).catch(err =>
    log.warn('[ipc:merch-intake] pushUnsyncedMerchandiseIntakes falló', err),
  )
  if (opts.hasRubros) {
    pushUnsyncedMerchandiseIntakeRubros(opts.tenantId).catch(err =>
      log.warn('[ipc:merch-intake] pushUnsyncedMerchandiseIntakeRubros falló', err),
    )
  }
  if (opts.hasExpense) {
    pushUnsyncedExpenses(opts.tenantId).catch(err =>
      log.warn('[ipc:merch-intake] pushUnsyncedExpenses falló', err),
    )
  }
  if (opts.hasProvider) {
    pushUnsyncedProviders(opts.tenantId).catch(err =>
      log.warn('[ipc:merch-intake] pushUnsyncedProviders falló', err),
    )
    pushUnsyncedDebtEvents(opts.tenantId).catch(err =>
      log.warn('[ipc:merch-intake] pushUnsyncedDebtEvents falló', err),
    )
  }
  if (opts.hasPrices) {
    pushUnsyncedProviderPurchasePrices(opts.tenantId).catch(err =>
      log.warn('[ipc:merch-intake] pushUnsyncedProviderPurchasePrices falló', err),
    )
  }
}

/** Vale solo si se bajó con la semana ya terminada (ver `merchWeekIsMarked`). */
function weekPullMarked(
  db: ReturnType<typeof getDb>,
  storeId: string,
  weekStartIso: string,
  weekEndIso: string,
): boolean {
  return merchWeekIsMarked(db, storeId, weekStartIso, weekEndIso)
}

function markWeekPull(db: ReturnType<typeof getDb>, storeId: string, weekStartIso: string): void {
  const pulledAt = new Date().toISOString()
  db.insert(merchWeekPulls).values({ storeId, weekStartIso, pulledAt }).onConflictDoUpdate({
    target: [merchWeekPulls.storeId, merchWeekPulls.weekStartIso],
    set: { pulledAt },
  }).run()
}

function cashLeftDrawer(
  paymentChannel: string,
  expenseId: string | null,
  expenseAmount: number | undefined,
): number {
  if (paymentChannel === 'digital') return 0
  if (!expenseId || expenseAmount == null) return 0
  if (!Number.isFinite(expenseAmount) || expenseAmount <= 0) return 0
  return Math.round(expenseAmount)
}

function storeIdsForMerchWeek(
  db: ReturnType<typeof getDb>,
  storeIdFilter: string,
): { ok: true; ids: string[] } | { ok: false; error: IpcError } {
  if (storeIdFilter === 'all') {
    const ids = db.select({ id: stores.id }).from(stores).where(isNull(stores.archivedAt)).all().map(row => row.id)
    return { ok: true, ids }
  }
  const store = db.select({ id: stores.id, archivedAt: stores.archivedAt })
    .from(stores)
    .where(eq(stores.id, storeIdFilter))
    .get()
  if (!store || store.archivedAt) {
    return { ok: false, error: { ok: false, error: 'El local no existe.', code: 'NOT_FOUND' } }
  }
  return { ok: true, ids: [store.id] }
}

function readMerchWeekBook(
  db: ReturnType<typeof getDb>,
  storeIds: string[],
  startIso: string,
  endIso: string,
): MerchWeekBookResult {
  if (storeIds.length === 0) {
    return { ...buildMerchWeekBook([]), warning: null }
  }
  const intakes = db.select().from(merchandiseIntakes).where(and(
    inArray(merchandiseIntakes.storeId, storeIds),
    eq(merchandiseIntakes.status, 'confirmed'),
    gte(merchandiseIntakes.createdAt, startIso),
    lt(merchandiseIntakes.createdAt, endIso),
  )).all()

  const intakeIds = intakes.map(row => row.id)
  const lineRows = intakeIds.length === 0
    ? []
    : db.select().from(merchandiseIntakeLines)
      .where(inArray(merchandiseIntakeLines.intakeId, intakeIds))
      .orderBy(asc(merchandiseIntakeLines.sortOrder))
      .all()
  const linesByIntake = new Map<string, MerchIntakeLineSnapshot[]>()
  for (const line of lineRows) {
    const list = linesByIntake.get(line.intakeId) ?? []
    list.push(merchDbLineToSnapshot(line))
    linesByIntake.set(line.intakeId, list)
  }

  const expenseIds = intakes.map(row => row.expenseId).filter((id): id is string => Boolean(id))
  const expenseRows = expenseIds.length === 0
    ? []
    : db.select({ id: expenses.id, amount: expenses.amount }).from(expenses).where(inArray(expenses.id, expenseIds)).all()
  const expenseAmount = new Map(expenseRows.map(row => [row.id, row.amount]))

  const oldDebtByVisit = oldDebtByIntake(
    intakes.map(row => ({ id: row.id, expenseId: row.expenseId })),
    oldDebtPaidByExpense(db, expenseIds),
  )

  const nameMap = namesById(db, intakes.map(row => row.createdBy))
  const storeRows = db.select({ id: stores.id, name: stores.name }).from(stores).where(inArray(stores.id, storeIds)).all()
  const storeName = new Map(storeRows.map(row => [row.id, row.name]))

  const book = buildMerchWeekBook(intakes.map(row => ({
    id: row.id,
    providerId: row.providerId,
    providerName: row.providerName,
    createdAt: row.createdAt,
    createdByName: nameMap.get(row.createdBy) ?? row.createdBy,
    storeId: row.storeId,
    storeName: storeName.get(row.storeId) ?? row.storeId,
    notes: row.notes,
    paidAmount: row.paidAmount,
    debtAmount: row.debtAmount,
    cashOut: cashLeftDrawer(row.paymentChannel, row.expenseId, row.expenseId ? expenseAmount.get(row.expenseId) : undefined),
    oldDebtSettled: oldDebtByVisit.get(row.id) ?? 0,
    debtBefore: row.debtBefore,
    debtAfter: row.debtAfter,
    debtConfirmed: row.debtConfirmed,
    lines: linesByIntake.get(row.id) ?? [],
    revision: row.revisedAt
      ? {
        reason: row.revisionReason,
        byName: row.revisedByName,
        at: row.revisedAt,
        voided: row.voided,
        originalTotal: originalTotalOf(row.originalJson),
        originalLines: originalLinesOf(row.originalJson),
      }
      : null,
  })))
  return { ...book, warning: null }
}

function mapRubro(row: typeof merchandiseIntakeRubros.$inferSelect): MerchRubroRow {
  return {
    id: row.id,
    name: row.name,
    template: row.template,
    packContents: row.packContents,
    packTareKg: row.packTareKg,
    packLabel: row.packLabel,
    sortOrder: row.sortOrder,
    archivedAt: row.archivedAt,
  }
}

export function registerMerchIntakeHandlers(): void {
  ipcMain.handle(IPC.LIST_MERCH_WEEK, async (_event, payload: unknown): Promise<IpcResult<MerchWeekBookResult>> => {
    const parsed = listMerchWeekSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:list-merch-week] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    const bounds = mondayWeekRange(parsed.data.weekOffset)

    try {
      const db = getDb()
      const storesResult = storeIdsForMerchWeek(db, parsed.data.storeIdFilter)
      if (!storesResult.ok) return storesResult.error
      const storeIds = storesResult.ids
      if (storeIds.length === 0) {
        return { ok: true, data: { ...buildMerchWeekBook([]), warning: null } }
      }

      let refreshFailed = false
      const closedAndCached = parsed.data.weekOffset !== 0
        && storeIds.every(storeId => weekPullMarked(db, storeId, bounds.startIso, bounds.endIso))

      if (!closedAndCached) {
        if (!isFirebaseAvailable()) {
          refreshFailed = true
        } else {
          const config = getBusinessConfig()
          for (const storeId of storeIds) {
            if (parsed.data.weekOffset !== 0 && weekPullMarked(db, storeId, bounds.startIso, bounds.endIso)) continue
            try {
              await pullMerchandiseIntakesForStoreWeek(
                config.tenant_id,
                storeId,
                bounds.startIso,
                bounds.endIso,
              )
              markWeekPull(db, storeId, bounds.startIso)
            } catch (err) {
              log.warn('[ipc:list-merch-week] pullMerchandiseIntakesForStoreWeek falló', { storeId, err })
              refreshFailed = true
            }
          }
        }
      }

      const loaded = readMerchWeekBook(db, storeIds, bounds.startIso, bounds.endIso)
      if (loaded.providers.length === 0 && loaded.rubros.length === 0 && refreshFailed) {
        return { ok: false, error: MERCH_WEEK_NO_COPY }
      }
      const data = session.role === 'cashier'
        ? redactMerchWeekBook(loaded, isAdminPricedPieceLine)
        : loaded
      if (refreshFailed) data.warning = MERCH_WEEK_STALE_WARNING
      return { ok: true, data }
    } catch (err) {
      log.error('[ipc:list-merch-week] Error inesperado', err)
      return { ok: false, error: 'Error al listar los ingresos de la semana.' }
    }
  })

  ipcMain.handle(IPC.LIST_SHIFT_MERCH, async (_event, payload: unknown): Promise<IpcResult<MerchandiseIntakeRow[]>> => {
    const parsed = listSchema.safeParse(payload ?? {})
    if (!parsed.success) {
      log.error('[ipc:list-shift-merch] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }

    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }

    const storeId = session.storeId
    const bounds = mondayWeekRange(parsed.data.weekOffset ?? 0)

    const sessionShiftId = session.shiftId

    function mapRows(
      db: ReturnType<typeof getDb>,
      sessionRole: 'cashier' | 'admin',
      sessionUserId: string,
    ): MerchandiseIntakeRow[] {
      const rows = db
        .select()
        .from(merchandiseIntakes)
        .where(and(
          eq(merchandiseIntakes.storeId, storeId),
          eq(merchandiseIntakes.status, 'confirmed'),
          gte(merchandiseIntakes.createdAt, bounds.startIso),
          lt(merchandiseIntakes.createdAt, bounds.endIso),
        ))
        .orderBy(desc(merchandiseIntakes.createdAt))
        .all()

      const nameMap = namesById(db, [
        ...rows.map(r => r.createdBy),
        ...rows.map(r => r.updatedBy ?? ''),
      ])
      const visitExpenseIds = rows.map(r => r.expenseId).filter((id): id is string => Boolean(id))
      const visitEvents = visitExpenseIds.length === 0
        ? []
        : db.select({
          expenseId: providerDebtEvents.expenseId,
          type: providerDebtEvents.type,
          amount: providerDebtEvents.amount,
          storeId: providerDebtEvents.storeId,
          correctsIntakeId: providerDebtEvents.correctsIntakeId,
          correctsOldDebt: providerDebtEvents.correctsOldDebt,
        }).from(providerDebtEvents).where(inArray(providerDebtEvents.expenseId, visitExpenseIds)).all()
      function oldDebtOf(expenseId: string | null): { paid: number; split: boolean } {
        if (!expenseId) return { paid: 0, split: false }
        const byStore = visitOldDebtByStore(visitEvents.filter(ev => ev.expenseId === expenseId))
        const stores = [...byStore.values()].filter(amount => amount > 0)
        return { paid: stores.reduce((sum, amount) => sum + amount, 0), split: stores.length > 1 }
      }

      return rows.map(r => {
        const lines = db
          .select()
          .from(merchandiseIntakeLines)
          .where(eq(merchandiseIntakeLines.intakeId, r.id))
          .orderBy(asc(merchandiseIntakeLines.sortOrder))
          .all()
          .map(merchDbLineToSnapshot)
        return {
          id: r.id,
          lines,
          notes: r.notes,
          paymentKind: r.paymentKind,
          paidAmount: r.paidAmount,
          debtAmount: r.debtAmount,
          overpaidAmount: r.overpaidAmount,
          oldDebtPaid: oldDebtOf(r.expenseId).paid,
          oldDebtSplit: oldDebtOf(r.expenseId).split,
          providerName: r.providerName,
          expenseId: r.expenseId,
          createdById: r.createdBy,
          createdByName: nameMap.get(r.createdBy) ?? r.createdBy,
          createdAt: r.createdAt,
          updatedByName: r.updatedBy ? (nameMap.get(r.updatedBy) ?? r.updatedBy) : null,
          updatedAt: r.updatedAt,
          canEdit: canEditMerch(sessionRole, sessionUserId, r.createdBy),
          providerId: r.providerId,
          paymentChannel: r.paymentChannel,
          // Con su turno abierto, o con su turno cerrado dentro de esta semana o la anterior.
          canCorrect: !r.voided && (
            (sessionShiftId != null && r.shiftId === sessionShiftId)
            || correctableShift(db, r.shiftId).ok
          ),
          revision: r.revisedAt
            ? {
              reason: r.revisionReason,
              byName: r.revisedByName ?? (r.revisedBy ? nameMap.get(r.revisedBy) ?? null : null),
              at: r.revisedAt,
              voided: r.voided,
              originalTotal: originalTotalOf(r.originalJson),
            }
            : null,
        }
      })
    }

    try {
      const db = getDb()
      ensureFactoryMerchRubros(db)
      let data = mapRows(db, session.role, session.userId)
      if (data.length === 0) {
        const config = getBusinessConfig()
        try {
          await pullMerchandiseIntakesForStoreWeek(config.tenant_id, session.storeId, bounds.startIso, bounds.endIso)
        } catch (err) {
          log.warn('[ipc:list-shift-merch] pullMerchandiseIntakesForStoreWeek falló', err)
        }
        data = mapRows(db, session.role, session.userId)
      }
      return { ok: true, data }
    } catch (err) {
      log.error('[ipc:list-shift-merch] Error inesperado', err)
      return { ok: false, error: 'Error al listar el ingreso de mercadería.' }
    }
  })

  ipcMain.handle(IPC.GET_MERCH_VISIT_DRAFT, (_event): IpcResult<{
    id: string
    providerId: string | null
    providerName: string | null
    notes: string | null
    lines: MerchVisitFormLine[]
  } | null> => {
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (!session.shiftId) return { ok: false, error: 'No hay turno activo.', code: 'NO_SHIFT' }
    try {
      const db = getDb()
      const row = db.select().from(merchandiseIntakes).where(and(
        eq(merchandiseIntakes.shiftId, session.shiftId),
        eq(merchandiseIntakes.status, 'draft'),
      )).get()
      if (!row) return { ok: true, data: null }
      return {
        ok: true,
        data: {
          id: row.id,
          providerId: row.providerId,
          providerName: row.providerName,
          notes: row.notes,
          lines: parseMerchVisitFormLines(row.draftJson),
        },
      }
    } catch (err) {
      log.error('[ipc:get-merch-visit-draft] Error inesperado', err)
      return { ok: false, error: 'Error al leer el borrador de visita.' }
    }
  })

  ipcMain.handle(IPC.SAVE_MERCH_VISIT_DRAFT, (_event, payload: unknown): IpcResult<{ id: string }> => {
    const parsed = saveDraftSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:save-merch-visit-draft] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (!session.shiftId) return { ok: false, error: 'No hay turno activo.', code: 'NO_SHIFT' }
    const now = new Date().toISOString()
    try {
      const db = getDb()
      const resolved = parsed.data.providerId || parsed.data.provider
        ? resolveProvider(db, parsed.data, session.userId, now)
        : null
      if (resolved && 'error' in resolved) return resolved.error
      const existing = db.select().from(merchandiseIntakes).where(and(
        eq(merchandiseIntakes.shiftId, session.shiftId),
        eq(merchandiseIntakes.status, 'draft'),
      )).get()
      const id = existing?.id ?? uuidv4()
      const draftJson = JSON.stringify(parsed.data.lines)
      db.transaction(tx => {
        if (existing) {
          tx.update(merchandiseIntakes).set({
            notes: parsed.data.notes?.trim() || null,
            providerId: resolved && 'id' in resolved ? resolved.id : null,
            providerName: resolved && 'id' in resolved ? resolved.name : null,
            draftJson,
            updatedBy: session.userId,
            updatedAt: now,
            syncedAt: null,
          }).where(eq(merchandiseIntakes.id, id)).run()
        } else {
          tx.insert(merchandiseIntakes).values({
            id,
            storeId: session.storeId,
            shiftId: session.shiftId!,
            notes: parsed.data.notes?.trim() || null,
            paymentKind: 'none',
            paidAmount: 0,
            debtAmount: 0,
            providerId: resolved && 'id' in resolved ? resolved.id : null,
            providerName: resolved && 'id' in resolved ? resolved.name : null,
            expenseId: null,
            status: 'draft',
            draftJson,
            createdBy: session.userId,
            createdAt: now,
            syncedAt: null,
          }).run()
        }
      })
      return { ok: true, data: { id } }
    } catch (err) {
      log.error('[ipc:save-merch-visit-draft] Error inesperado', err)
      return { ok: false, error: 'Error al guardar el borrador de visita.' }
    }
  })

  ipcMain.handle(IPC.DISCARD_MERCH_VISIT_DRAFT, (_event): IpcResult<{ id: string | null }> => {
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (!session.shiftId) return { ok: false, error: 'No hay turno activo.', code: 'NO_SHIFT' }
    try {
      const db = getDb()
      const existing = db.select().from(merchandiseIntakes).where(and(
        eq(merchandiseIntakes.shiftId, session.shiftId),
        eq(merchandiseIntakes.status, 'draft'),
      )).get()
      if (!existing) return { ok: true, data: { id: null } }
      db.delete(merchandiseIntakes).where(eq(merchandiseIntakes.id, existing.id)).run()
      return { ok: true, data: { id: existing.id } }
    } catch (err) {
      log.error('[ipc:discard-merch-visit-draft] Error inesperado', err)
      return { ok: false, error: 'Error al descartar el borrador.' }
    }
  })

  ipcMain.handle(IPC.GET_PROVIDER_PURCHASE_PRICES, async (_event, payload: unknown): Promise<IpcResult<Array<{
    productKey: string
    name: string
    costUnit: 'kg' | 'unit' | 'pack'
    unitCost: number
    packContents: number | null
    packKg: number | null
    packLabel: string | null
    weighMode: 'each' | 'total' | null
  }>>> => {
    const parsed = getPricesSchema.safeParse(payload)
    if (!parsed.success) {
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const config = getBusinessConfig()
      try {
        await pullProviderPurchasePrices(config.tenant_id, parsed.data.providerId)
      } catch (err) {
        log.warn('[ipc:get-provider-purchase-prices] pull falló', err)
      }
      return {
        ok: true,
        data: localPurchasePrices(parsed.data.providerId).map(r => ({
          productKey: r.productKey,
          name: r.name,
          costUnit: r.costUnit,
          unitCost: r.unitCost,
          packContents: r.packContents,
          packKg: r.packKg,
          packLabel: r.packLabel,
          weighMode: r.weighMode,
          notForSale: r.notForSale,
        })),
      }
    } catch (err) {
      log.error('[ipc:get-provider-purchase-prices] Error inesperado', err)
      return { ok: false, error: 'Error al leer los costos de compra.' }
    }
  })

  ipcMain.handle(IPC.CONFIRM_MERCH_VISIT, (_event, payload: unknown): IpcResult<{ id: string; expenseId: string | null }> => {
    const parsed = confirmSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:confirm-merch-visit] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (!session.shiftId) return { ok: false, error: 'No hay turno activo.', code: 'NO_SHIFT' }

    const now = new Date().toISOString()
    const notes = parsed.data.notes?.trim() || null
    try {
      const db = getDb()
      if (parsed.data.clientRequestId) {
        const prior = db.select().from(merchandiseIntakes)
          .where(eq(merchandiseIntakes.clientRequestId, parsed.data.clientRequestId)).get()
        if (prior?.status === 'confirmed') {
          return { ok: true, data: { id: prior.id, expenseId: prior.expenseId } }
        }
      }
      if (parsed.data.debtStoreId) {
        const storeRow = db.select({ id: stores.id }).from(stores).where(eq(stores.id, parsed.data.debtStoreId)).get()
        if (!storeRow) {
          return { ok: false, error: 'El local de deuda especificado no existe.', code: 'INVALID_DEBT_STORE' }
        }
      }
      const resolved = resolveProvider(db, {
        ...parsed.data,
        intakeKind: parsed.data.visitKind,
      }, session.userId, now)
      if (!resolved || 'error' in resolved) {
        return resolved && 'error' in resolved
          ? resolved.error
          : { ok: false, error: 'La visita de mercadería necesita un proveedor.', code: 'INVALID_PAYLOAD' }
      }

      if (parsed.data.visitKind) {
        db.update(providers).set({
          intakeKind: parsed.data.visitKind,
          updatedAt: now,
          updatedBy: session.userId,
          syncedAt: null,
        }).where(eq(providers.id, resolved.id)).run()
      }

      const computed = resolveMerchVisitLines(parsed.data.lines as MerchVisitLineDraft[])
      if (!computed.ok) return { ok: false, error: computed.error, code: 'INVALID_LINE' }
      const visitKind = parsed.data.visitKind ?? 'catalog'
      if (visitKind === 'media_res') {
        if (computed.lines.some(l => l.template !== 'pieces_weight' || (l.netKg ?? 0) <= 0 || (l.count ?? 0) <= 0)) {
          return { ok: false, error: 'Cargá el kilo de cada pieza.', code: 'INVALID_LINE' }
        }
      } else if (computed.lines.some(l => lineEntersVisitTotal(l) && l.unitCost <= 0)) {
        return { ok: false, error: 'Cada producto que se paga necesita el precio de compra.', code: 'INVALID_LINE' }
      }
      const lines = computed.lines.map(line => ({ ...line, id: uuidv4() }))
      const visitTotal = merchVisitTotal(lines)
      const factsOnly = visitKind === 'media_res'
      const paymentChannel = parsed.data.paymentChannel ?? 'cash'
      // paidAmount es la porción de ESTA visita. La deuda vieja no entra acá.
      const paidAmount = factsOnly ? 0 : (parsed.data.amount ?? 0)
      const debtAmount = factsOnly ? 0 : (parsed.data.newDebtAmount ?? 0)
      const paysOldDebt = factsOnly ? 0 : (parsed.data.paysOldDebt ?? 0)
      // Digital baja la deuda y no mueve la caja. El efectivo sigue sumando visita + deuda vieja.
      const cashAmount = paymentChannel === 'digital' ? 0 : expenseCashAmount(paidAmount, paysOldDebt)
      const movesMoney = visitTotal > 0 || paidAmount > 0 || debtAmount > 0 || paysOldDebt > 0
      const recordExpense = !factsOnly && movesMoney
      const paymentKind = recordExpense
        ? (paidAmount > 0 ? 'paid_now' : (debtAmount > 0 ? 'on_account' : 'none'))
        : 'none'
      const concept = parsed.data.concept?.trim()
        || merchIntakeExpenseConcept(lines.map(l => l.rubroName))
      const draft = db.select().from(merchandiseIntakes).where(and(
        eq(merchandiseIntakes.shiftId, session.shiftId),
        eq(merchandiseIntakes.status, 'draft'),
      )).get()
      const id = draft?.id ?? uuidv4()
      const expenseId = recordExpense ? uuidv4() : null
      const effectiveDebtStoreId = parsed.data.debtStoreId ?? session.storeId
      const paymentSlices = recordExpense
        ? splitOldDebtPayments({
          paysOldDebt,
          sessionStoreId: session.storeId,
          debtStoreId: parsed.data.debtStoreId,
          crossStorePayment: parsed.data.crossStorePayment,
        })
        : []
      // Antes de escribir los movimientos: el saldo leído es el de antes de la visita.
      const debtPhoto = readVisitDebtPhoto({
        providerId: resolved.id,
        storeId: session.storeId,
        debtStoreId: effectiveDebtStoreId,
        debtAmount: recordExpense ? debtAmount : 0,
        paymentSlices,
      })

      db.transaction(tx => {
        if (!factsOnly) attachVisitProducts(tx, lines, session.userId, now)
        if (recordExpense && expenseId) {
          tx.insert(expenses).values({
            id: expenseId,
            storeId: session.storeId,
            shiftId: session.shiftId!,
            kind: 'expense',
            concept,
            providerId: resolved.id,
            amount: cashAmount,
            notes,
            createdAt: now,
            createdBy: session.userId,
            syncedAt: null,
          }).run()
          if (debtAmount > 0) {
            tx.insert(providerDebtEvents).values({
              id: uuidv4(),
              storeId: effectiveDebtStoreId,
              providerId: resolved.id,
              provider: resolved.name,
              type: 'debt',
              amount: debtAmount,
              expenseId,
              shiftId: session.shiftId!,
              createdAt: now,
              createdBy: session.userId,
              syncedAt: null,
            }).run()
          }
          for (const slice of paymentSlices) {
            tx.insert(providerDebtEvents).values({
              id: uuidv4(),
              storeId: slice.storeId,
              providerId: resolved.id,
              provider: resolved.name,
              type: 'payment',
              amount: slice.amount,
              expenseId,
              shiftId: session.shiftId!,
              createdAt: now,
              createdBy: session.userId,
              syncedAt: null,
            }).run()
          }
        }

        if (draft) {
          tx.update(merchandiseIntakes).set({
            notes,
            paymentKind,
            paidAmount,
            debtAmount,
            providerId: resolved.id,
            providerName: resolved.name,
            expenseId,
            status: 'confirmed',
            draftJson: null,
            updatedBy: session.userId,
            updatedAt: now,
            syncedAt: null,
            clientRequestId: parsed.data.clientRequestId ?? null,
            paymentChannel,
            debtBefore: debtPhoto?.debtBefore ?? null,
            debtAfter: debtPhoto?.debtAfter ?? null,
            debtConfirmed: debtPhoto?.debtConfirmed ?? null,
          }).where(eq(merchandiseIntakes.id, id)).run()
        } else {
          tx.insert(merchandiseIntakes).values({
            id,
            storeId: session.storeId,
            shiftId: session.shiftId!,
            notes,
            paymentKind,
            paidAmount,
            debtAmount,
            providerId: resolved.id,
            providerName: resolved.name,
            expenseId,
            status: 'confirmed',
            draftJson: null,
            createdBy: session.userId,
            createdAt: now,
            syncedAt: null,
            clientRequestId: parsed.data.clientRequestId ?? null,
            paymentChannel,
            debtBefore: debtPhoto?.debtBefore ?? null,
            debtAfter: debtPhoto?.debtAfter ?? null,
            debtConfirmed: debtPhoto?.debtConfirmed ?? null,
          }).run()
        }
        replaceIntakeLines(tx, id, lines)
        if (!factsOnly) {
          applyPurchasePrices(tx, {
            providerId: resolved.id,
            lines: purchaseMemoryLines(lines),
            acceptPriceUpdates: parsed.data.acceptPriceUpdates,
            now,
          })
        }
      })

      const config = getBusinessConfig()
      schedulePushes({
        tenantId: config.tenant_id,
        hasProvider: true,
        hasExpense: recordExpense,
        hasPrices: !factsOnly,
      })
      log.info('[ipc:confirm-merch-visit] Visita confirmada', { id, expenseId, visitTotal, lineCount: lines.length, visitKind, paymentChannel })
      return { ok: true, data: { id, expenseId } }
    } catch (err) {
      if (parsed.data.clientRequestId) {
        try {
          const prior = getDb().select().from(merchandiseIntakes)
            .where(eq(merchandiseIntakes.clientRequestId, parsed.data.clientRequestId)).get()
          if (prior?.status === 'confirmed') {
            return { ok: true, data: { id: prior.id, expenseId: prior.expenseId } }
          }
        } catch (lookupErr) {
          log.error('[ipc:confirm-merch-visit] No se pudo releer la confirmación', lookupErr)
        }
      }
      log.error('[ipc:confirm-merch-visit] Error inesperado', err)
      return { ok: false, error: 'Error al confirmar la visita.' }
    }
  })

  ipcMain.handle(IPC.SET_MEDIA_RES_DELIVERY_PAID, (_event, payload: unknown): IpcResult<{
    lineId: string
    costTotal: number
    moneyRole: 'informed' | 'none'
  }> => {
    const parsed = setMediaResPaidSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:set-media-res-delivery-paid] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') {
      return { ok: false, error: 'Solo un jefe puede cargar el monto.', code: 'FORBIDDEN' }
    }
    try {
      const db = getDb()
      const line = db.select().from(merchandiseIntakeLines)
        .where(eq(merchandiseIntakeLines.id, parsed.data.lineId)).get()
      if (!line) return { ok: false, error: 'No se encontró ese renglón.', code: 'NOT_FOUND' }
      const intake = db.select().from(merchandiseIntakes)
        .where(eq(merchandiseIntakes.id, line.intakeId)).get()
      if (!intake || intake.status !== 'confirmed') {
        return { ok: false, error: 'La entrega no está confirmada.', code: 'NOT_CONFIRMED' }
      }
      if (!isAdminPricedPieceLine({
        rubroId: line.rubroId,
        rubroName: line.rubroName,
        nameKey: line.nameKey,
        template: line.template,
        count: line.count,
        netKg: line.netKg,
        weightsKg: [],
      })) {
        return { ok: false, error: 'Ese renglón no es una media res ni un delantero.', code: 'NOT_MEDIA_RES' }
      }
      const amount = parsed.data.amount != null && parsed.data.amount > 0 ? parsed.data.amount : 0
      const moneyRole = amount > 0 ? 'informed' : 'none'
      const now = new Date().toISOString()
      db.transaction(tx => {
        tx.update(merchandiseIntakeLines).set({
          costTotal: amount,
          unitCost: 0,
          costUnit: null,
          moneyRole,
        }).where(eq(merchandiseIntakeLines.id, line.id)).run()
        tx.update(merchandiseIntakes).set({
          syncedAt: null,
          updatedAt: now,
          updatedBy: session.userId,
        }).where(eq(merchandiseIntakes.id, intake.id)).run()
      })
      schedulePushes({
        tenantId: getBusinessConfig().tenant_id,
        hasProvider: false,
        hasExpense: false,
      })
      return { ok: true, data: { lineId: line.id, costTotal: amount, moneyRole } }
    } catch (err) {
      log.error('[ipc:set-media-res-delivery-paid] Error inesperado', err)
      return { ok: false, error: 'No se pudo guardar el monto.' }
    }
  })

  ipcMain.handle(IPC.LIST_MERCH_RUBROS, (_event, payload: unknown): IpcResult<MerchRubroRow[]> => {
    const parsed = listRubrosSchema.safeParse(payload ?? {})
    if (!parsed.success) {
      log.error('[ipc:list-merch-rubros] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const db = getDb()
      ensureFactoryMerchRubros(db)
      const rows = parsed.data.includeArchived
        ? db.select().from(merchandiseIntakeRubros).orderBy(asc(merchandiseIntakeRubros.sortOrder), asc(merchandiseIntakeRubros.name)).all()
        : db.select().from(merchandiseIntakeRubros).where(isNull(merchandiseIntakeRubros.archivedAt)).orderBy(asc(merchandiseIntakeRubros.sortOrder), asc(merchandiseIntakeRubros.name)).all()
      return { ok: true, data: rows.map(mapRubro) }
    } catch (err) {
      log.error('[ipc:list-merch-rubros] Error inesperado', err)
      return { ok: false, error: 'Error al listar los rubros.' }
    }
  })

  ipcMain.handle(IPC.CREATE_MERCH_RUBRO, (_event, payload: unknown): IpcResult<MerchRubroRow> => {
    const parsed = createRubroSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:create-merch-rubro] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') {
      return { ok: false, error: 'Solo un jefe puede crear rubros.', code: 'FORBIDDEN' }
    }
    try {
      const db = getDb()
      ensureFactoryMerchRubros(db)
      const now = new Date().toISOString()
      const id = uuidv4()
      const maxSort = db.select({ sortOrder: merchandiseIntakeRubros.sortOrder }).from(merchandiseIntakeRubros).all()
        .reduce((m, r) => Math.max(m, r.sortOrder), 0)
      db.insert(merchandiseIntakeRubros).values({
        id,
        name: parsed.data.name,
        template: parsed.data.template,
        packContents: parsed.data.packContents ?? null,
        packTareKg: parsed.data.packTareKg ?? null,
        packLabel: parsed.data.packLabel || null,
        sortOrder: parsed.data.sortOrder ?? (maxSort + 10),
        createdAt: now,
        createdBy: session.userId,
        syncedAt: null,
      }).run()
      const row = db.select().from(merchandiseIntakeRubros).where(eq(merchandiseIntakeRubros.id, id)).get()
      if (!row) return { ok: false, error: 'Error al crear el rubro.' }
      const config = getBusinessConfig()
      schedulePushes({ tenantId: config.tenant_id, hasProvider: false, hasExpense: false, hasRubros: true })
      return { ok: true, data: mapRubro(row) }
    } catch (err) {
      log.error('[ipc:create-merch-rubro] Error inesperado', err)
      return { ok: false, error: 'Error al crear el rubro.' }
    }
  })

  ipcMain.handle(IPC.UPDATE_MERCH_RUBRO, (_event, payload: unknown): IpcResult<MerchRubroRow> => {
    const parsed = updateRubroSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:update-merch-rubro] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') {
      return { ok: false, error: 'Solo un jefe puede editar rubros.', code: 'FORBIDDEN' }
    }
    try {
      const db = getDb()
      const existing = db.select().from(merchandiseIntakeRubros).where(eq(merchandiseIntakeRubros.id, parsed.data.id)).get()
      if (!existing) return { ok: false, error: 'Rubro no encontrado.', code: 'NOT_FOUND' }
      const now = new Date().toISOString()
      db.update(merchandiseIntakeRubros).set({
        name: parsed.data.name ?? existing.name,
        template: parsed.data.template ?? existing.template,
        packContents: parsed.data.packContents === undefined ? existing.packContents : parsed.data.packContents,
        packTareKg: parsed.data.packTareKg === undefined ? existing.packTareKg : parsed.data.packTareKg,
        packLabel: parsed.data.packLabel === undefined ? existing.packLabel : (parsed.data.packLabel || null),
        sortOrder: parsed.data.sortOrder ?? existing.sortOrder,
        updatedAt: now,
        updatedBy: session.userId,
        syncedAt: null,
      }).where(eq(merchandiseIntakeRubros.id, parsed.data.id)).run()
      const row = db.select().from(merchandiseIntakeRubros).where(eq(merchandiseIntakeRubros.id, parsed.data.id)).get()
      if (!row) return { ok: false, error: 'Rubro no encontrado.', code: 'NOT_FOUND' }
      const config = getBusinessConfig()
      schedulePushes({ tenantId: config.tenant_id, hasProvider: false, hasExpense: false, hasRubros: true })
      return { ok: true, data: mapRubro(row) }
    } catch (err) {
      log.error('[ipc:update-merch-rubro] Error inesperado', err)
      return { ok: false, error: 'Error al actualizar el rubro.' }
    }
  })

  ipcMain.handle(IPC.ARCHIVE_MERCH_RUBRO, (_event, payload: unknown): IpcResult<{ id: string }> => {
    const parsed = rubroIdSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:archive-merch-rubro] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') {
      return { ok: false, error: 'Solo un jefe puede archivar rubros.', code: 'FORBIDDEN' }
    }
    try {
      const db = getDb()
      const existing = db.select().from(merchandiseIntakeRubros).where(eq(merchandiseIntakeRubros.id, parsed.data.id)).get()
      if (!existing) return { ok: false, error: 'Rubro no encontrado.', code: 'NOT_FOUND' }
      const now = new Date().toISOString()
      db.update(merchandiseIntakeRubros).set({
        archivedAt: now,
        updatedAt: now,
        updatedBy: session.userId,
        syncedAt: null,
      }).where(eq(merchandiseIntakeRubros.id, parsed.data.id)).run()
      const config = getBusinessConfig()
      schedulePushes({ tenantId: config.tenant_id, hasProvider: false, hasExpense: false, hasRubros: true })
      return { ok: true, data: { id: parsed.data.id } }
    } catch (err) {
      log.error('[ipc:archive-merch-rubro] Error inesperado', err)
      return { ok: false, error: 'Error al archivar el rubro.' }
    }
  })

  ipcMain.handle(IPC.UNARCHIVE_MERCH_RUBRO, (_event, payload: unknown): IpcResult<{ id: string }> => {
    const parsed = rubroIdSchema.safeParse(payload)
    if (!parsed.success) {
      log.error('[ipc:unarchive-merch-rubro] Payload inválido', parsed.error)
      return { ok: false, error: 'Payload inválido.', code: 'INVALID_PAYLOAD' }
    }
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (session.role !== 'admin') {
      return { ok: false, error: 'Solo un jefe puede restaurar rubros.', code: 'FORBIDDEN' }
    }
    try {
      const db = getDb()
      const existing = db.select().from(merchandiseIntakeRubros).where(eq(merchandiseIntakeRubros.id, parsed.data.id)).get()
      if (!existing) return { ok: false, error: 'Rubro no encontrado.', code: 'NOT_FOUND' }
      const now = new Date().toISOString()
      db.update(merchandiseIntakeRubros).set({
        archivedAt: null,
        updatedAt: now,
        updatedBy: session.userId,
        syncedAt: null,
      }).where(eq(merchandiseIntakeRubros.id, parsed.data.id)).run()
      const config = getBusinessConfig()
      schedulePushes({ tenantId: config.tenant_id, hasProvider: false, hasExpense: false, hasRubros: true })
      return { ok: true, data: { id: parsed.data.id } }
    } catch (err) {
      log.error('[ipc:unarchive-merch-rubro] Error inesperado', err)
      return { ok: false, error: 'Error al restaurar el rubro.' }
    }
  })
}
