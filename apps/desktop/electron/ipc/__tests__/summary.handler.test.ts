import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import {
  ceboEntries,
  customers,
  debtEvents,
  merchandiseIntakeLines,
  merchandiseIntakes,
  expenses,
  merchWeekPulls,
  salePayments,
  sales,
  shiftRevisions,
  shifts,
  stores,
  summaryShiftCache,
  summaryWeekPulls,
  users,
} from '../../db/schema'
import { eq } from 'drizzle-orm'
import {
  addDaysYmd,
  civilYmd,
  coverageAccount,
  mondayWeekContaining,
  mondayWeekRange,
  summarizeExpenses,
  summaryMoneyView,
  summaryMonthSpan,
  sumCollections,
  type ShiftMoneyParts,
  type SummaryExpenseInput,
} from '@carniceria/shared'

vi.mock('electron', () => ({
  ipcMain: { handle: vi.fn() },
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

vi.mock('../../db/client', () => ({
  getDb: vi.fn(),
}))

vi.mock('../../activeSession', () => ({
  getActiveSession: vi.fn(),
}))

vi.mock('../../licensing/firebase', () => ({
  isFirebaseAvailable: vi.fn(() => false),
}))

vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'tenant-test' })),
}))

vi.mock('../../licensing/merchIntakeSync', () => ({
  pullMerchandiseIntakesForStoreWeek: vi.fn(async () => 0),
}))

vi.mock('../../licensing/summaryRemote', () => ({
  fetchRemoteSummaryShifts: vi.fn(async () => []),
  fetchRemoteShiftMoney: vi.fn(async () => new Map()),
  fetchRemoteExpenseLines: vi.fn(async () => []),
  fetchRemoteProviderExpenseTotals: vi.fn(async () => new Map()),
  writeRemoteShiftMoney: vi.fn(async () => {}),
}))

vi.mock('../../licensing/debtBalanceLive', () => ({
  getLiveCustomerPairs: vi.fn(() => []),
}))

vi.mock('../../summary/periodFiado', () => ({
  loadPeriodFiado: vi.fn(),
}))

vi.mock('../../summary/customerHistory', () => ({
  loadCustomerHistory: vi.fn(),
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { isFirebaseAvailable } from '../../licensing/firebase'
import { getLiveCustomerPairs } from '../../licensing/debtBalanceLive'
import { loadPeriodFiado } from '../../summary/periodFiado'
import { loadCustomerHistory } from '../../summary/customerHistory'
import { pullMerchandiseIntakesForStoreWeek } from '../../licensing/merchIntakeSync'
import { registerSummaryHandlers } from '../summary.handler'
import type { AdminSummaryData } from '../../summary/loadAdminSummary'
import {
  fetchRemoteExpenseLines,
  fetchRemoteProviderExpenseTotals,
  fetchRemoteShiftMoney,
  fetchRemoteSummaryShifts,
  writeRemoteShiftMoney,
  type RemoteSummaryShift,
} from '../../licensing/summaryRemote'

type HandlerFn = (_event: unknown, payload?: unknown) => Promise<{ ok: boolean; data?: AdminSummaryData; code?: string }>
type ExpenseHandlerFn = (_event: unknown, payload?: unknown) => Promise<{ ok: boolean; data?: SummaryExpenseInput[]; code?: string }>
type FiadoNowHandlerFn = (_event: unknown, payload?: unknown) => Promise<{ ok: boolean; data?: { debtNow: number | null }; code?: string }>

function getHandler(): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === 'ipc:get-admin-summary')
  if (!call) throw new Error('Handler no registrado')
  return call[1] as HandlerFn
}

function getExpenseHandler(): ExpenseHandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === 'ipc:get-summary-expenses')
  if (!call) throw new Error('Handler de gastos no registrado')
  return call[1] as ExpenseHandlerFn
}

function getFiadoNowHandler(): FiadoNowHandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === 'ipc:get-admin-fiado-now')
  if (!call) throw new Error('Handler de deuda de ahora no registrado')
  return call[1] as FiadoNowHandlerFn
}

function getPeriodFiadoHandler(): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === 'ipc:get-period-fiado')
  if (!call) throw new Error('Handler de fiado del período no registrado')
  return call[1] as HandlerFn
}

function getCustomerHistoryHandler(): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === 'ipc:get-customer-debt-history')
  if (!call) throw new Error('Handler de historial de fiado no registrado')
  return call[1] as HandlerFn
}

const STORE_ID = 'store-001'
const OTHER_STORE = 'store-002'
const USER_ID = 'user-001'
const ADMIN = { userId: USER_ID, storeId: STORE_ID, role: 'admin' as const, shiftId: null }

