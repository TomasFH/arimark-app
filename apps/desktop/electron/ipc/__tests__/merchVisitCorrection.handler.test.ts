import { describe, it, expect, vi, beforeEach } from 'vitest'
import { and, eq, isNotNull } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import {
  stores,
  users,
  shifts,
  merchandiseIntakes,
  merchandiseIntakeLines,
  expenses,
  providerDebtEvents,
  shiftRevisions,
} from '../../db/schema'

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

vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-license' })),
}))

vi.mock('../../licensing/firebase', () => ({
  isFirebaseAvailable: vi.fn(() => false),
  getFirebaseApp: vi.fn(),
}))

vi.mock('../../licensing/merchIntakeSync', () => ({
  pushUnsyncedMerchandiseIntakes: vi.fn().mockResolvedValue(undefined),
  pullMerchandiseIntakesForStoreWeek: vi.fn().mockResolvedValue(0),
}))

vi.mock('../../licensing/merchRubroSync', () => ({
  pushUnsyncedMerchandiseIntakeRubros: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/expenseSync', () => ({
  pushUnsyncedExpenses: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/providerSync', () => ({
  pushUnsyncedProviders: vi.fn().mockResolvedValue(undefined),
  pushUnsyncedDebtEvents: vi.fn().mockResolvedValue(undefined),
  markDebtEventsDeletedInFirestore: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/debtBalanceLive', () => ({
  getLiveDebtBalance: vi.fn(() => null),
}))

vi.mock('../../licensing/merchPurchasePriceSync', async () => {
  const actual = await vi.importActual<typeof import('../../licensing/merchPurchasePriceSync')>(
    '../../licensing/merchPurchasePriceSync',
  )
  return {
    applyPurchasePrices: actual.applyPurchasePrices,
    localPurchasePrices: actual.localPurchasePrices,
    pullProviderPurchasePrices: vi.fn().mockResolvedValue(undefined),
    pushUnsyncedProviderPurchasePrices: vi.fn().mockResolvedValue(undefined),
  }
})

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerMerchIntakeHandlers } from '../merchIntake.handler'
import { registerMerchVisitCorrectionHandlers } from '../merchVisitCorrection.handler'
import { registerExpenseHandlers } from '../expense.handler'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001', displayName: 'Ana' }

/** 100 kg de vacío a $10.000 = $1.000.000. */
function vacio(kg: number, unitCost = 10_000) {
  return {
    productId: null,
    name: 'Vacío',
    catalogUnit: 'kg' as const,
    purchasePackLabel: null,
    purchasePackContents: null,
    kg,
    packCount: null,
    count: null,
    weightsKg: [] as number[],
    unitCost,
  }
}

type Ok<T> = { ok: true; data: T }
type Correction = { cashDelta: number; debtDelta: number; debtAmount: number; overpaidAmount: number }
type Fail = { ok: false; code: string; error: string }

