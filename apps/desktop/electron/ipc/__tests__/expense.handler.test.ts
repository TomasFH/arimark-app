import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, expenses, providers, providerDebtEvents, merchandiseIntakes, debtBalanceSnapshots } from '../../db/schema'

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
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-license', default_store_id: 'store-001' })),
}))

vi.mock('../../licensing/providerSync', () => ({
  pushUnsyncedProviders: vi.fn().mockResolvedValue(undefined),
  pushUnsyncedDebtEvents: vi.fn().mockResolvedValue(undefined),
  queueProviderDebtEventRemoteDeletes: vi.fn(),
}))

vi.mock('../../licensing/firebase', () => ({
  isFirebaseAvailable: vi.fn(() => false),
  getFirebaseApp: vi.fn(),
}))

vi.mock('../../licensing/debtBalanceLive', () => ({
  getLiveDebtState: vi.fn(() => null),
  isDebtBalanceLiveOffline: vi.fn(() => false),
  isDebtBalanceLiveRunning: vi.fn(() => false),
  getLiveProviderStoreBalances: vi.fn(() => []),
}))

vi.mock('../../licensing/providerCheckpointRead', () => ({
  readProviderCheckpointBalance: vi.fn(async () => null),
}))

const { mockPushUnsyncedExpenses } = vi.hoisted(() => ({
  mockPushUnsyncedExpenses: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../licensing/expenseSync', () => ({
  pushUnsyncedExpenses: mockPushUnsyncedExpenses,
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { isFirebaseAvailable } from '../../licensing/firebase'
import { getLiveDebtState, isDebtBalanceLiveOffline } from '../../licensing/debtBalanceLive'
import { queueProviderDebtEventRemoteDeletes } from '../../licensing/providerSync'
import { readProviderCheckpointBalance } from '../../licensing/providerCheckpointRead'
import { registerExpenseHandlers } from '../expense.handler'
import { providerIdFromName } from '../providerUtils'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const call = vi.mocked(ipcMain.handle).mock.calls.find(c => c[0] === channel)
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001' }
const SESSION_NO_SHIFT = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: null }

describe('expense.handler', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db

    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: new Date().toISOString() }).run()
    db.insert(users).values({ id: 'user-001', name: 'Cajera Test', storeId: 'store-001', role: 'cashier', active: true, createdAt: new Date().toISOString() }).run()
    db.insert(shifts).values({
      id: 'shift-001',
      storeId: 'store-001',
      userId: 'user-001',
      shiftType: 'morning',
      startedAt: new Date().toISOString(),
      openingCash: 5000,
      source: 'desktop',
    }).run()

    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    vi.mocked(getLiveDebtState).mockReturnValue(null)
    vi.mocked(isDebtBalanceLiveOffline).mockReturnValue(false)
    vi.mocked(readProviderCheckpointBalance).mockResolvedValue(0)

    registerExpenseHandlers()
  })

  describe('REGISTER_EXPENSE (ipc:register-expense)', () => {
    it('registra un gasto con concepto libre', () => {
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, { concept: 'Insumos', amount: 1500 }) as { ok: boolean; data: { id: string } }
      expect(result.ok).toBe(true)
      expect(result.data.id).toBeTruthy()
      expect(mockPushUnsyncedExpenses).toHaveBeenCalledWith('test-license')

      const row = db.select().from(expenses).all()[0]
      expect(row.concept).toBe('Insumos')
      expect(row.amount).toBe(1500)
      expect(row.shiftId).toBe('shift-001')
      expect(row.kind).toBe('expense')
    })

    it('registra gasto con proveedor nuevo por nombre — crea proveedor en cache', () => {
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, { provider: 'Proveedor Nuevo', amount: 5000 }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const expRow = db.select().from(expenses).all()[0]
      const expectedId = providerIdFromName('Proveedor Nuevo')
      expect(expRow.providerId).toBe(expectedId)

      const prov = db.select().from(providers).all()[0]
      expect(prov.name).toBe('Proveedor Nuevo')
      expect(prov.id).toBe(expectedId)
    })

    it('dedup case-insensitive: "Oso" y "OSO" generan el mismo providerId', () => {
      const handler = getHandler('ipc:register-expense')
      handler(null, { provider: 'Oso', amount: 1000 })
      handler(null, { provider: 'OSO', amount: 2000 })

      // Solo debe haber un proveedor en cache (mismo id)
      const allProviders = db.select().from(providers).all()
      expect(allProviders).toHaveLength(1)
      expect(allProviders[0].id).toBe(providerIdFromName('oso'))
    })

    it('reactiva un proveedor archivado al registrar un gasto con el mismo nombre', () => {
      const pid = providerIdFromName('oso')
      db.insert(providers).values({
        id: pid,
        name: 'Oso',
        nameKey: 'oso',
        createdAt: new Date().toISOString(),
        archivedAt: new Date().toISOString(),
      }).run()

      const handler = getHandler('ipc:register-expense')
      const result = handler(null, { provider: 'Oso', amount: 1500 }) as { ok: boolean }
      expect(result.ok).toBe(true)
      expect(db.select().from(providers).all()[0]?.archivedAt).toBeNull()
    })

    it('registra gasto con providerId del autocomplete', () => {
      // Pre-insertar proveedor en cache
      const pid = providerIdFromName('proveedor registrado')
      db.insert(providers).values({
        id: pid,
        name: 'Proveedor Registrado',
        nameKey: 'proveedor registrado',
        createdAt: new Date().toISOString(),
      }).run()

      const handler = getHandler('ipc:register-expense')
      const result = handler(null, { providerId: pid, amount: 3000 }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const row = db.select().from(expenses).all()[0]
      expect(row.providerId).toBe(pid)
    })

    it('registra gasto con notas', () => {
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, { concept: 'Limpieza', amount: 800, notes: 'Compra de detergente' }) as { ok: boolean }
      expect(result.ok).toBe(true)

      const row = db.select().from(expenses).all()[0]
      expect(row.notes).toBe('Compra de detergente')
    })

    it('rechaza payload inválido — sin proveedor ni concepto', () => {
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, { amount: 500 }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })

    it('rechaza payload inválido — monto cero', () => {
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, { concept: 'Otros', amount: 0 }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })

    it('acepta monto 0 si hay proveedor y la visita queda como deuda', () => {
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, {
        provider: 'Proveedor Sin Pago',
        amount: 0,
        newDebtAmount: 1_000_000,
      }) as { ok: boolean }

      expect(result.ok).toBe(true)

      const expRow = db.select().from(expenses).all()[0]
      expect(expRow.amount).toBe(0)

      const debtEvent = db.select().from(providerDebtEvents).all()[0]
      expect(debtEvent.type).toBe('debt')
      expect(debtEvent.amount).toBe(1_000_000)
    })

    it('rechaza si no hay sesión activa', () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, { concept: 'Insumos', amount: 500 }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SESSION')
    })

    it('rechaza si no hay turno activo', () => {
      vi.mocked(getActiveSession).mockReturnValue(SESSION_NO_SHIFT as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, { concept: 'Insumos', amount: 500 }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SHIFT')
    })

    it('registra evento de deuda con storeId del debtStoreId cuando se provee uno válido', () => {
      // Pre-insertar segundo local
      db.insert(stores).values({ id: 'store-002', name: 'Local 2', createdAt: new Date().toISOString() }).run()

      const handler = getHandler('ipc:register-expense')
      const result = handler(null, {
        provider: 'Proveedor Cross',
        amount: 80000,
        newDebtAmount: 20000,
        debtStoreId: 'store-002',
      }) as { ok: boolean; data: { id: string } }

      expect(result.ok).toBe(true)

      // El gasto debe quedar en el local de la sesión (store-001)
      const expRow = db.select().from(expenses).all()[0]
      expect(expRow.storeId).toBe('store-001')

      // El evento de deuda debe quedar en el local especificado (store-002)
      const debtEvent = db.select().from(providerDebtEvents).all()[0]
      expect(debtEvent.storeId).toBe('store-002')
      expect(debtEvent.type).toBe('debt')
      expect(debtEvent.amount).toBe(20000)
    })

    it('la caja persiste visita más deuda vieja y el ledger solo el exceso', () => {
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, {
        provider: 'Guido',
        amount: 100_000,
        paysOldDebt: 2_634_642,
      }) as { ok: boolean }

      expect(result.ok).toBe(true)
      const row = db.select().from(expenses).all()[0]
      expect(row?.amount).toBe(2_734_642)

      const events = db.select().from(providerDebtEvents).all()
      expect(events).toHaveLength(1)
      expect(events[0]?.type).toBe('payment')
      expect(events[0]?.amount).toBe(2_634_642)
      expect(events[0]?.storeId).toBe('store-001')
    })

    it('pago parcial sin exceso deja el expense igual al entregado', () => {
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, {
        provider: 'Guido',
        amount: 40_000,
        newDebtAmount: 60_000,
      }) as { ok: boolean }

      expect(result.ok).toBe(true)
      expect(db.select().from(expenses).all()[0]?.amount).toBe(40_000)
      const events = db.select().from(providerDebtEvents).all()
      expect(events).toHaveLength(1)
      expect(events[0]?.type).toBe('debt')
      expect(events[0]?.amount).toBe(60_000)
    })

    it('el exceso de este local no se imputa al local ajeno', () => {
      db.insert(stores).values({ id: 'store-002', name: 'Local 2', createdAt: new Date().toISOString() }).run()
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, {
        provider: 'Guido',
        amount: 100_000,
        paysOldDebt: 80_000,
        debtStoreId: 'store-002',
        crossStorePayment: 30_000,
      }) as { ok: boolean }

      expect(result.ok).toBe(true)
      expect(db.select().from(expenses).all()[0]?.amount).toBe(180_000)
      const payments = db.select().from(providerDebtEvents).all()
      expect(payments).toHaveLength(2)
      expect(payments.find(e => e.storeId === 'store-002')?.amount).toBe(30_000)
      expect(payments.find(e => e.storeId === 'store-001')?.amount).toBe(50_000)
      expect(payments.every(e => e.type === 'payment')).toBe(true)
    })

    it('rechaza crossStorePayment mayor que paysOldDebt', () => {
      db.insert(stores).values({ id: 'store-002', name: 'Local 2', createdAt: new Date().toISOString() }).run()
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, {
        provider: 'Guido',
        amount: 100_000,
        paysOldDebt: 10_000,
        debtStoreId: 'store-002',
        crossStorePayment: 90_000,
      }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })

    it('rechaza debtStoreId inválido — local inexistente', () => {
      const handler = getHandler('ipc:register-expense')
      const result = handler(null, {
        provider: 'Proveedor Cross',
        amount: 80000,
        newDebtAmount: 20000,
        debtStoreId: 'store-inexistente',
      }) as { ok: boolean; code: string }

      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_DEBT_STORE')
    })
  })

  describe('UPDATE_EXPENSE (ipc:update-expense)', () => {
    it('recalcula la caja como visita más deuda vieja y reemplaza el ledger', () => {
      const register = getHandler('ipc:register-expense')
      const created = register(null, {
        provider: 'Guido',
        amount: 100_000,
        paysOldDebt: 2_634_642,
      }) as { ok: boolean; data: { id: string } }
      expect(created.ok).toBe(true)

      const update = getHandler('ipc:update-expense')
      const result = update(null, {
        id: created.data.id,
        provider: 'Guido',
        amount: 80_000,
        paysOldDebt: 10_000,
      }) as { ok: boolean }
      expect(result.ok).toBe(true)

      expect(db.select().from(expenses).all()[0]?.amount).toBe(90_000)
      const payments = db.select().from(providerDebtEvents).all()
      expect(payments).toHaveLength(1)
      expect(payments[0]?.type).toBe('payment')
      expect(payments[0]?.amount).toBe(10_000)
    })

    it('conserva la deuda de la visita al pagar deuda vieja (Guido 26/11)', () => {
      const pid = providerIdFromName('Guido')
      const now = '2026-11-26T11:20:49.286Z'
      const expenseId = '22cf8a30-91e7-4bb3-b34f-20f7460a6175'
      db.insert(providers).values({
        id: pid, name: 'Guido', nameKey: 'guido', createdAt: now,
      }).run()
      db.insert(expenses).values({
        id: expenseId,
        storeId: 'store-001',
        shiftId: 'shift-001',
        providerId: pid,
        amount: 0,
        createdAt: now,
        createdBy: 'user-001',
      }).run()
      db.insert(merchandiseIntakes).values({
        id: '91ef1877-2636-4db1-9180-962037dc4f13',
        storeId: 'store-001',
        shiftId: 'shift-001',
        paymentKind: 'on_account',
        paidAmount: 0,
        debtAmount: 1_563_693,
        providerId: pid,
        providerName: 'Guido',
        expenseId,
        status: 'confirmed',
        paymentChannel: 'cash',
        createdBy: 'user-001',
        createdAt: now,
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'debt-guido-visita',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Guido',
        type: 'debt',
        amount: 1_563_693,
        expenseId,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const listed = getHandler('ipc:get-shift-expenses')(null) as {
        ok: boolean
        data: Array<{ visit?: { paidAmount: number; debtAmount: number } }>
      }
      expect(listed.ok).toBe(true)
      expect(listed.data[0]?.visit).toMatchObject({ paidAmount: 0, debtAmount: 1_563_693, voided: false })

      const update = getHandler('ipc:update-expense')
      const result = update(null, {
        id: expenseId,
        provider: 'Guido',
        amount: 1_563_693,
        paysOldDebt: 836_307,
      }) as { ok: boolean; error?: string }
      expect(result.ok).toBe(true)

      expect(db.select().from(expenses).all()[0]?.amount).toBe(836_307)
      const events = db.select().from(providerDebtEvents).all()
      expect(events.filter(e => e.type === 'debt').map(e => e.amount)).toEqual([1_563_693])
      expect(events.filter(e => e.type === 'payment').map(e => e.amount)).toEqual([836_307])
      const intake = db.select().from(merchandiseIntakes).all()[0]
      expect(intake?.debtAmount).toBe(1_563_693)
      expect(intake?.paidAmount).toBe(0)
    })
  })

  describe('DELETE_EXPENSE (ipc:delete-expense)', () => {
    it('no elimina el gasto de una visita ni su deuda, tampoco siendo admin', async () => {
      vi.mocked(getActiveSession).mockReturnValue({
        ...SESSION,
        role: 'admin',
      } as ReturnType<typeof getActiveSession>)

      const pid = providerIdFromName('Guido')
      const now = '2026-11-26T11:20:49.286Z'
      const expenseId = '22cf8a30-91e7-4bb3-b34f-20f7460a6175'
      db.insert(providers).values({
        id: pid, name: 'Guido', nameKey: 'guido', createdAt: now,
      }).run()
      db.insert(expenses).values({
        id: expenseId,
        storeId: 'store-001',
        shiftId: 'shift-001',
        providerId: pid,
        amount: 0,
        createdAt: now,
        createdBy: 'user-001',
      }).run()
      db.insert(merchandiseIntakes).values({
        id: '91ef1877-2636-4db1-9180-962037dc4f13',
        storeId: 'store-001',
        shiftId: 'shift-001',
        paymentKind: 'on_account',
        paidAmount: 0,
        debtAmount: 1_563_693,
        providerId: pid,
        providerName: 'Guido',
        expenseId,
        status: 'confirmed',
        paymentChannel: 'cash',
        createdBy: 'user-001',
        createdAt: now,
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'debt-guido-visita',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Guido',
        type: 'debt',
        amount: 1_563_693,
        expenseId,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const result = await getHandler('ipc:delete-expense')(null, { id: expenseId }) as {
        ok: boolean
        code?: string
      }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('VISIT_EXPENSE')
      expect(db.select().from(expenses).all()).toHaveLength(1)
      expect(db.select().from(providerDebtEvents).all()[0]?.amount).toBe(1_563_693)
      expect(db.select().from(merchandiseIntakes).all()[0]?.debtAmount).toBe(1_563_693)
    })

    it('anula un gasto que no es de una visita: queda, con quién y cuándo, y no se anula ni edita dos veces', async () => {
      const expenseId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
      db.insert(expenses).values({
        id: expenseId,
        storeId: 'store-001',
        shiftId: 'shift-001',
        concept: 'Hielo',
        amount: 5000,
        createdAt: new Date().toISOString(),
        createdBy: 'user-001',
      }).run()

      const result = await getHandler('ipc:delete-expense')(null, { id: expenseId }) as { ok: boolean }
      expect(result.ok).toBe(true)
      const [row] = db.select().from(expenses).all()
      expect(row).toMatchObject({ amount: 5000, voidedBy: 'user-001', syncedAt: null })
      expect(row?.voidedAt).toBeTruthy()
      const list = getHandler('ipc:get-shift-expenses')(null) as { data: Array<{ voidedAt?: string }> }
      expect(list.data[0]?.voidedAt).toBe(row?.voidedAt)

      const again = await getHandler('ipc:delete-expense')(null, { id: expenseId }) as { ok: boolean; code?: string }
      expect(again).toMatchObject({ ok: false, code: 'ALREADY_VOIDED' })
    })

    it('deja anotado para borrar en la nube el movimiento de deuda que ya se había subido', async () => {
      const expenseId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeef'
      const now = new Date().toISOString()
      db.insert(providers).values({ id: 'p-oso', name: 'Oso', nameKey: 'oso', createdAt: now }).run()
      db.insert(expenses).values({
        id: expenseId, storeId: 'store-001', shiftId: 'shift-001', concept: 'Pago deuda',
        providerId: 'p-oso', amount: 5000, createdAt: now, createdBy: 'user-001',
      }).run()
      db.insert(providerDebtEvents).values([
        { id: 'ev-subido', storeId: 'store-001', providerId: 'p-oso', provider: 'Oso', type: 'payment',
          amount: 5000, createdAt: now, createdBy: 'user-001', expenseId, syncedAt: now },
        { id: 'ev-sin-subir', storeId: 'store-001', providerId: 'p-oso', provider: 'Oso', type: 'payment',
          amount: 1000, createdAt: now, createdBy: 'user-001', expenseId },
      ]).run()

      const result = await getHandler('ipc:delete-expense')(null, { id: expenseId }) as { ok: boolean }
      expect(result.ok).toBe(true)
      expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)
      expect(queueProviderDebtEventRemoteDeletes).toHaveBeenCalledWith(expect.anything(), ['ev-subido'])
    })
  })

  describe('GET_SHIFT_EXPENSES (ipc:get-shift-expenses)', () => {
    it('retorna lista vacía si no hay gastos', () => {
      const handler = getHandler('ipc:get-shift-expenses')
      const result = handler(null) as { ok: boolean; data: unknown[] }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(0)
    })

    it('retorna los gastos del turno activo con concepto', () => {
      db.insert(expenses).values({
        id: 'exp-001',
        storeId: 'store-001',
        shiftId: 'shift-001',
        concept: 'Insumos',
        amount: 2000,
        createdAt: new Date().toISOString(),
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:get-shift-expenses')
      const result = handler(null) as { ok: boolean; data: Array<{ concept?: string; amount: number }> }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(1)
      expect(result.data[0].concept).toBe('Insumos')
      expect(result.data[0].amount).toBe(2000)
    })

    it('retorna el nombre del proveedor cuando hay providerId', () => {
      const pid = providerIdFromName('oso')
      db.insert(providers).values({ id: pid, name: 'Oso', nameKey: 'oso', createdAt: new Date().toISOString() }).run()
      db.insert(expenses).values({
        id: 'exp-001',
        storeId: 'store-001',
        shiftId: 'shift-001',
        providerId: pid,
        amount: 15000,
        createdAt: new Date().toISOString(),
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:get-shift-expenses')
      const result = handler(null) as { ok: boolean; data: Array<{ provider?: string; providerId?: string }> }
      expect(result.ok).toBe(true)
      expect(result.data[0].provider).toBe('Oso')
      expect(result.data[0].providerId).toBe(pid)
    })

    it('retorna error si no hay sesión', () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const handler = getHandler('ipc:get-shift-expenses')
      const result = handler(null) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SESSION')
    })

    it('no lista aportes (kind inject) junto a los gastos', () => {
      const now = new Date().toISOString()
      db.insert(expenses).values([
        {
          id: 'exp-gasto',
          storeId: 'store-001',
          shiftId: 'shift-001',
          kind: 'expense',
          concept: 'Insumos',
          amount: 500,
          createdAt: now,
          createdBy: 'user-001',
        },
        {
          id: 'exp-aporte',
          storeId: 'store-001',
          shiftId: 'shift-001',
          kind: 'inject',
          concept: 'Aporte',
          amount: 2000,
          createdAt: now,
          createdBy: 'user-001',
        },
      ]).run()

      const handler = getHandler('ipc:get-shift-expenses')
      const result = handler(null) as { ok: boolean; data: Array<{ id: string; concept?: string }> }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(1)
      expect(result.data[0].id).toBe('exp-gasto')
      expect(result.data[0].concept).toBe('Insumos')
    })

    it('si el turno solo tiene aportes, la lista de gastos queda vacía', () => {
      db.insert(expenses).values({
        id: 'exp-solo-inject',
        storeId: 'store-001',
        shiftId: 'shift-001',
        kind: 'inject',
        concept: 'Aporte',
        amount: 8000,
        createdAt: new Date().toISOString(),
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:get-shift-expenses')
      const result = handler(null) as { ok: boolean; data: unknown[] }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(0)
    })
  })

  describe('REGISTER_CASH_INJECT (ipc:register-cash-inject)', () => {
    it('registra un aporte con kind inject y concepto Aporte', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, { amount: 2000, notes: 'Cambio inicial' }) as { ok: boolean; data: { id: string } }
      expect(result.ok).toBe(true)
      expect(result.data.id).toBeTruthy()
      expect(mockPushUnsyncedExpenses).toHaveBeenCalledWith('test-license')

      const row = db.select().from(expenses).all()[0]
      expect(row.kind).toBe('inject')
      expect(row.concept).toBe('Aporte')
      expect(row.injectReason).toBe('aporte')
      expect(row.amount).toBe(2000)
      expect(row.notes).toBe('Cambio inicial')
      expect(row.shiftId).toBe('shift-001')
      expect(row.storeId).toBe('store-001')
      expect(row.syncedAt).toBeNull()
    })

    it('rechaza payload inválido — monto no positivo', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, { amount: 0 }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })

    it('rechaza payload inválido — notas demasiado largas', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, { amount: 100, notes: 'x'.repeat(201) }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })

    it('rechaza si no hay sesión activa', () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, { amount: 1000 }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SESSION')
    })

    it('rechaza si no hay turno activo', () => {
      vi.mocked(getActiveSession).mockReturnValue(SESSION_NO_SHIFT as ReturnType<typeof getActiveSession>)
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, { amount: 1000 }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SHIFT')
    })

    it('retorna error si la DB falla', () => {
      vi.mocked(getDb).mockImplementation(() => { throw new Error('db down') })
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, { amount: 1000 }) as { ok: boolean; error: string }
      expect(result.ok).toBe(false)
      expect(result.error).toBe('Error al registrar el aporte.')
    })

    it('acepta nota de exactamente 200 caracteres y omite notes vacías', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const ok200 = handler(null, { amount: 1, notes: 'n'.repeat(200) }) as { ok: boolean }
      expect(ok200.ok).toBe(true)
      const noNotes = handler(null, { amount: 2 }) as { ok: boolean; data: { id: string } }
      expect(noNotes.ok).toBe(true)
      const rows = db.select().from(expenses).all().filter(e => e.kind === 'inject')
      expect(rows.some(r => r.notes === 'n'.repeat(200))).toBe(true)
      expect(rows.some(r => r.amount === 2 && r.notes === null)).toBe(true)
    })

    it('rechaza monto negativo o ausente', () => {
      const handler = getHandler('ipc:register-cash-inject')
      expect((handler(null, { amount: -5 }) as { ok: boolean }).ok).toBe(false)
      expect((handler(null, {}) as { ok: boolean }).ok).toBe(false)
    })

    it('registra efectivo por digital con injectReason wallet_cash', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, {
        amount: 3500,
        notes: 'Cliente Pérez',
        injectReason: 'wallet_cash',
      }) as { ok: boolean; data: { id: string } }
      expect(result.ok).toBe(true)
      const row = db.select().from(expenses).all().find(e => e.id === result.data.id)
      expect(row?.kind).toBe('inject')
      expect(row?.injectReason).toBe('wallet_cash')
      expect(row?.concept).toBe('Efectivo por digital')
      expect(row?.notes).toBe('Cliente Pérez')
    })

    it('registra un sobre aparte sin tratarlo como aporte', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, {
        amount: 80000,
        injectReason: 'sobre_aparte',
      }) as { ok: boolean; data: { id: string } }
      expect(result.ok).toBe(true)
      const row = db.select().from(expenses).all().find(e => e.id === result.data.id)
      expect(row?.injectReason).toBe('sobre_aparte')
      expect(row?.concept).toBe('Sobre aparte')
    })

    it('Efectivo por digital con recargo: el importe es el efectivo y el recargo se calcula acá', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, {
        amount: 100000,
        injectReason: 'sobre_aparte',
        surchargePercent: 5,
      }) as { ok: boolean; data: { id: string } }
      expect(result.ok).toBe(true)
      const row = db.select().from(expenses).all().find(e => e.id === result.data.id)
      expect(row?.amount).toBe(100000)
      expect(row?.surchargePercent).toBe(5)
      expect(row?.surchargeAmount).toBe(5000)
    })

    it('el recargo redondea a pesos enteros', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, {
        amount: 33333,
        injectReason: 'sobre_aparte',
        surchargePercent: 5,
      }) as { ok: boolean; data: { id: string } }
      const row = db.select().from(expenses).all().find(e => e.id === result.data.id)
      expect(row?.surchargeAmount).toBe(1667)
    })

    it('un aporte nunca lleva recargo, aunque llegue el %', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, {
        amount: 50000,
        injectReason: 'aporte',
        surchargePercent: 5,
      }) as { ok: boolean; data: { id: string } }
      const row = db.select().from(expenses).all().find(e => e.id === result.data.id)
      expect(row?.surchargePercent).toBeNull()
      expect(row?.surchargeAmount).toBeNull()
    })

    it('rechaza un recargo fuera de 0–100 o con decimales', () => {
      const handler = getHandler('ipc:register-cash-inject')
      for (const surchargePercent of [101, -1, 2.5]) {
        const result = handler(null, { amount: 100, injectReason: 'sobre_aparte', surchargePercent }) as { ok: boolean; code: string }
        expect(result.ok).toBe(false)
        expect(result.code).toBe('INVALID_PAYLOAD')
      }
    })

    it('rechaza injectReason inválido', () => {
      const handler = getHandler('ipc:register-cash-inject')
      const result = handler(null, { amount: 100, injectReason: 'postnet' }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })
  })

  describe('GET_EXPENSE_CATEGORIES (ipc:get-expense-categories)', () => {
    it('retorna conceptos predefinidos cuando no hay historial', () => {
      const handler = getHandler('ipc:get-expense-categories')
      const result = handler(null) as { ok: boolean; data: string[] }
      expect(result.ok).toBe(true)
      expect(result.data.length).toBeGreaterThan(0)
      expect(result.data.some(c => ['Insumos', 'Limpieza', 'Servicios', 'Otros'].includes(c))).toBe(true)
    })

    it('retorna conceptos usados mezclados con los predefinidos no usados', () => {
      db.insert(expenses).values({
        id: 'exp-001',
        storeId: 'store-001',
        shiftId: 'shift-001',
        concept: 'Reparaciones',
        amount: 5000,
        createdAt: new Date().toISOString(),
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:get-expense-categories')
      const result = handler(null) as { ok: boolean; data: string[] }
      expect(result.ok).toBe(true)
      expect(result.data[0]).toBe('Reparaciones')
      expect(result.data.includes('Limpieza')).toBe(true)
    })

    it('excluye conceptos auto-generados de vales y pagos de sueldo', () => {
      const now = new Date().toISOString()
      db.insert(expenses).values([
        { id: 'exp-vale', storeId: 'store-001', shiftId: 'shift-001', concept: 'Vale: Ariel', amount: 5000, createdAt: now, createdBy: 'user-001' },
        { id: 'exp-pago', storeId: 'store-001', shiftId: 'shift-001', concept: 'Pago: Tomas Holgado', amount: 8000, createdAt: now, createdBy: 'user-001' },
        { id: 'exp-ok', storeId: 'store-001', shiftId: 'shift-001', concept: 'Servicios', amount: 1000, createdAt: now, createdBy: 'user-001' },
      ]).run()

      const handler = getHandler('ipc:get-expense-categories')
      const result = handler(null) as { ok: boolean; data: string[] }
      expect(result.ok).toBe(true)
      expect(result.data.some(c => c.startsWith('Vale:'))).toBe(false)
      expect(result.data.some(c => c.startsWith('Pago:'))).toBe(false)
      expect(result.data).toContain('Servicios')
    })

    it('no sugiere el concepto de un aporte (kind inject)', () => {
      const now = new Date().toISOString()
      db.insert(expenses).values({
        id: 'exp-inj-cat',
        storeId: 'store-001',
        shiftId: 'shift-001',
        kind: 'inject',
        concept: 'PlataDelAdmin',
        amount: 9000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:get-expense-categories')
      const result = handler(null) as { ok: boolean; data: string[] }
      expect(result.ok).toBe(true)
      expect(result.data).not.toContain('PlataDelAdmin')
    })

    it('retorna error si no hay sesión', () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const handler = getHandler('ipc:get-expense-categories')
      const result = handler(null) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('NO_SESSION')
    })
  })

  describe('LIST_OWED_PROVIDERS (ipc:list-owed-providers)', () => {
    it('lista solo a quién se le debe, sin los que están al día o con saldo a favor', () => {
      const now = new Date().toISOString()
      db.insert(stores).values({ id: 'store-002', name: 'Local 2', createdAt: now }).run()
      db.insert(providers).values([
        { id: 'p-debe', name: 'Debe', nameKey: 'debe', createdAt: now },
        { id: 'p-favor', name: 'A favor', nameKey: 'a favor', createdAt: now },
        { id: 'p-dia', name: 'Al día', nameKey: 'al dia', createdAt: now },
        { id: 'p-mixto', name: 'Mixto', nameKey: 'mixto', createdAt: now },
      ]).run()
      const ev = (id: string, providerId: string, storeId: string, type: 'debt' | 'payment', amount: number) => ({
        id, storeId, providerId, provider: providerId, type, amount, createdAt: now, createdBy: 'user-001',
      })
      db.insert(providerDebtEvents).values([
        ev('e1', 'p-debe', 'store-001', 'debt', 30_000),
        ev('e2', 'p-favor', 'store-001', 'payment', 10_000),
        ev('e3', 'p-dia', 'store-001', 'debt', 5_000),
        ev('e4', 'p-dia', 'store-001', 'payment', 5_000),
        // Un local le debe y el otro tiene saldo a favor: igual aparece con lo que se debe.
        ev('e5', 'p-mixto', 'store-001', 'debt', 20_000),
        ev('e6', 'p-mixto', 'store-002', 'payment', 50_000),
      ]).run()

      const result = getHandler('ipc:list-owed-providers')(null) as { ok: boolean; data: Array<{ id: string; debt: number }> }
      expect(result.ok).toBe(true)
      expect(result.data).toEqual([
        { id: 'p-debe', name: 'Debe', debt: 30_000, ownDebt: 30_000, others: [], confirmed: true },
        { id: 'p-mixto', name: 'Mixto', debt: 20_000, ownDebt: 20_000, others: [], confirmed: true },
      ])
    })

    it('separa lo que debe este local de lo que deben los otros', () => {
      const now = new Date().toISOString()
      db.insert(stores).values({ id: 'store-002', name: 'Camarones', createdAt: now }).run()
      db.insert(providers).values({ id: 'p-oso', name: 'Oso', nameKey: 'oso', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'e-oso', storeId: 'store-002', providerId: 'p-oso', provider: 'Oso', type: 'debt',
        amount: 1_439_950, createdAt: now, createdBy: 'user-001',
      }).run()
      const result = getHandler('ipc:list-owed-providers')(null) as { ok: boolean; data: unknown[] }
      expect(result.data).toEqual([{
        id: 'p-oso', name: 'Oso', debt: 1_439_950, ownDebt: 0,
        others: [{ storeId: 'store-002', storeName: 'Camarones', debt: 1_439_950 }],
        confirmed: true,
      }])
    })
  })

  describe('GET_PROVIDER_DEBT (ipc:get-provider-debt)', () => {
    it('devuelve null si no hay deuda registrada para el proveedor', async () => {
      const pid = providerIdFromName('proveedor inexistente')
      const handler = getHandler('ipc:get-provider-debt')
      const result = await handler(null, { providerId: pid }) as { ok: boolean; data: null }
      expect(result.ok).toBe(true)
      expect(result.data).toBeNull()
    })

    it('devuelve saldo correcto tras registrar deuda', async () => {
      const expenseHandler = getHandler('ipc:register-expense')
      expenseHandler(null, {
        provider: 'Proveedor X',
        amount: 80000,
        newDebtAmount: 20000,
      })

      const pid = providerIdFromName('Proveedor X')
      const handler = getHandler('ipc:get-provider-debt')
      const result = await handler(null, { providerId: pid }) as { ok: boolean; data: { provider: string; balance: number } }
      expect(result.ok).toBe(true)
      expect(result.data?.balance).toBe(20000)
    })

    it('reduce el saldo al registrar pago de deuda', async () => {
      const expenseHandler = getHandler('ipc:register-expense')
      expenseHandler(null, { provider: 'Prov Y', amount: 80000, newDebtAmount: 20000 })
      expenseHandler(null, { provider: 'Prov Y', amount: 140000, paysOldDebt: 20000 })

      const pid = providerIdFromName('Prov Y')
      const handler = getHandler('ipc:get-provider-debt')
      const result = await handler(null, { providerId: pid }) as { ok: boolean; data: { balance: number } }
      expect(result.ok).toBe(true)
      expect(result.data?.balance).toBe(0)
    })

    it('devuelve saldo a favor (negativo) si solo hay pagos de más', async () => {
      const now = new Date().toISOString()
      const pid = providerIdFromName('credito x')
      db.insert(providers).values({ id: pid, name: 'Credito X', nameKey: 'credito x', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-credit-only',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Credito X',
        type: 'payment',
        amount: 50000,
        createdAt: now,
        createdBy: 'user-001',
      }).run()

      const handler = getHandler('ipc:get-provider-debt')
      const result = await handler(null, { providerId: pid }) as { ok: boolean; data: { balance: number } }
      expect(result.ok).toBe(true)
      expect(result.data?.balance).toBe(-50000)
    })

    it('incluye lastEventNotes del último movimiento', async () => {
      const pid = providerIdFromName('Prov Ajuste')
      const now = new Date().toISOString()
      db.insert(providers).values({
        id: pid, name: 'Prov Ajuste', nameKey: 'prov ajuste', createdAt: now,
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-adjust-1',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Prov Ajuste',
        type: 'debt',
        amount: 10000,
        createdAt: now,
        createdBy: 'user-001',
        notes: 'Ajuste de admin (Admin): dejó la deuda en $ 10.000',
      }).run()

      const handler = getHandler('ipc:get-provider-debt')
      const result = await handler(null, { providerId: pid }) as {
        ok: boolean
        data: { balance: number; lastEventNotes?: string }
      }
      expect(result.ok).toBe(true)
      expect(result.data?.balance).toBe(10000)
      expect(result.data?.lastEventNotes).toBe(
        'Ajuste de admin (Admin): dejó la deuda en $ 10.000',
      )
    })

    it('con Firebase usa el saldo compartido y no el historial local ya plegado', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(getLiveDebtState).mockReturnValue({ balance: 255978, confirmed: true })
      const pid = providerIdFromName('oso')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Oso', nameKey: 'oso', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-plegado',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Oso',
        type: 'debt',
        amount: 1780914,
        createdAt: '2026-10-22T12:00:00.000Z',
        createdBy: 'user-001',
        syncedAt: '2026-10-22T12:00:01.000Z',
      }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-cola',
        storeId: 'store-001',
        providerId: pid,
        provider: 'Oso',
        type: 'debt',
        amount: 255978,
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: now,
      }).run()

      const handler = getHandler('ipc:get-provider-debt')
      const result = await handler(null, { providerId: pid }) as { ok: boolean; data: { balance: number } }
      expect(result.ok).toBe(true)
      expect(result.data?.balance).toBe(255978)
      expect(readProviderCheckpointBalance).not.toHaveBeenCalled()
    })

    it('si el listener no tiene el par, lee el checkpoint de ese local y lo guarda', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(getLiveDebtState).mockReturnValue(null)
      vi.mocked(readProviderCheckpointBalance).mockResolvedValue(132500)
      const pid = providerIdFromName('bolsas')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Bolsas', nameKey: 'bolsas', createdAt: now }).run()
      db.insert(stores).values({ id: 'store-002', name: 'Local 2', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-viejo',
        storeId: 'store-002',
        providerId: pid,
        provider: 'Bolsas',
        type: 'debt',
        amount: 999999,
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: now,
      }).run()

      const handler = getHandler('ipc:get-provider-debt')
      const result = await handler(null, { providerId: pid, storeId: 'store-002' }) as {
        ok: boolean
        data: { balance: number; confirmed: boolean }
      }
      expect(result.ok).toBe(true)
      expect(result.data?.balance).toBe(132500)
      expect(result.data?.confirmed).toBe(true)
      expect(readProviderCheckpointBalance).toHaveBeenCalledWith(pid, 'store-002')
      const saved = db.select().from(debtBalanceSnapshots).all()
      expect(saved).toEqual([expect.objectContaining({
        kind: 'provider', entityId: pid, storeId: 'store-002', balance: 132500,
      })])
    })

    it('si la nube no contesta, usa el último saldo confirmado y no la suma local (Camarones 12/12)', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(getLiveDebtState).mockReturnValue(null)
      vi.mocked(readProviderCheckpointBalance).mockRejectedValue(new Error('unavailable'))
      const pid = providerIdFromName('oso')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Oso', nameKey: 'oso', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-plegado', storeId: 'store-001', providerId: pid, provider: 'Oso', type: 'debt',
        amount: 1_780_914, createdAt: '2026-10-22T12:00:00.000Z', createdBy: 'user-001',
        syncedAt: '2026-10-22T12:00:01.000Z',
      }).run()
      db.insert(debtBalanceSnapshots).values({
        kind: 'provider', entityId: pid, storeId: 'store-001', balance: 0,
        confirmedAt: '2026-12-11T20:00:00.000Z',
      }).run()

      const result = await getHandler('ipc:get-provider-debt')(null, { providerId: pid }) as {
        ok: boolean
        data: { balance: number; confirmed: boolean; lastConfirmedAt?: string }
      }
      expect(result.ok).toBe(true)
      expect(result.data.balance).toBe(0)
      expect(result.data.confirmed).toBe(false)
      expect(result.data.lastConfirmedAt).toBe('2026-12-11T20:00:00.000Z')
    })

    it('sin conexión no le pregunta a la nube y suma lo que falta subir al último saldo', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(getLiveDebtState).mockReturnValue({ balance: 10_000, confirmed: false })
      vi.mocked(isDebtBalanceLiveOffline).mockReturnValue(true)
      const pid = providerIdFromName('oso')
      const now = new Date().toISOString()
      db.insert(providers).values({ id: pid, name: 'Oso', nameKey: 'oso', createdAt: now }).run()
      db.insert(providerDebtEvents).values({
        id: 'evt-hoy', storeId: 'store-001', providerId: pid, provider: 'Oso', type: 'debt',
        amount: 5_000, createdAt: now, createdBy: 'user-001',
      }).run()

      const result = await getHandler('ipc:get-provider-debt')(null, { providerId: pid }) as {
        ok: boolean
        data: { balance: number; confirmed: boolean }
      }
      expect(result.data.balance).toBe(15_000)
      expect(result.data.confirmed).toBe(false)
      expect(readProviderCheckpointBalance).not.toHaveBeenCalled()
    })

    it('sin saldo confirmado ni movimientos igual avisa en vez de decir que no hay deuda', async () => {
      vi.mocked(isFirebaseAvailable).mockReturnValue(true)
      vi.mocked(getLiveDebtState).mockReturnValue({ balance: 0, confirmed: false })
      vi.mocked(isDebtBalanceLiveOffline).mockReturnValue(true)
      const pid = providerIdFromName('nuevo')
      const result = await getHandler('ipc:get-provider-debt')(null, { providerId: pid }) as {
        ok: boolean
        data: { balance: number; confirmed: boolean } | null
      }
      expect(result.ok).toBe(true)
      expect(result.data).toEqual(expect.objectContaining({ balance: 0, confirmed: false }))
    })

    it('rechaza payload inválido — providerId vacío', async () => {
      const handler = getHandler('ipc:get-provider-debt')
      const result = await handler(null, { providerId: '' }) as { ok: boolean; code: string }
      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_PAYLOAD')
    })
  })

  describe('GET_PROVIDER_NAMES (ipc:get-provider-names)', () => {
    it('devuelve lista vacía si no hay proveedores en cache', () => {
      const handler = getHandler('ipc:get-provider-names')
      const result = handler(null) as { ok: boolean; data: string[] }
      expect(result.ok).toBe(true)
      expect(result.data).toHaveLength(0)
    })

    it('devuelve los proveedores del cache local (creados al registrar gastos)', () => {
      const expenseHandler = getHandler('ipc:register-expense')
      expenseHandler(null, { provider: 'Carnicero Pedro', amount: 5000 })

      const handler = getHandler('ipc:get-provider-names')
      const result = handler(null) as { ok: boolean; data: string[] }
      expect(result.ok).toBe(true)
      expect(result.data).toContain('Carnicero Pedro')
    })
  })
})