describe('summary.handler', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    const result = await createInMemoryDb()
    db = result.db
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(ADMIN as unknown as ReturnType<typeof getActiveSession>)
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    vi.mocked(getLiveCustomerPairs).mockReturnValue([])
    registerSummaryHandlers()
    const now = '2026-01-01T00:00:00.000Z'
    db.insert(stores).values({ id: STORE_ID, name: 'Centro', address: 'Calle 1', createdAt: now }).run()
    db.insert(stores).values({ id: OTHER_STORE, name: 'Norte', address: 'Calle 2', createdAt: now }).run()
    db.insert(users).values({ id: USER_ID, storeId: STORE_ID, name: 'Ana', active: true, createdAt: now }).run()
  })

  it('trae el sebo y los huesos del local en el período', async () => {
    const week = mondayWeekRange(0)
    db.insert(shifts).values({
      id: 'turno-sebo', storeId: STORE_ID, userId: USER_ID,
      shiftType: 'morning', startedAt: week.startIso, openingCash: 0, source: 'desktop',
    }).run()
    db.insert(ceboEntries).values([
      { id: 'sebo-1', storeId: STORE_ID, shiftId: 'turno-sebo', quantityKg: 8, bonesKg: 2.5, createdBy: USER_ID, createdAt: week.startIso },
      { id: 'sebo-2', storeId: OTHER_STORE, shiftId: 'turno-sebo', quantityKg: 40, bonesKg: 40, createdBy: USER_ID, createdAt: week.startIso },
    ]).run()

    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })

    expect(res.ok).toBe(true)
    expect(res.data?.cebo).toMatchObject({ seboKg: 8, bonesKg: 2.5 })
    expect(res.data?.cebo.entries.map(entry => entry.id)).toEqual(['sebo-1'])
  })

  it('rechaza un payload malformado', async () => {
    const res = await getHandler()(null, { storeId: '' })
    expect(res.ok).toBe(false)
    expect(res.code).toBe('INVALID_PAYLOAD')
  })

  it('rechaza a una cajera', async () => {
    vi.mocked(getActiveSession).mockReturnValue({ ...ADMIN, role: 'cashier' } as unknown as ReturnType<typeof getActiveSession>)
    const week = mondayWeekRange(0)
    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(false)
    expect(res.code).toBe('FORBIDDEN')
  })

  it('rechaza si no hay sesión', async () => {
    vi.mocked(getActiveSession).mockReturnValue(null)
    const week = mondayWeekRange(0)
    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(false)
    expect(res.code).toBe('NO_SESSION')
  })

  it('rechaza un local que no existe', async () => {
    const week = mondayWeekRange(0)
    const res = await getHandler()(null, { storeId: 'no-esta', startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(false)
    expect(res.code).toBe('NOT_FOUND')
  })

  it('devuelve la ficha de ese local y solo las medias reses', async () => {
    const week = mondayWeekRange(-30)
    db.insert(shifts).values({
      id: 'shift-aqui',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: week.startIso,
      closedAt: week.endInclusiveYmd + 'T18:00:00.000Z',
      openingCash: 1000,
      cashLeft: 200,
      deliveredAmount: 800,
      soldTotal: 5000,
      cashTotal: 3000,
      cardWalletTotal: 1500,
      debtTotal: 500,
      expenseTotal: 100,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: week.startIso,
      openedLocally: false,
    }).run()
    db.insert(shifts).values({
      id: 'shift-otro',
      storeId: OTHER_STORE,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: week.startIso,
      closedAt: week.startIso,
      openingCash: 0,
      soldTotal: 999,
      cashTotal: 999,
      cardWalletTotal: 0,
      debtTotal: 0,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: week.startIso,
    }).run()
    db.insert(merchandiseIntakes).values({
      id: 'ing-1',
      storeId: STORE_ID,
      shiftId: 'shift-aqui',
      paymentKind: 'none',
      paidAmount: 0,
      debtAmount: 0,
      providerName: 'Frigorífico',
      createdBy: USER_ID,
      createdAt: week.startIso,
      status: 'confirmed',
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-res',
      intakeId: 'ing-1',
      rubroId: 'rubro_media_res',
      rubroName: 'Media res',
      template: 'pieces_weight',
      sortOrder: 0,
      count: 2,
      netKg: 80,
      weightsJson: '[40,40]',
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-pollo',
      intakeId: 'ing-1',
      rubroId: 'rubro_pollo_entero',
      rubroName: 'Pollo',
      template: 'packs',
      sortOrder: 1,
      count: 1,
      netKg: 10,
      weightsJson: '[10]',
    }).run()

    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    expect(res.data?.shifts.map(shift => shift.id)).toEqual(['shift-aqui'])
    expect(res.data?.shifts[0]?.soldTotal).toBe(5000)
    expect(res.data?.shifts[0]?.cashierName).toBe('Ana')
    expect(res.data?.visits).toHaveLength(1)
    expect(res.data?.visits[0]?.count).toBe(2)
    expect(res.data?.visits[0]?.kg).toBe(80)
    expect(res.data?.visits[0]?.cost).toBeNull()
    expect(res.data?.purchases?.[0]?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ mediaRes: true, costTotal: 0 }),
      expect.objectContaining({ mediaRes: false, costTotal: 0 }),
    ]))
    expect(res.data?.shifts[0]?.providerExpenseTotal).toBeNull()
    expect(res.data?.chicken).toEqual([expect.objectContaining({ crates: 1, grossKg: 10 })])
    expect(pullMerchandiseIntakesForStoreWeek).not.toHaveBeenCalled()
  })

  it('un ingreso del domingo a las 22 hora Argentina entra en esa semana', async () => {
    const at = new Date('2026-11-15T22:00:00.000-03:00')
    const stored = at.toISOString()
    const week = mondayWeekContaining(at)
    const next = mondayWeekContaining('2026-11-16T12:00:00.000-03:00')
    db.insert(shifts).values({
      id: 'shift-domingo',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'evening',
      startedAt: stored,
      closedAt: stored,
      openingCash: 0,
      soldTotal: 0,
      cashTotal: 0,
      cardWalletTotal: 0,
      debtTotal: 0,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: stored,
      providerExpenseTotal: 0,
    }).run()
    db.insert(merchandiseIntakes).values({
      id: 'ing-domingo',
      storeId: STORE_ID,
      shiftId: 'shift-domingo',
      paymentKind: 'none',
      paidAmount: 0,
      debtAmount: 0,
      providerName: 'Frigorífico',
      createdBy: USER_ID,
      createdAt: stored,
      status: 'confirmed',
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-domingo',
      intakeId: 'ing-domingo',
      rubroId: 'rubro_vacio',
      rubroName: 'Vacío',
      template: 'weight',
      sortOrder: 0,
      count: 1,
      netKg: 8,
      costTotal: 1_000,
      moneyRole: 'payable',
    }).run()

    const thisWeek = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(thisWeek.ok).toBe(true)
    expect(thisWeek.data?.purchases?.reduce((sum, row) => sum + row.lines.reduce((lineSum, line) => lineSum + line.costTotal, 0), 0)).toBe(1_000)

    const following = await getHandler()(null, { storeId: STORE_ID, startIso: next.startIso, endIso: next.endIso })
    expect(following.ok).toBe(true)
    expect(following.data?.purchases ?? []).toHaveLength(0)
  })

  it('la media res con monto suma a compras en la semana del ingreso y sin monto no tiene precio', async () => {
    const at = new Date('2026-11-15T22:00:00.000-03:00')
    const stored = at.toISOString()
    const week = mondayWeekContaining(at)
    const next = mondayWeekContaining('2026-11-16T12:00:00.000-03:00')
    db.insert(shifts).values({
      id: 'shift-media',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'evening',
      startedAt: stored,
      closedAt: stored,
      openingCash: 0,
      soldTotal: 1_000,
      cashTotal: 1_000,
      cardWalletTotal: 0,
      debtTotal: 0,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: stored,
      providerExpenseTotal: 0,
    }).run()
    db.insert(merchandiseIntakes).values([
      {
        id: 'ing-con-monto',
        storeId: STORE_ID,
        shiftId: 'shift-media',
        paymentKind: 'none',
        paidAmount: 0,
        debtAmount: 0,
        providerName: 'Frigorífico',
        createdBy: USER_ID,
        createdAt: stored,
        status: 'confirmed',
      },
      {
        id: 'ing-sin-monto',
        storeId: STORE_ID,
        shiftId: 'shift-media',
        paymentKind: 'none',
        paidAmount: 0,
        debtAmount: 0,
        providerName: 'Frigorífico',
        createdBy: USER_ID,
        createdAt: stored,
        status: 'confirmed',
      },
    ]).run()
    db.insert(merchandiseIntakeLines).values([
      {
        id: 'line-con-monto',
        intakeId: 'ing-con-monto',
        rubroId: 'rubro_media_res',
        rubroName: 'Media res',
        template: 'pieces_weight',
        sortOrder: 0,
        count: 1,
        netKg: 100,
        weightsJson: '[100]',
        costTotal: 450_000,
        moneyRole: 'informed',
      },
      {
        id: 'line-sin-monto',
        intakeId: 'ing-sin-monto',
        rubroId: 'rubro_media_res',
        rubroName: 'Media res',
        template: 'pieces_weight',
        sortOrder: 0,
        count: 1,
        netKg: 90,
        weightsJson: '[90]',
        costTotal: 0,
        moneyRole: 'none',
      },
    ]).run()

    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    if (!res.ok || !res.data) return
    const account = coverageAccount({
      fichas: res.data.shifts.map(shift => ({
        soldTotal: shift.soldTotal,
        expenseTotal: shift.expenseTotal,
        providerExpenseTotal: shift.providerExpenseTotal ?? null,
      })),
      intakes: res.data.purchases ?? [],
    })
    expect(account.purchases).toBe(450_000)
    expect(account.mediaResWithoutPrice).toBe(1)
    expect(res.data.visits.find(visit => visit.id === 'ing-con-monto')?.cost).toBe(450_000)
    expect(res.data.visits.find(visit => visit.id === 'ing-sin-monto')?.cost).toBeNull()
    expect(db.select().from(expenses).all()).toHaveLength(0)
    expect(db.select().from(debtEvents).all()).toHaveLength(0)

    const following = await getHandler()(null, { storeId: STORE_ID, startIso: next.startIso, endIso: next.endIso })
    expect(following.ok).toBe(true)
    expect(following.data?.purchases ?? []).toHaveLength(0)
  })

  it('arma la cuenta con las líneas y la ficha, sin leer gastos', async () => {
    const week = mondayWeekRange(-30)
    db.insert(shifts).values({
      id: 'shift-cuenta',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: week.startIso,
      closedAt: week.startIso,
      openingCash: 0,
      soldTotal: 10_000,
      cashTotal: 10_000,
      cardWalletTotal: 0,
      debtTotal: 0,
      expenseTotal: 1_600,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: week.startIso,
      providerExpenseTotal: 800,
    }).run()
    db.insert(merchandiseIntakes).values({
      id: 'ing-cuenta',
      storeId: STORE_ID,
      shiftId: 'shift-cuenta',
      paymentKind: 'on_account',
      paidAmount: 0,
      debtAmount: 500,
      providerName: 'Frigorífico',
      createdBy: USER_ID,
      createdAt: week.startIso,
      status: 'confirmed',
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-costo',
      intakeId: 'ing-cuenta',
      rubroId: 'rubro_vacio',
      rubroName: 'Vacío',
      template: 'weight',
      sortOrder: 0,
      count: 1,
      netKg: 10,
      costTotal: 500,
      moneyRole: 'payable',
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-media',
      intakeId: 'ing-cuenta',
      rubroId: 'rubro_media_res',
      rubroName: 'Media res',
      template: 'pieces_weight',
      sortOrder: 1,
      count: 2,
      netKg: 80,
      weightsJson: '[40,40]',
      costTotal: 0,
      moneyRole: 'none',
    }).run()

    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    if (!res.ok || !res.data) return
    expect(db.select().from(expenses).all()).toHaveLength(0)
    expect(res.data.visits[0]?.cost).toBeNull()
    expect(res.data.shifts[0]?.providerExpenseTotal).toBe(800)
    const account = coverageAccount({
      fichas: res.data.shifts.map(shift => ({
        soldTotal: shift.soldTotal,
        expenseTotal: shift.expenseTotal,
        providerExpenseTotal: shift.providerExpenseTotal ?? null,
      })),
      intakes: res.data.purchases,
    })
    expect(account.purchases).toBe(500)
    expect(account.otherExpenses).toBe(800)
    expect((account.otherExpenses ?? 0) + account.purchases).toBe(1_300)
    expect(account.mediaResWithoutPrice).toBe(1)
    expect(account.sales).toBe(10_000)
  })

  it('suma el cajón de pollo y la media res del catálogo, y deja afuera el corte por kilo', async () => {
    const week = mondayWeekRange(-30)
    db.insert(shifts).values({
      id: 'shift-pollo',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: week.startIso,
      closedAt: week.startIso,
      openingCash: 0,
    }).run()
    db.insert(merchandiseIntakes).values({
      id: 'ing-pollo',
      storeId: STORE_ID,
      shiftId: 'shift-pollo',
      paymentKind: 'none',
      paidAmount: 0,
      debtAmount: 0,
      providerName: 'Avícola',
      createdBy: USER_ID,
      createdAt: week.startIso,
      status: 'confirmed',
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-cajon',
      intakeId: 'ing-pollo',
      rubroId: 'custom:cajon de pollo',
      rubroName: 'Cajón de Pollo',
      nameKey: 'cajon de pollo',
      template: 'pieces_weight',
      costUnit: 'pack',
      packCount: 15,
      sortOrder: 0,
      count: 15,
      grossKg: 304.3,
      netKg: 304.3,
      weightsJson: null,
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-mila',
      intakeId: 'ing-pollo',
      rubroId: 'prod-mila',
      rubroName: 'Milanesa de pollo',
      nameKey: 'milanesa de pollo',
      template: 'weight',
      costUnit: 'kg',
      sortOrder: 1,
      count: 1,
      netKg: 4,
      weightsJson: '[4]',
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-catalogo',
      intakeId: 'ing-pollo',
      rubroId: 'prod-media-res',
      rubroName: 'Media res',
      nameKey: 'media res',
      template: 'pieces_weight',
      sortOrder: 2,
      count: 2,
      netKg: 188,
      weightsJson: null,
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-corte',
      intakeId: 'ing-pollo',
      rubroId: 'prod-asado',
      rubroName: 'Asado media res',
      nameKey: 'asado media res',
      template: 'weight',
      costUnit: 'kg',
      sortOrder: 3,
      count: 1,
      netKg: 6.5,
      weightsJson: '[6.5]',
    }).run()

    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    expect(res.data?.chicken).toEqual([expect.objectContaining({
      providerName: 'Avícola',
      crates: 15,
      grossKg: 304.3,
    })])
    expect(res.data?.visits).toEqual([expect.objectContaining({ count: 2, kg: 188, pieces: [] })])
    expect(pullMerchandiseIntakesForStoreWeek).not.toHaveBeenCalled()
  })

  it('deja el total de la ficha si las filas no coinciden, y no inventa desglose sin filas', async () => {
    const week = mondayWeekRange(-30)
    const at = week.startIso
    db.insert(shifts).values({
      id: 'shift-distinto',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: at,
      closedAt: at,
      openingCash: 0,
      soldTotal: 5000,
      cashTotal: 0,
      cardWalletTotal: 5000,
      debtTotal: 0,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: at,
      openedLocally: true,
    }).run()
    db.insert(shifts).values({
      id: 'shift-solo',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'evening',
      startedAt: at,
      closedAt: at,
      openingCash: 0,
      soldTotal: 2000,
      cashTotal: 0,
      cardWalletTotal: 2000,
      debtTotal: 0,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: at,
    }).run()
    db.insert(sales).values({
      id: 'sale-distinto',
      storeId: STORE_ID,
      shiftId: 'shift-distinto',
      total: 1000,
      status: 'confirmed',
      createdAt: at,
      createdBy: USER_ID,
    }).run()
    db.insert(salePayments).values({
      id: 'pay-distinto',
      saleId: 'sale-distinto',
      paymentMethod: 'debit',
      amount: 1000,
      createdAt: at,
      createdBy: USER_ID,
    }).run()

    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    const distinto = res.data?.shifts.find(shift => shift.id === 'shift-distinto')
    const solo = res.data?.shifts.find(shift => shift.id === 'shift-solo')
    expect(distinto?.cardWalletTotal).toBe(5000)
    expect(distinto?.paymentSplit).toEqual({ debit: 1000, wallet: 0, credit: 0 })
    expect(solo?.cardWalletTotal).toBe(2000)
    expect(solo?.paymentSplit).toBeNull()
  })

  it('devuelve los gastos de los turnos del rango y no arma filas que no están', async () => {
    const week = mondayWeekRange(-30)
    const at = week.startIso
    db.insert(shifts).values({
      id: 'shift-gastos',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: at,
      closedAt: at,
      openingCash: 0,
      soldTotal: 0,
      cashTotal: 0,
      cardWalletTotal: 0,
      debtTotal: 0,
      expenseTotal: 300,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: at,
    }).run()
    db.insert(shifts).values({
      id: 'shift-sin-filas',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'evening',
      startedAt: at,
      closedAt: at,
      openingCash: 0,
      soldTotal: 0,
      cashTotal: 0,
      cardWalletTotal: 0,
      debtTotal: 0,
      expenseTotal: 800,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: at,
    }).run()
    db.insert(shifts).values({
      id: 'shift-otro-fuera',
      storeId: OTHER_STORE,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: at,
      openingCash: 0,
    }).run()
    db.insert(expenses).values([
      { id: 'exp-hielo', storeId: STORE_ID, shiftId: 'shift-gastos', concept: 'Hielo', amount: 100, kind: 'expense', createdAt: at, createdBy: USER_ID },
      { id: 'exp-vale', storeId: STORE_ID, shiftId: 'shift-gastos', concept: 'Vale: Ana', amount: 200, kind: 'expense', createdAt: at, createdBy: USER_ID },
      { id: 'exp-aporte', storeId: STORE_ID, shiftId: 'shift-gastos', concept: 'Aporte', amount: 999, kind: 'inject', injectReason: 'aporte', createdAt: at, createdBy: USER_ID },
      { id: 'exp-otro', storeId: OTHER_STORE, shiftId: 'shift-otro-fuera', concept: 'Ajeno', amount: 50, kind: 'expense', createdAt: at, createdBy: USER_ID },
    ]).run()

    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    expect(res.data?.expenses.map(row => row.id).sort()).toEqual(['exp-aporte', 'exp-hielo', 'exp-vale'])
    const view = summarizeExpenses(res.data?.expenses ?? [], res.data?.shifts ?? [])
    expect(view.rows.map(row => row.concept)).toEqual(['Hielo', 'Vale: Ana'])
    expect(view.rowTotal).toBe(300)
    expect(view.gap).toMatchObject({ difference: 800, shiftIds: ['shift-sin-filas'] })
  })

  it('la semana en curso se vuelve a pedir aunque ya esté marcada', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const week = mondayWeekRange(0)
    db.insert(merchWeekPulls).values({
      storeId: STORE_ID,
      weekStartIso: week.startIso,
      pulledAt: '2020-01-01T00:00:00.000Z',
    }).run()
    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    expect(pullMerchandiseIntakesForStoreWeek).toHaveBeenCalledWith(
      'tenant-test',
      STORE_ID,
      week.startIso,
      week.endIso,
    )
  })

  it('una semana cerrada ya marcada no se vuelve a bajar', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const week = mondayWeekRange(-30)
    // Se bajó cuando la semana ya había terminado.
    db.insert(merchWeekPulls).values({
      storeId: STORE_ID,
      weekStartIso: week.startIso,
      pulledAt: week.endIso,
    }).run()
    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    expect(pullMerchandiseIntakesForStoreWeek).not.toHaveBeenCalled()
    const mark = db.select().from(merchWeekPulls).where(eq(merchWeekPulls.storeId, STORE_ID)).all()
    expect(mark).toHaveLength(1)
    expect(mark[0]?.pulledAt).toBe(week.endIso)
  })

  it('una semana marcada antes de terminar se vuelve a pedir, y una semana futura no se pide', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const past = mondayWeekRange(-3)
    const future = mondayWeekRange(2)
    // Marcadas cuando todavía no habían pasado (el mes de antes las incluía).
    const early = new Date(Date.parse(past.startIso) - 7 * 86_400_000).toISOString()
    db.insert(merchWeekPulls).values({ storeId: STORE_ID, weekStartIso: past.startIso, pulledAt: early }).run()
    db.insert(summaryWeekPulls).values({ storeId: STORE_ID, weekStartIso: past.startIso, pulledAt: early }).run()

    const res = await getHandler()(null, { storeId: STORE_ID, startIso: past.startIso, endIso: future.endIso })
    expect(res.ok).toBe(true)
    const shiftWeeks = vi.mocked(fetchRemoteSummaryShifts).mock.calls.map(call => call[1])
    const merchWeeks = vi.mocked(pullMerchandiseIntakesForStoreWeek).mock.calls.map(call => call[2])
    expect(shiftWeeks).toContain(past.startIso)
    expect(merchWeeks).toContain(past.startIso)
    expect(shiftWeeks).not.toContain(future.startIso)
    expect(merchWeeks).not.toContain(future.startIso)
    expect(shiftWeeks).not.toContain(mondayWeekRange(1).startIso)
    // La marca nueva ya es de después del fin de la semana: la próxima vez no se pide.
    const mark = db.select().from(summaryWeekPulls).where(eq(summaryWeekPulls.weekStartIso, past.startIso)).get()
    expect(mark && mark.pulledAt >= past.endIso).toBe(true)
  })

  it('octubre incluye el 21, el 22 y el 1/11, y deja afuera el 1 al 4', async () => {
    const october = summaryMonthSpan(2026, 10)
    const rows: { id: string; ymd: string; sold: number; shiftType: 'morning' | 'evening'; hour: number }[] = [
      { id: 'oct-01', ymd: '2026-10-01', sold: 1, shiftType: 'evening', hour: 18 },
      { id: 'oct-04', ymd: '2026-10-04', sold: 2, shiftType: 'evening', hour: 18 },
      { id: 'oct-21', ymd: '2026-10-21', sold: 2_853_219, shiftType: 'evening', hour: 18 },
      { id: 'oct-22-m', ymd: '2026-10-22', sold: 2_803_899, shiftType: 'morning', hour: 9 },
      { id: 'oct-22-t', ymd: '2026-10-22', sold: 2_141_692, shiftType: 'evening', hour: 18 },
      { id: 'nov-01', ymd: '2026-11-01', sold: 7, shiftType: 'morning', hour: 9 },
      { id: 'nov-02', ymd: '2026-11-02', sold: 9, shiftType: 'evening', hour: 18 },
    ]
    for (const row of rows) {
      const startedAt = new Date(`${row.ymd}T${String(row.hour).padStart(2, '0')}:00:00.000-03:00`).toISOString()
      db.insert(shifts).values({
        id: row.id,
        storeId: STORE_ID,
        userId: USER_ID,
        shiftType: row.shiftType,
        startedAt,
        closedAt: new Date(`${row.ymd}T21:00:00.000-03:00`).toISOString(),
        openingCash: 0,
        soldTotal: row.sold,
        cashTotal: row.sold,
        cardWalletTotal: 0,
        debtTotal: 0,
        expenseTotal: 0,
        contributionTotal: 0,
        walletCashTotal: 0,
        moneySnapshottedAt: startedAt,
        openedLocally: false,
      }).run()
    }

    const res = await getHandler()(null, {
      storeId: STORE_ID,
      startIso: october.startIso,
      endIso: october.endIso,
    })
    expect(res.ok).toBe(true)
    const ids = (res.data?.shifts ?? []).map(shift => shift.id).sort()
    expect(ids).toEqual(['nov-01', 'oct-21', 'oct-22-m', 'oct-22-t'])
    const view = summaryMoneyView(res.data?.shifts ?? [])
    expect(view.boxes).toHaveLength(4)
    expect(view.lines[0]?.amount).toBe(2_853_219 + 2_803_899 + 2_141_692 + 7)
    expect(new Set(view.boxes.map(row => row.cashierName))).toEqual(new Set(['Ana']))
  })

  it('completa lo pagado a proveedores que la ficha no trae y no lo vuelve a pedir', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const week = mondayWeekRange(-2)
    const base = {
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning' as const,
      openingCash: 0,
      cashTotal: 0,
      cardWalletTotal: 0,
      debtTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: week.startIso,
      openedLocally: false,
      providerExpenseTotal: null,
    }
    const day1 = new Date(Date.parse(week.startIso) + 12 * 3_600_000).toISOString()
    const day2 = new Date(Date.parse(week.startIso) + 36 * 3_600_000).toISOString()
    // Turno sin gastos: cero sin leer nada.
    db.insert(shifts).values({ ...base, id: 'sin-gastos', startedAt: day1, closedAt: day1, soldTotal: 0, expenseTotal: 0 }).run()
    // Turno con gastos y sin el número: se pide a la nube una vez.
    db.insert(shifts).values({ ...base, id: 'con-gastos', startedAt: day2, closedAt: day2, soldTotal: 3_000_000, expenseTotal: 2_700_000 }).run()
    vi.mocked(fetchRemoteProviderExpenseTotals).mockResolvedValue(new Map([['con-gastos', 2_700_000]]))

    const payload = { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso }
    const res = await getHandler()(null, payload)
    expect(res.ok).toBe(true)
    expect(fetchRemoteProviderExpenseTotals).toHaveBeenCalledTimes(1)
    expect(fetchRemoteProviderExpenseTotals).toHaveBeenCalledWith(['con-gastos'])
    const byId = new Map((res.data?.shifts ?? []).map(shift => [shift.id, shift]))
    expect(byId.get('sin-gastos')?.providerExpenseTotal).toBe(0)
    expect(byId.get('con-gastos')?.providerExpenseTotal).toBe(2_700_000)
    const account = coverageAccount({
      fichas: (res.data?.shifts ?? []).map(shift => ({
        soldTotal: shift.soldTotal,
        expenseTotal: shift.expenseTotal,
        providerExpenseTotal: shift.providerExpenseTotal ?? null,
      })),
      intakes: [],
    })
    expect(account.shiftsLeftOut).toBe(0)
    expect(account.sales).toBe(3_000_000)
    expect(account.otherExpenses).toBe(0)
    expect(db.select().from(shifts).where(eq(shifts.id, 'con-gastos')).get()?.providerExpenseTotal).toBe(2_700_000)

    await getHandler()(null, payload)
    expect(fetchRemoteProviderExpenseTotals).toHaveBeenCalledTimes(1)
  })

  it('suma los turnos remotos del mismo local aunque esta PC solo tenga uno', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const october = summaryMonthSpan(2026, 10)
    const startedAt = new Date('2026-10-22T18:00:00.000-03:00').toISOString()
    db.insert(shifts).values({
      id: 'oct-22-t',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'evening',
      startedAt,
      closedAt: new Date('2026-10-22T21:00:00.000-03:00').toISOString(),
      openingCash: 0,
      soldTotal: 2_141_692,
      cashTotal: 2_141_692,
      cardWalletTotal: 0,
      debtTotal: 0,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: startedAt,
      openedLocally: false,
    }).run()
    vi.mocked(fetchRemoteSummaryShifts).mockResolvedValue([
      remoteCard('oct-22-t', '2026-10-22T18:00:00.000-03:00', 'evening', 2_141_692),
      remoteCard('oct-22-m', '2026-10-22T09:00:00.000-03:00', 'morning', 2_803_899),
      remoteCard('oct-21', '2026-10-21T18:00:00.000-03:00', 'evening', 2_853_219),
    ])

    const res = await getHandler()(null, {
      storeId: STORE_ID,
      startIso: october.startIso,
      endIso: october.endIso,
    })
    expect(res.ok).toBe(true)
    expect(res.data?.warning ?? '').not.toMatch(/Puede faltar plata/)
    const view = summaryMoneyView(res.data?.shifts ?? [])
    expect(view.boxes.map(row => row.id).sort()).toEqual(['oct-21', 'oct-22-m', 'oct-22-t'])
    expect(view.lines[0]?.amount).toBe(2_141_692 + 2_803_899 + 2_853_219)
  })

  it('completa la plata de ayer y no trata el turno de hoy sin ficha como cero', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const today = civilYmd(new Date())
    const yesterday = addDaysYmd(today, -1)
    const yStart = new Date(`${yesterday}T15:00:00.000-03:00`).toISOString()
    const yEnd = new Date(`${yesterday}T21:00:00.000-03:00`).toISOString()
    const tStart = new Date(`${today}T15:00:00.000-03:00`).toISOString()
    const tEnd = new Date(`${today}T21:00:00.000-03:00`).toISOString()
    vi.mocked(fetchRemoteSummaryShifts).mockResolvedValue([
      remoteCard('ayer', yStart, 'evening', null, yEnd),
      remoteCard('hoy', tStart, 'morning', null, tEnd),
    ])
    vi.mocked(fetchRemoteShiftMoney).mockResolvedValue(new Map([[
      'ayer',
      {
        ...parts(5_000),
        paymentSplit: { debit: 100, wallet: 0, credit: 0 },
        soldHoursJson: JSON.stringify([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      },
    ]]))

    const res = await getHandler()(null, {
      storeId: STORE_ID,
      startIso: new Date(`${yesterday}T00:00:00.000-03:00`).toISOString(),
      endIso: new Date(`${addDaysYmd(today, 1)}T00:00:00.000-03:00`).toISOString(),
    })
    expect(res.ok).toBe(true)
    const byId = new Map((res.data?.shifts ?? []).map(shift => [shift.id, shift]))
    expect(byId.get('ayer')?.soldTotal).toBe(5_000)
    expect(byId.get('ayer')?.cardWalletTotal).toBe(0)
    expect(byId.get('ayer')?.paymentSplit).toEqual({ debit: 100, wallet: 0, credit: 0 })
    expect(byId.get('hoy')?.soldTotal).toBeNull()
    expect(byId.get('ayer')?.soldHours?.[12]).toEqual({ hour: 12, amount: 5000, saleCount: 1 })
    expect(byId.get('hoy')?.soldHours ?? null).toBeNull()
    expect(fetchRemoteShiftMoney).toHaveBeenCalledWith(['ayer'], { ayer: yStart })
    expect(writeRemoteShiftMoney).toHaveBeenCalledWith('ayer', expect.objectContaining({
      soldTotal: 5_000,
      cardWalletTotal: 0,
      paymentSplit: { debit: 100, wallet: 0, credit: 0 },
      soldHoursJson: JSON.stringify([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    }), expect.any(String))
    const view = summaryMoneyView(res.data?.shifts ?? [])
    expect(view.lines[0]?.amount).toBe(5_000)
    expect(view.boxes).toHaveLength(2)
    expect(view.boxes.find(row => row.id === 'hoy')?.box.kind).toBe('pending')
  })

  it('un mes con fichas completas no lee ventas ni gastos', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const october = summaryMonthSpan(2026, 10)
    vi.mocked(fetchRemoteSummaryShifts).mockImplementation(async (_store, start) => [
      remoteCard(`ficha-${start}`, start, 'morning', 1000),
    ])
    const res = await getHandler()(null, {
      storeId: STORE_ID,
      startIso: october.startIso,
      endIso: october.endIso,
    })
    expect(res.ok).toBe(true)
    expect(fetchRemoteShiftMoney).not.toHaveBeenCalled()
    expect(res.data?.shifts.length).toBeGreaterThan(0)
    expect(res.data?.shifts.every(shift => shift.paymentSplit == null)).toBe(true)
    expect(res.data?.shifts.every(shift => shift.cardWalletTotal === 0)).toBe(true)
  })

  it('usa el desglose de la ficha sin ajustarlo y sin leer las filas', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const week = mondayWeekRange(-8)
    vi.mocked(fetchRemoteSummaryShifts).mockResolvedValue([
      remoteCard('con-corte', week.startIso, 'morning', 5000, undefined, { debit: 1000, wallet: 0, credit: 0 }),
    ])
    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    expect(fetchRemoteShiftMoney).not.toHaveBeenCalled()
    const card = res.data?.shifts.find(shift => shift.id === 'con-corte')
    expect(card?.cardWalletTotal).toBe(0)
    expect(card?.paymentSplit).toEqual({ debit: 1000, wallet: 0, credit: 0 })
  })

  it('la ficha remota trae las horas y abrir el resumen no lee ventas', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const week = mondayWeekRange(-8)
    const hours = JSON.stringify([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    db.insert(shifts).values({
      id: 'con-horas',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: week.startIso,
      closedAt: week.startIso,
      openingCash: 0,
      soldTotal: 4000,
      cashTotal: 4000,
      cardWalletTotal: 0,
      debtTotal: 0,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: week.startIso,
      openedLocally: false,
    }).run()
    vi.mocked(fetchRemoteSummaryShifts).mockResolvedValue([
      remoteCard('con-horas', week.startIso, 'morning', 4000, undefined, null, hours),
      remoteCard('vieja', week.endInclusiveYmd + 'T18:00:00.000Z', 'evening', 1000),
    ])

    const range = { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso }
    const res = await getHandler()(null, range)
    expect(res.ok).toBe(true)
    expect(fetchRemoteShiftMoney).not.toHaveBeenCalled()
    const byId = new Map((res.data?.shifts ?? []).map(shift => [shift.id, shift]))
    expect(byId.get('con-horas')?.soldHours?.[10]).toEqual({ hour: 10, amount: 4000, saleCount: 1 })
    expect(byId.get('con-horas')?.soldHours).toHaveLength(24)
    expect(byId.get('vieja')?.soldHours ?? null).toBeNull()
    const cached = db.select().from(summaryShiftCache).where(eq(summaryShiftCache.id, 'con-horas')).get()
    expect(cached?.soldHoursJson).toBe(hours)
    const oldCached = db.select().from(summaryShiftCache).where(eq(summaryShiftCache.id, 'vieja')).get()
    expect(oldCached?.soldHoursJson ?? null).toBeNull()

    vi.mocked(fetchRemoteSummaryShifts).mockClear()
    vi.mocked(fetchRemoteShiftMoney).mockClear()
    const second = await getHandler()(null, range)
    expect(second.ok).toBe(true)
    expect(fetchRemoteSummaryShifts).not.toHaveBeenCalled()
    expect(fetchRemoteShiftMoney).not.toHaveBeenCalled()
    const again = second.data?.shifts.find(shift => shift.id === 'con-horas')
    expect(again?.soldHours?.[10]?.amount).toBe(4000)
  })

  it('si no se pueden leer los turnos remotos no devuelve el total de uno solo', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const week = mondayWeekRange(0)
    db.insert(shifts).values({
      id: 'solo-local',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'evening',
      startedAt: week.startIso,
      closedAt: week.startIso,
      openingCash: 0,
      soldTotal: 100,
      cashTotal: 100,
      cardWalletTotal: 0,
      debtTotal: 0,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: week.startIso,
      openedLocally: false,
    }).run()
    vi.mocked(fetchRemoteSummaryShifts).mockRejectedValue(new Error('failed-precondition'))
    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(false)
    expect(res.data).toBeUndefined()
  })

  it('una ficha ya escrita no se recalcula al abrir el resumen', async () => {
    const week = mondayWeekRange(-4)
    db.insert(shifts).values({
      id: 'viejo',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'evening',
      startedAt: week.startIso,
      closedAt: week.startIso,
      openingCash: 0,
      soldTotal: 1000,
      cashTotal: 800,
      cardWalletTotal: 0,
      debtTotal: 190000,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: week.startIso,
      openedLocally: true,
    }).run()
    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    expect(res.data?.shifts[0]?.debtTotal).toBe(190000)
    const row = db.select().from(shifts).where(eq(shifts.id, 'viejo')).get()
    expect(row?.debtTotal).toBe(190000)
    expect(row?.soldTotal).toBe(1000)
  })

  it('el recálculo guarda las 24 horas sin leer ventas en Firestore', async () => {
    const week = mondayWeekRange(-4)
    db.insert(shifts).values({
      id: 'sin-ficha',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: week.startIso,
      closedAt: week.startIso,
      openingCash: 0,
      openedLocally: true,
    }).run()
    db.insert(sales).values({
      id: 'sale-hora',
      storeId: STORE_ID,
      shiftId: 'sin-ficha',
      total: 1500,
      status: 'confirmed',
      createdAt: week.startIso,
      createdBy: USER_ID,
    }).run()

    const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
    expect(res.ok).toBe(true)
    expect(fetchRemoteShiftMoney).not.toHaveBeenCalled()
    const row = db.select().from(shifts).where(eq(shifts.id, 'sin-ficha')).get()
    const hours = JSON.parse(row?.soldHoursJson ?? 'null') as number[]
    expect(hours).toHaveLength(24)
    expect(hours.reduce((acc, amount) => acc + amount, 0)).toBe(1500)
    expect(row?.soldTotal).toBe(1500)
  })

  it('abrir dos veces una semana cerrada no vuelve a bajar los turnos, y corregir refresca solo esa semana', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const older = mondayWeekRange(-6)
    const newer = mondayWeekRange(-5)
    vi.mocked(fetchRemoteSummaryShifts).mockImplementation(async (_store, start) => {
      if (start === older.startIso) return [remoteCard('vieja', older.startIso, 'evening', 1000)]
      if (start === newer.startIso) return [remoteCard('menos-vieja', newer.startIso, 'morning', 2000)]
      return []
    })
    const range = { storeId: STORE_ID, startIso: older.startIso, endIso: newer.endIso }
    const first = await getHandler()(null, range)
    expect(first.ok).toBe(true)
    expect(fetchRemoteSummaryShifts).toHaveBeenCalledTimes(2)

    vi.mocked(fetchRemoteSummaryShifts).mockClear()
    const second = await getHandler()(null, range)
    expect(second.ok).toBe(true)
    expect(fetchRemoteSummaryShifts).not.toHaveBeenCalled()
    expect(summaryMoneyView(second.data?.shifts ?? []).lines[0]?.amount).toBe(3000)

    const { invalidateSummaryWeek } = await import('../../summary/summaryWeekCache')
    invalidateSummaryWeek(db as unknown as ReturnType<typeof getDb>, STORE_ID, older.startIso)
    vi.mocked(fetchRemoteSummaryShifts).mockClear()
    const third = await getHandler()(null, range)
    expect(third.ok).toBe(true)
    expect(vi.mocked(fetchRemoteSummaryShifts).mock.calls.map(call => call[1])).toEqual([older.startIso])
    expect(summaryMoneyView(third.data?.shifts ?? []).lines[0]?.amount).toBe(3000)
  })

  it('la semana en curso se vuelve a pedir al entrar', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const week = mondayWeekRange(0)
    vi.mocked(fetchRemoteSummaryShifts).mockResolvedValue([])
    const range = { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso }
    expect((await getHandler()(null, range)).ok).toBe(true)
    expect((await getHandler()(null, range)).ok).toBe(true)
    expect(fetchRemoteSummaryShifts).toHaveBeenCalledTimes(2)
    expect(fetchRemoteSummaryShifts).toHaveBeenCalledWith(STORE_ID, week.startIso, week.endIso)
  })

  it('los cobros salen de sqlite, incluido el que no tiene turno', async () => {
    const week = mondayWeekRange(-8)
    const now = week.startIso
    db.insert(shifts).values({
      id: 'shift-fiado',
      storeId: STORE_ID,
      userId: USER_ID,
      shiftType: 'morning',
      startedAt: week.startIso,
      closedAt: week.endInclusiveYmd + 'T18:00:00.000Z',
      openingCash: 0,
      soldTotal: 1000,
      cashTotal: 1000,
      cardWalletTotal: 0,
      debtTotal: 20_000,
      expenseTotal: 0,
      contributionTotal: 0,
      walletCashTotal: 0,
      moneySnapshottedAt: week.startIso,
      openedLocally: false,
    }).run()
    db.insert(customers).values({
      id: 'cust-fiado',
      storeId: STORE_ID,
      name: 'Cliente Fiado',
      active: true,
      createdAt: now,
      createdBy: USER_ID,
    }).run()
    db.insert(customers).values({
      id: 'cust-otro',
      storeId: STORE_ID,
      name: 'Cliente Anulado',
      active: true,
      createdAt: now,
      createdBy: USER_ID,
    }).run()
    db.insert(debtEvents).values([
      {
        id: 'de-created',
        customerId: 'cust-fiado',
        storeId: STORE_ID,
        eventType: 'created',
        amount: 20_000,
        createdAt: week.startIso,
        createdBy: USER_ID,
      },
      {
        id: 'de-paid',
        customerId: 'cust-fiado',
        storeId: STORE_ID,
        eventType: 'paid',
        amount: -5_000,
        shiftId: 'shift-fiado',
        createdAt: week.startIso,
        createdBy: USER_ID,
      },
      {
        id: 'de-partial',
        customerId: 'cust-fiado',
        storeId: STORE_ID,
        eventType: 'partial_payment',
        amount: -3_000,
        shiftId: null,
        createdAt: week.startIso,
        createdBy: USER_ID,
      },
      {
        id: 'de-fuera',
        customerId: 'cust-fiado',
        storeId: STORE_ID,
        eventType: 'paid',
        amount: -1_000,
        shiftId: null,
        createdAt: '2020-01-01T00:00:00.000Z',
        createdBy: USER_ID,
      },
      {
        id: 'de-cancel-local',
        customerId: 'cust-otro',
        storeId: STORE_ID,
        eventType: 'created',
        amount: 8_000,
        createdAt: week.startIso,
        createdBy: USER_ID,
      },
      {
        id: 'de-cancel-otro',
        customerId: 'cust-otro',
        storeId: OTHER_STORE,
        eventType: 'cancelled',
        amount: -8_000,
        createdAt: week.startIso,
        createdBy: USER_ID,
      },
    ]).run()

    const res = await getHandler()(null, {
      storeId: STORE_ID,
      startIso: week.startIso,
      endIso: week.endIso,
    })
    expect(res.ok).toBe(true)
    expect(res.data?.shifts[0]?.soldTotal).toBe(1000)
    expect(res.data?.fiado.debtNow).toBeNull()
    const collections = sumCollections(res.data?.fiado.payments ?? [])
    expect(collections.total).toBe(8_000)
    expect(collections.unshifted).toBe(3_000)
    expect(summaryMoneyView(res.data?.shifts ?? []).lines[0]?.amount).toBe(1000)

    db.insert(stores).values({
      id: 'vacio',
      name: 'Vacío',
      address: 'Calle 3',
      createdAt: now,
    }).run()
    const empty = await getHandler()(null, {
      storeId: 'vacio',
      startIso: week.startIso,
      endIso: week.endIso,
    })
    expect(empty.ok).toBe(true)
    expect(empty.data?.fiado).toEqual({ debtNow: null, payments: null })
  })

  it('la deuda de ahora se lee de la caché sin armar el resumen', async () => {
    const missing = await getFiadoNowHandler()(null, { storeId: '' })
    expect(missing.ok).toBe(false)
    expect(missing.code).toBe('INVALID_PAYLOAD')

    vi.mocked(getActiveSession).mockReturnValue({ ...ADMIN, role: 'cashier' } as unknown as ReturnType<typeof getActiveSession>)
    const forbidden = await getFiadoNowHandler()(null, { storeId: STORE_ID })
    expect(forbidden.ok).toBe(false)
    expect(forbidden.code).toBe('FORBIDDEN')

    vi.mocked(getActiveSession).mockReturnValue(ADMIN as unknown as ReturnType<typeof getActiveSession>)
    const empty = await getFiadoNowHandler()(null, { storeId: STORE_ID })
    expect(empty.ok).toBe(true)
    expect(empty.data?.debtNow).toBeNull()

    vi.mocked(getLiveCustomerPairs).mockReturnValue([{
      customerId: 'c1',
      storeId: STORE_ID,
      confirmed: true,
      checkpoint: {
        kind: 'customer',
        entityId: 'c1',
        storeId: STORE_ID,
        saldoAcumulado: 10_000,
        checkpointAt: { seconds: 50, nanos: 0 },
        foldedCount: 1,
      },
      events: [{
        id: 'pago',
        serverAt: { seconds: 80, nanos: 0 },
        customerEventType: 'partial_payment',
        amount: 3_000,
      }],
    }])
    const res = await getFiadoNowHandler()(null, { storeId: STORE_ID })
    expect(res.ok).toBe(true)
    expect(res.data?.debtNow).toBe(7_000)
    expect(fetchRemoteSummaryShifts).not.toHaveBeenCalled()
  })

  it('el fiado del período valida el payload y rechaza a la cajera', async () => {
    const week = mondayWeekRange(-8)
    const malformed = await getPeriodFiadoHandler()(null, { storeId: STORE_ID, startIso: week.endIso, endIso: week.startIso })
    expect(malformed.ok).toBe(false)
    expect(malformed.code).toBe('INVALID_PAYLOAD')

    vi.mocked(getActiveSession).mockReturnValue({ ...ADMIN, role: 'cashier' } as unknown as ReturnType<typeof getActiveSession>)
    const forbidden = await getPeriodFiadoHandler()(null, {
      storeId: STORE_ID,
      startIso: week.startIso,
      endIso: week.endIso,
    })
    expect(forbidden.ok).toBe(false)
    expect(forbidden.code).toBe('FORBIDDEN')
    expect(loadPeriodFiado).not.toHaveBeenCalled()

    vi.mocked(getActiveSession).mockReturnValue(ADMIN as unknown as ReturnType<typeof getActiveSession>)
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    vi.mocked(loadPeriodFiado).mockResolvedValue({
      newDebt: null,
      collections: null,
      unshifted: null,
      incomplete: true,
    })
    const capped = await getPeriodFiadoHandler()(null, {
      storeId: STORE_ID,
      startIso: week.startIso,
      endIso: week.endIso,
    })
    expect(capped.ok).toBe(true)
    expect(capped.data).toEqual({
      newDebt: null,
      collections: null,
      unshifted: null,
      incomplete: true,
    })
    expect(loadPeriodFiado).toHaveBeenCalledWith({
      storeId: STORE_ID,
      startIso: week.startIso,
      endIso: week.endIso,
    })
  })

  it('el historial valida el payload, rechaza a la cajera y no lee un cliente que no está en la PC', async () => {
    const malformed = await getCustomerHistoryHandler()(null, { customerId: 'cust-a', storeId: STORE_ID })
    expect(malformed.ok).toBe(false)
    expect(malformed.code).toBe('INVALID_PAYLOAD')

    vi.mocked(getActiveSession).mockReturnValue({ ...ADMIN, role: 'cashier' } as unknown as ReturnType<typeof getActiveSession>)
    const forbidden = await getCustomerHistoryHandler()(null, {
      customerId: 'cust-a',
      storeId: STORE_ID,
      more: false,
    })
    expect(forbidden.ok).toBe(false)
    expect(forbidden.code).toBe('FORBIDDEN')
    expect(loadCustomerHistory).not.toHaveBeenCalled()

    vi.mocked(getActiveSession).mockReturnValue(ADMIN as unknown as ReturnType<typeof getActiveSession>)
    const missing = await getCustomerHistoryHandler()(null, {
      customerId: 'cust-a',
      storeId: STORE_ID,
      more: false,
    })
    expect(missing.ok).toBe(false)
    expect(missing.code).toBe('NOT_FOUND')
    expect(loadCustomerHistory).not.toHaveBeenCalled()

    db.insert(customers).values({
      id: 'cust-a',
      storeId: STORE_ID,
      name: 'Ana',
      active: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      createdBy: USER_ID,
    }).run()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    vi.mocked(loadCustomerHistory).mockResolvedValue({
      moves: [
        {
          id: 'm1', eventType: 'created', amount: 4500, createdAt: '2026-11-15T22:00:00.000-03:00', shiftId: 'turno',
          createdBy: USER_ID, createdByName: null, notes: null,
        },
        {
          id: 'm2', eventType: 'cancelled', amount: -4500, createdAt: '2026-11-16T10:00:00.000-03:00', shiftId: null,
          createdBy: 'uid-otra', createdByName: 'Beto', notes: 'Acuerdo con el cliente',
        },
        {
          id: 'm3', eventType: 'created', amount: 100, createdAt: '2026-11-17T10:00:00.000-03:00', shiftId: null,
          createdBy: 'uid-desconocida', createdByName: null, notes: null,
        },
      ],
      hasMore: true,
    })
    const page = await getCustomerHistoryHandler()(null, {
      customerId: 'cust-a',
      storeId: STORE_ID,
      more: true,
    })
    expect(page.ok).toBe(true)
    // Sin nombre guardado se usa el que conoce esta PC; si no lo conoce, queda en null.
    const moves = (page.data as unknown as { moves: Array<{ id: string; createdByName: string | null; notes: string | null }> }).moves
    expect(moves.map(move => [move.id, move.createdByName, move.notes])).toEqual([
      ['m1', expect.any(String), null],
      ['m2', 'Beto', 'Acuerdo con el cliente'],
      ['m3', null, null],
    ])
    expect(moves[0]!.createdByName).not.toMatch(/^Usuario /)
    expect((page.data as unknown as { hasMore: boolean }).hasMore).toBe(true)
    expect(loadCustomerHistory).toHaveBeenCalledTimes(1)
    expect(loadCustomerHistory).toHaveBeenCalledWith({
      customerId: 'cust-a',
      storeId: STORE_ID,
      more: true,
    })
    expect(page.data).not.toHaveProperty('name')
  })

  it('la deuda de ahora sale de la caché del login', async () => {
    vi.mocked(getLiveCustomerPairs).mockReturnValue([{
      customerId: 'c1',
      storeId: STORE_ID,
      confirmed: true,
      checkpoint: {
        kind: 'customer',
        entityId: 'c1',
        storeId: STORE_ID,
        saldoAcumulado: 10_000,
        checkpointAt: { seconds: 50, nanos: 0 },
        foldedCount: 1,
      },
      events: [{
        id: 'pago',
        serverAt: { seconds: 80, nanos: 0 },
        customerEventType: 'partial_payment',
        amount: 3_000,
      }],
    }])
    const week = mondayWeekRange(-8)
    const res = await getHandler()(null, {
      storeId: STORE_ID,
      startIso: week.startIso,
      endIso: week.endIso,
    })
    expect(res.ok).toBe(true)
    expect(res.data?.fiado.debtNow).toBe(7_000)
    expect(res.data?.fiado.payments).toBeNull()
  })

  describe('correcciones de un turno cerrado', () => {
    function sealedShift(id: string, sealedAt: string, startedAt: string) {
      db.insert(shifts).values({
        id, storeId: STORE_ID, userId: USER_ID, shiftType: 'morning', startedAt, closedAt: sealedAt,
        openingCash: 1000, cashLeft: 4000, deliveredAmount: 0,
        soldTotal: 5000, cashTotal: 3000, cardWalletTotal: 2000, debtTotal: 0, expenseTotal: 0,
        contributionTotal: 0, walletCashTotal: 0, debitTotal: 2000, walletTotal: 0, creditTotal: 0,
        moneySnapshottedAt: sealedAt, openedLocally: false,
      }).run()
    }
    function revision(id: string, shiftId: string, createdAt: string, delta: Record<string, number> | null) {
      db.insert(shiftRevisions).values({
        id, shiftId, storeId: STORE_ID, kind: delta ? 'add_sale' : 'visit', reason: 'Corrección',
        createdBy: USER_ID, createdAt, syncedAt: createdAt,
        moneyDeltaJson: delta ? JSON.stringify(delta) : null,
      }).run()
    }

    it('suma encima de la ficha lo corregido después de sellarla, con «sin saber el medio» aparte', async () => {
      const week = mondayWeekRange(-30)
      const sealedAt = week.startIso.replace('T03:00', 'T15:00')
      sealedShift('shift-corr', sealedAt, week.startIso)
      // Antes del sello: ya está en la ficha, no se suma de nuevo.
      revision('rev-antes', 'shift-corr', week.startIso, { soldTotal: 999, cashTotal: 999 })
      revision('rev-olvidada', 'shift-corr', addDaysYmd(week.startYmd, 1) + 'T12:00:00.000Z', { soldTotal: 10_000, unknownTotal: 10_000 })
      revision('rev-debito', 'shift-corr', addDaysYmd(week.startYmd, 1) + 'T12:05:00.000Z', { soldTotal: 1500, cardWalletTotal: 1500, debit: 1500 })
      revision('rev-visita', 'shift-corr', addDaysYmd(week.startYmd, 1) + 'T12:10:00.000Z', null)

      const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
      expect(res.ok).toBe(true)
      const card = res.data!.shifts.find(shift => shift.id === 'shift-corr')!
      expect(card).toMatchObject({
        soldTotal: 16_500,
        cashTotal: 3000,
        cardWalletTotal: 3500,
        unknownMethodTotal: 10_000,
        uncountedCorrections: 1,
        paymentSplit: { debit: 3500, wallet: 0, credit: 0 },
      })
      const view = summaryMoneyView(res.data!.shifts)
      expect(view.separate.find(line => line.label === 'Sin saber el medio')?.amount).toBe(10_000)
      // La caché guarda la ficha sellada, sin las correcciones.
      expect(db.select().from(shifts).where(eq(shifts.id, 'shift-corr')).get()?.soldTotal).toBe(5000)
    })

    it('sin correcciones, la ficha queda igual', async () => {
      const week = mondayWeekRange(-30)
      sealedShift('shift-limpio', week.startIso, week.startIso)
      const res = await getHandler()(null, { storeId: STORE_ID, startIso: week.startIso, endIso: week.endIso })
      const card = res.data!.shifts.find(shift => shift.id === 'shift-limpio')!
      expect(card.soldTotal).toBe(5000)
      expect(card.unknownMethodTotal ?? 0).toBe(0)
    })
  })

  describe('get-summary-expenses', () => {
    const visible = '11111111-1111-4111-8111-111111111111'
    const alsoVisible = '22222222-2222-4222-8222-222222222222'
    const notOnScreen = '33333333-3333-4333-8333-333333333333'

    it('rechaza un payload malformado', async () => {
      const res = await getExpenseHandler()(null, { shifts: [{ id: 'no-es-uuid', storeId: STORE_ID, startedAt: '2026-10-01T12:00:00.000Z' }] })
      expect(res.ok).toBe(false)
      expect(res.code).toBe('INVALID_PAYLOAD')
    })

    it('apretar el botón lee solo expenses de los turnos visibles', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const week = mondayWeekRange(-8)
      vi.mocked(fetchRemoteExpenseLines).mockResolvedValue([
        {
          id: 'hielo',
          shiftId: visible,
          createdAt: week.startIso,
          concept: 'Hielo',
          providerName: null,
          amount: 100,
          notes: null,
          kind: 'expense',
        },
      ])

      const res = await getExpenseHandler()(null, {
        shifts: [
          { id: visible, storeId: STORE_ID, startedAt: week.startIso },
          { id: alsoVisible, storeId: STORE_ID, startedAt: week.startIso },
        ],
      })

      expect(res.ok).toBe(true)
      expect(fetchRemoteExpenseLines).toHaveBeenCalledTimes(1)
      expect(fetchRemoteExpenseLines).toHaveBeenCalledWith([visible, alsoVisible])
      expect(fetchRemoteExpenseLines).not.toHaveBeenCalledWith(expect.arrayContaining([notOnScreen]))
      expect(res.data?.map(row => row.id)).toEqual(['hielo'])
    })

    it('una semana cerrada no vuelve a leer los gastos', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const week = mondayWeekRange(-8)
      vi.mocked(fetchRemoteExpenseLines).mockResolvedValue([])
      const payload = { shifts: [{ id: visible, storeId: STORE_ID, startedAt: week.startIso }] }

      await getExpenseHandler()(null, payload)
      await getExpenseHandler()(null, payload)

      expect(fetchRemoteExpenseLines).toHaveBeenCalledTimes(1)
    })

    it('la semana en curso se lee de nuevo al apretar', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const week = mondayWeekRange(0)
      vi.mocked(fetchRemoteExpenseLines).mockResolvedValue([])
      const payload = { shifts: [{ id: visible, storeId: STORE_ID, startedAt: week.startIso }] }

      await getExpenseHandler()(null, payload)
      await getExpenseHandler()(null, payload)

      expect(fetchRemoteExpenseLines).toHaveBeenCalledTimes(2)
      expect(fetchRemoteExpenseLines).toHaveBeenNthCalledWith(1, [visible])
      expect(fetchRemoteExpenseLines).toHaveBeenNthCalledWith(2, [visible])
    })

    it('la PC del local no lee gastos en Firestore', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      const week = mondayWeekRange(-8)
      db.insert(shifts).values({
        id: visible,
        storeId: STORE_ID,
        userId: USER_ID,
        shiftType: 'morning',
        startedAt: week.startIso,
        openingCash: 0,
        source: 'desktop',
        openedLocally: true,
      }).run()
      db.insert(expenses).values([
        {
          id: 'hielo',
          storeId: STORE_ID,
          shiftId: visible,
          concept: 'Hielo',
          amount: 100,
          kind: 'expense',
          createdAt: week.startIso,
          createdBy: USER_ID,
        },
        {
          id: 'aporte',
          storeId: STORE_ID,
          shiftId: visible,
          concept: 'Aporte',
          amount: 999,
          kind: 'inject',
          injectReason: 'aporte',
          createdAt: week.startIso,
          createdBy: USER_ID,
        },
      ]).run()

      const res = await getExpenseHandler()(null, {
        shifts: [{ id: visible, storeId: STORE_ID, startedAt: week.startIso }],
      })

      expect(res.ok).toBe(true)
      expect(fetchRemoteExpenseLines).not.toHaveBeenCalled()
      expect(res.data?.map(row => row.id)).toEqual(['hielo'])
    })
  })

})