describe('corregir o anular una visita (ipc:correct-merch-visit)', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']
  let intakeId: string
  let expenseId: string

  /** El Oso baja $1.000.000; se pagan $800.000 y $50.000 de deuda vieja, en efectivo. */
  function confirmOsoVisit() {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [vacio(100)],
      provider: 'Oso',
      amount: 800_000,
      newDebtAmount: 200_000,
      paysOldDebt: 50_000,
      acceptPriceUpdates: true,
      visitKind: 'catalog',
    }) as Ok<{ id: string; expenseId: string }>
    expect(result.ok).toBe(true)
    intakeId = result.data.id
    expenseId = result.data.expenseId
  }

  function correct(payload: Record<string, unknown>) {
    return getHandler('ipc:correct-merch-visit')(null, {
      intakeId, reason: 'Se cargó mal el peso', void: false, lines: [vacio(95)], paidAmount: 800_000, ...payload,
    }) as Ok<Correction> | Fail
  }

  function providerBalance(): number {
    return db.select().from(providerDebtEvents).all()
      .reduce((sum, ev) => sum + (ev.type === 'debt' ? ev.amount : -ev.amount), 0)
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db
    const now = new Date().toISOString()
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({
      id: 'user-001', name: 'Ana', storeId: 'store-001', role: 'cashier', active: true, createdAt: now,
    }).run()
    db.insert(shifts).values({
      id: 'shift-001', storeId: 'store-001', userId: 'user-001',
      shiftType: 'morning', startedAt: now, openingCash: 0, source: 'desktop',
    }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    registerMerchIntakeHandlers()
    registerMerchVisitCorrectionHandlers()
    registerExpenseHandlers()
    confirmOsoVisit()
  })

  it('baja el total: la visita queda corregida, la deuda baja con un evento nuevo y la caja no cambia', () => {
    const balanceBefore = providerBalance()
    const result = correct({}) as Ok<{ cashDelta: number; debtDelta: number; debtAmount: number }>
    expect(result.ok).toBe(true)
    expect(result.data).toMatchObject({ cashDelta: 0, debtDelta: -50_000, debtAmount: 150_000 })

    const intake = db.select().from(merchandiseIntakes).where(eq(merchandiseIntakes.id, intakeId)).get()!
    expect(intake).toMatchObject({
      paidAmount: 800_000, debtAmount: 150_000, revisionReason: 'Se cargó mal el peso',
      revisedByName: 'Ana', voided: false, syncedAt: null,
    })
    expect(JSON.parse(intake.originalJson!)).toMatchObject({ total: 1_000_000, paidAmount: 800_000, debtAmount: 200_000 })
    const lines = db.select().from(merchandiseIntakeLines).where(eq(merchandiseIntakeLines.intakeId, intakeId)).all()
    expect(lines.map(line => line.costTotal)).toEqual([950_000])

    // El gasto sigue: $800.000 de la visita y $50.000 de deuda vieja.
    expect(db.select().from(expenses).where(eq(expenses.id, expenseId)).get()?.amount).toBe(850_000)
    // La deuda original no se toca: la diferencia es otro evento.
    const correction = db.select().from(providerDebtEvents)
      .where(isNotNull(providerDebtEvents.correctsIntakeId)).all()
    expect(correction).toHaveLength(1)
    expect(correction[0]).toMatchObject({ type: 'payment', amount: 50_000, correctsIntakeId: intakeId, expenseId })
    expect(correction[0]!.notes).toContain('Se cargó mal el peso')
    expect(providerBalance()).toBe(balanceBefore - 50_000)
  })

  it('la deuda que queda de la visita sigue a la corrección', () => {
    const before = db.select().from(merchandiseIntakes).where(eq(merchandiseIntakes.id, intakeId)).get()!
    expect(before).toMatchObject({ debtBefore: 0, debtAfter: 150_000, debtConfirmed: true })
    expect((correct({}) as Ok<Correction>).ok).toBe(true)
    expect(db.select().from(merchandiseIntakes).where(eq(merchandiseIntakes.id, intakeId)).get())
      .toMatchObject({ debtBefore: 0, debtAfter: 100_000 })
    expect((correct({ lines: [vacio(95)], paysOldDebt: 20_000 }) as Ok<Correction>).ok).toBe(true)
    expect(db.select().from(merchandiseIntakes).where(eq(merchandiseIntakes.id, intakeId)).get()?.debtAfter)
      .toBe(providerBalance())
  })

  it('cambiar lo pagado mueve la caja solo por la diferencia', () => {
    const result = correct({ lines: [vacio(100)], paidAmount: 900_000 }) as Ok<{ cashDelta: number; debtDelta: number }>
    expect(result.ok).toBe(true)
    expect(result.data).toMatchObject({ cashDelta: 100_000, debtDelta: -100_000 })
    expect(db.select().from(expenses).where(eq(expenses.id, expenseId)).get()?.amount).toBe(950_000)
  })

  it('corregir una visita con bolsas: cambian los kilos y no la plata', () => {
    const bolsas = (packKg: number | null) => ({
      ...vacio(1), name: 'Patitas', catalogUnit: 'unit' as const, kg: null, costUnit: 'pack' as const,
      purchasePackLabel: 'Bolsa', packCount: 4, unitCost: 250_000, ...(packKg != null ? { packKg } : {}),
    })
    const lineNow = () => db.select().from(merchandiseIntakeLines).where(eq(merchandiseIntakeLines.intakeId, intakeId)).get()!
    // Cargada sin kilos, como la guardaba la versión anterior: misma plata.
    expect(correct({ lines: [bolsas(null)] })).toMatchObject({ ok: true, data: { cashDelta: 0, debtDelta: 0 } })
    expect(lineNow()).toMatchObject({ packKg: null, netKg: null, costTotal: 1_000_000 })
    expect(correct({ lines: [bolsas(2.5)], reason: 'Faltaban los kilos' })).toMatchObject({ ok: true, data: { cashDelta: 0, debtDelta: 0 } })
    expect(lineNow()).toMatchObject({ packKg: 2.5, netKg: 10, packLabel: 'Bolsa', costTotal: 1_000_000 })
  })

  it('una segunda corrección guarda la versión original, no la intermedia', () => {
    expect(correct({}).ok).toBe(true)
    expect(correct({ lines: [vacio(90)], reason: 'Otra vez mal' }).ok).toBe(true)
    const intake = db.select().from(merchandiseIntakes).where(eq(merchandiseIntakes.id, intakeId)).get()!
    expect(JSON.parse(intake.originalJson!).total).toBe(1_000_000)
    expect(intake.revisionReason).toBe('Otra vez mal')
    expect(intake.debtAmount).toBe(100_000)
  })

  it('anular deja la visita en cero, devuelve lo pagado y saca la deuda de esa visita', () => {
    const balanceBefore = providerBalance()
    const result = correct({ void: true, lines: [], paidAmount: 0, reason: 'Se cargó dos veces' }) as Ok<{
      cashDelta: number; debtDelta: number
    }>
    expect(result.ok).toBe(true)
    expect(result.data).toMatchObject({ cashDelta: -800_000, debtDelta: -200_000 })
    const intake = db.select().from(merchandiseIntakes).where(eq(merchandiseIntakes.id, intakeId)).get()!
    expect(intake).toMatchObject({ voided: true, paidAmount: 0, debtAmount: 0, status: 'confirmed' })
    expect(db.select().from(merchandiseIntakeLines).where(eq(merchandiseIntakeLines.intakeId, intakeId)).all()).toHaveLength(0)
    // Queda el pago de deuda vieja.
    expect(db.select().from(expenses).where(eq(expenses.id, expenseId)).get()?.amount).toBe(50_000)
    expect(providerBalance()).toBe(balanceBefore - 200_000)

    const again = correct({ void: true, lines: [], paidAmount: 0 }) as Fail
    expect(again).toMatchObject({ ok: false, code: 'ALREADY_VOIDED' })
  })

  it('la lista de gastos muestra la deuda corregida y no la toma como deuda vieja', async () => {
    expect(correct({}).ok).toBe(true)
    const list = await getHandler('ipc:get-shift-expenses')(null) as Ok<Array<{
      id: string; amount: number; newDebtAmount?: number; paysOldDebt?: number; visit?: { intakeId: string; voided: boolean }
    }>>
    expect(list.ok).toBe(true)
    expect(list.data.find(row => row.id === expenseId)).toMatchObject({
      amount: 850_000,
      newDebtAmount: 150_000,
      paysOldDebt: 50_000,
      visit: { intakeId, voided: false },
    })
  })

  it('corregir el pago de deuda anterior mueve la caja y deja un renglón propio', () => {
    const balanceBefore = providerBalance()
    const result = correct({ lines: [vacio(100)], paysOldDebt: 20_000, notes: 'Pagó con billetes de 10.000' }) as Ok<
      Correction & { oldDebtDelta: number }
    >
    expect(result.ok).toBe(true)
    expect(result.data).toMatchObject({ oldDebtDelta: -30_000, cashDelta: -30_000, debtDelta: 0 })
    // $800.000 de la mercadería y $20.000 de deuda vieja.
    const expense = db.select().from(expenses).where(eq(expenses.id, expenseId)).get()!
    expect(expense).toMatchObject({ amount: 820_000, notes: 'Pagó con billetes de 10.000' })
    expect(db.select().from(merchandiseIntakes).where(eq(merchandiseIntakes.id, intakeId)).get()?.notes)
      .toBe('Pagó con billetes de 10.000')
    const fix = db.select().from(providerDebtEvents).where(eq(providerDebtEvents.correctsOldDebt, true)).all()
    expect(fix).toHaveLength(1)
    expect(fix[0]).toMatchObject({ type: 'debt', amount: 30_000, correctsIntakeId: intakeId })
    // Se pagó menos deuda vieja: se le vuelve a deber esa diferencia.
    expect(providerBalance()).toBe(balanceBefore + 30_000)
  })

  it('la lista de gastos muestra el pago de deuda anterior corregido', async () => {
    expect(correct({ lines: [vacio(100)], paysOldDebt: 70_000 }).ok).toBe(true)
    const list = await getHandler('ipc:get-shift-expenses')(null) as Ok<Array<{ id: string; amount: number; paysOldDebt?: number }>>
    expect(list.data.find(row => row.id === expenseId)).toMatchObject({ amount: 870_000, paysOldDebt: 70_000 })
  })

  it('anular no toca el pago de deuda anterior aunque llegue el campo', () => {
    const result = correct({ void: true, lines: [], paidAmount: 0, paysOldDebt: 0, reason: 'Duplicada' }) as Ok<
      Correction & { oldDebtDelta: number }
    >
    expect(result.data.oldDebtDelta).toBe(0)
    expect(db.select().from(expenses).where(eq(expenses.id, expenseId)).get()?.amount).toBe(50_000)
  })

  it('un pago de deuda anterior repartido entre locales no se corrige desde la visita', () => {
    db.insert(stores).values({ id: 'store-002', name: 'Local 2', createdAt: new Date().toISOString() }).run()
    const providerId = db.select().from(providerDebtEvents).all()[0]!.providerId!
    db.insert(providerDebtEvents).values({
      id: 'pago-otro-local', storeId: 'store-002', providerId, provider: 'Oso', type: 'payment',
      amount: 10_000, expenseId, shiftId: 'shift-001', createdAt: new Date().toISOString(), createdBy: 'user-001',
    }).run()
    expect(correct({ lines: [vacio(100)], paysOldDebt: 0 })).toMatchObject({ ok: false, code: 'OLD_DEBT_SPLIT' })
    // Sin tocar ese campo, la corrección de la mercadería sigue funcionando.
    expect(correct({}).ok).toBe(true)
  })

  it('pide motivo', () => {
    for (const reason of ['', '  a ']) {
      expect(correct({ reason })).toMatchObject({ ok: false, code: 'REASON_REQUIRED' })
    }
    expect(db.select().from(providerDebtEvents).where(isNotNull(providerDebtEvents.correctsIntakeId)).all()).toHaveLength(0)
  })

  it('rechaza un payload malformado', () => {
    const result = getHandler('ipc:correct-merch-visit')(null, { intakeId, reason: 'motivo', void: false, lines: [], paidAmount: 0 })
    expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
  })

  it('si lo entregado supera el total corregido, el resto queda a favor y la caja no cambia', () => {
    const balanceBefore = providerBalance()
    // Se cargó $1.000.000 pagando $800.000; en realidad eran 70 kg: $700.000.
    const result = correct({ lines: [vacio(70)], paidAmount: 800_000 }) as Ok<Correction>
    expect(result.ok).toBe(true)
    expect(result.data).toMatchObject({ cashDelta: 0, debtAmount: 0, overpaidAmount: 100_000, debtDelta: -300_000 })
    expect(db.select().from(expenses).where(eq(expenses.id, expenseId)).get()?.amount).toBe(850_000)
    // Antes se le debían $200.000 de esta visita; ahora el proveedor le debe $100.000 al local.
    expect(providerBalance()).toBe(balanceBefore - 300_000)
    const intake = db.select().from(merchandiseIntakes).where(eq(merchandiseIntakes.id, intakeId)).get()!
    expect(intake).toMatchObject({ paidAmount: 700_000, debtAmount: 0, overpaidAmount: 100_000 })

    // Una segunda corrección no vuelve a sumar lo que ya estaba a favor.
    const again = correct({ lines: [vacio(75)], paidAmount: 800_000 }) as Ok<Correction>
    expect(again.data).toMatchObject({ overpaidAmount: 50_000, debtDelta: 50_000 })
    expect(providerBalance()).toBe(balanceBefore - 250_000)
  })

  it('no acepta montos negativos', () => {
    expect(correct({ paidAmount: -1 })).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
  })

  it('con el turno ya cerrado (esta semana) se corrige y queda anotado en el turno', () => {
    db.update(shifts).set({ closedAt: new Date().toISOString() }).where(eq(shifts.id, 'shift-001')).run()
    vi.mocked(getActiveSession).mockReturnValue({ ...SESSION, shiftId: null } as ReturnType<typeof getActiveSession>)
    const result = correct({ reason: 'Se cargó mal el peso' })
    expect(result.ok).toBe(true)
    const revision = db.select().from(shiftRevisions).all()[0]
    expect(revision).toMatchObject({ shiftId: 'shift-001', kind: 'visit', refId: intakeId, reason: 'Se cargó mal el peso' })
    expect(revision?.beforeText).toMatch(/1\.000\.000/)
    expect(revision?.afterText).toMatch(/950\.000/)
    // La corrección de deuda no tiene turno abierto: queda sin turno.
    const fix = db.select().from(providerDebtEvents).where(eq(providerDebtEvents.correctsIntakeId, intakeId)).get()
    expect(fix?.shiftId).toBeNull()
  })

  it('un turno cerrado hace semanas no se corrige', () => {
    db.update(shifts).set({ startedAt: '2026-01-05T12:00:00.000Z', closedAt: '2026-01-05T20:00:00.000Z' })
      .where(eq(shifts.id, 'shift-001')).run()
    vi.mocked(getActiveSession).mockReturnValue({ ...SESSION, shiftId: null } as ReturnType<typeof getActiveSession>)
    expect(correct({})).toMatchObject({ ok: false, code: 'SHIFT_NOT_OPEN' })
  })

  it('con otro turno abierto no se corrige', () => {
    vi.mocked(getActiveSession).mockReturnValue({ ...SESSION, shiftId: 'shift-otro' } as ReturnType<typeof getActiveSession>)
    expect(correct({})).toMatchObject({ ok: false, code: 'SHIFT_NOT_OPEN' })
    const unchanged = db.select().from(merchandiseIntakes).where(and(
      eq(merchandiseIntakes.id, intakeId),
      eq(merchandiseIntakes.debtAmount, 200_000),
    )).get()
    expect(unchanged).toBeDefined()
  })

  it('una visita que no existe', () => {
    expect(correct({ intakeId: 'no-existe' })).toMatchObject({ ok: false, code: 'NOT_FOUND' })
  })
})