function parts(sold: number): ShiftMoneyParts {
  return {
    soldTotal: sold,
    cashTotal: sold,
    cardWalletTotal: 0,
    debtTotal: 0,
    expenseTotal: 0,
    contributionTotal: 0,
    walletCashTotal: 0,
  }
}

function remoteCard(
  id: string,
  startedAt: string,
  shiftType: 'morning' | 'evening',
  sold: number | null,
  closedAt?: string,
  split?: { debit: number; wallet: number; credit: number } | null,
  hoursJson?: string | null,
): RemoteSummaryShift {
  const at = new Date(startedAt).toISOString()
  return {
    id,
    cashierName: 'Admin Prueba',
    shiftType,
    startedAt: at,
    closedAt: closedAt ? new Date(closedAt).toISOString() : at,
    openingCash: 0,
    cashLeft: null,
    deliveredAmount: null,
    soldTotal: sold,
    cashTotal: sold,
    cardWalletTotal: sold == null ? null : 0,
    debtTotal: sold == null ? null : 0,
    expenseTotal: sold == null ? null : 0,
    contributionTotal: sold == null ? null : 0,
    walletCashTotal: sold == null ? null : 0,
    debitTotal: split?.debit ?? null,
    walletTotal: split?.wallet ?? null,
    creditTotal: split?.credit ?? null,
    moneySnapshottedAt: sold == null ? null : at,
    soldHoursJson: hoursJson ?? null,
    providerExpenseTotal: null,
  }
}
