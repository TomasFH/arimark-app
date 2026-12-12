/**
 * Correcciones de un turno cerrado: anular una venta, agregar y anular un gasto.
 * La ficha sellada no cambia; cada corrección queda anotada con motivo y quién.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { fillMissingRevisionDeltas } from '../../db/revisionMoneyDelta'
import {
  stores, users, shifts, products, sales, saleItems, salePayments, expenses, customers, debtEvents,
  providers, providerDebtEvents, merchandiseIntakes, shiftRevisions,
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
vi.mock('../auth.handler', () => ({
  getStoredAdminSession: vi.fn().mockReturnValue(null),
  registerAuthHandlers: vi.fn(),
}))
vi.mock('../inactivityDaemon', () => ({
  notifySaleOccurred: vi.fn(),
}))
vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-tenant' })),
}))
vi.mock('../../licensing/firebase', () => ({
  isFirebaseAvailable: vi.fn(() => false),
  getFirebaseApp: vi.fn(),
}))
vi.mock('../../licensing/saleSync', () => ({
  pushUnsyncedSales: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/customerDebtSync', () => ({
  pushUnsyncedCustomerDebtOps: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/providerSync', () => ({
  pushUnsyncedDebtEvents: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/expenseSync', () => ({
  pushUnsyncedExpenses: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../../licensing/shiftRevisionSync', () => ({
  pushUnsyncedShiftRevisions: vi.fn().mockResolvedValue(undefined),
  pullShiftRevisions: vi.fn().mockResolvedValue(0),
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerSaleHandlers } from '../sale.handler'
import { registerShiftRevisionHandlers } from '../shiftRevision.handler'
import { computeShiftMoney } from '../../db/shiftMoney'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const CASHIER = { userId: 'user-002', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-hoy', displayName: 'Beto' }
const SALE_ID = 'aaaaaaaa-0000-0000-0000-000000000001'
const FIADO_ID = 'aaaaaaaa-0000-0000-0000-000000000002'

describe('correcciones de un turno cerrado', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']
  const startedAt = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString()
  const closedAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()

  function sealedSold(): number | null {
    return db.select().from(shifts).where(eq(shifts.id, 'shift-cerrado')).get()?.soldTotal ?? null
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: startedAt }).run()
    db.insert(users).values([
      { id: 'user-001', name: 'Ana', storeId: 'store-001', role: 'cashier', active: true, createdAt: startedAt },
      { id: 'user-002', name: 'Beto', storeId: 'store-001', role: 'cashier', active: true, createdAt: startedAt },
    ]).run()
    db.insert(shifts).values([
      {
        id: 'shift-cerrado', storeId: 'store-001', userId: 'user-001', shiftType: 'morning', startedAt, closedAt,
        openingCash: 0, source: 'desktop', openedLocally: true, soldTotal: 15_000, moneySnapshottedAt: closedAt,
      },
      {
        id: 'shift-viejo', storeId: 'store-001', userId: 'user-001', shiftType: 'morning',
        startedAt: '2026-01-05T12:00:00.000Z', closedAt: '2026-01-05T20:00:00.000Z', openingCash: 0, source: 'desktop',
      },
      {
        id: 'shift-hoy', storeId: 'store-001', userId: 'user-002', shiftType: 'evening',
        startedAt: closedAt, openingCash: 0, source: 'desktop', openedLocally: true,
      },
    ]).run()
    db.insert(products).values({ id: 'prod-1', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, active: true, createdAt: startedAt }).run()
    db.insert(customers).values({ id: 'cli-1', storeId: 'store-001', name: 'Juan', active: true, createdAt: startedAt, createdBy: 'user-001' }).run()
    // Una venta en efectivo y un fiado, los dos del turno cerrado.
    db.insert(sales).values([
      { id: SALE_ID, storeId: 'store-001', shiftId: 'shift-cerrado', total: 5000, status: 'confirmed', createdAt: startedAt, createdBy: 'user-001', syncedAt: closedAt },
      { id: FIADO_ID, storeId: 'store-001', shiftId: 'shift-cerrado', total: 10_000, isDebt: true, status: 'confirmed', createdAt: startedAt, createdBy: 'user-001', customerId: 'cli-1' },
    ]).run()
    db.insert(saleItems).values({ id: 'item-1', saleId: SALE_ID, productId: 'prod-1', quantity: 1, unitPrice: 5000, subtotal: 5000 }).run()
    db.insert(salePayments).values({ id: 'pay-1', saleId: SALE_ID, paymentMethod: 'cash', amount: 5000, createdAt: startedAt, createdBy: 'user-001' }).run()
    db.insert(debtEvents).values({
      id: 'fiado-1', customerId: 'cli-1', saleId: FIADO_ID, storeId: 'store-001', eventType: 'created',
      amount: 10_000, shiftId: 'shift-cerrado', createdAt: startedAt, createdBy: 'user-001',
    }).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(CASHIER as ReturnType<typeof getActiveSession>)
    registerSaleHandlers()
    registerShiftRevisionHandlers()
  })

  it('anular una venta la marca anulada, la vuelve a subir y deja anotado quién y por qué', async () => {
    const result = getHandler('ipc:void-closed-shift-sale')(null, {
      shiftId: 'shift-cerrado', saleId: SALE_ID, reason: 'Se cobró dos veces',
    })
    expect(result).toMatchObject({ ok: true })
    expect(db.select().from(sales).where(eq(sales.id, SALE_ID)).get()).toMatchObject({ status: 'cancelled', syncedAt: null })
    // La ficha sellada no se toca.
    expect(sealedSold()).toBe(15_000)
    const list = await getHandler('ipc:list-shift-revisions')(null, { shiftId: 'shift-cerrado' }) as {
      ok: boolean; data: Array<{ kind: string; reason: string; before: string; after: string; createdByName: string }>
    }
    expect(list.data).toEqual([expect.objectContaining({
      kind: 'void_sale', reason: 'Se cobró dos veces', after: 'Anulada', createdByName: 'Beto',
    })])
    expect(list.data[0]!.before).toMatch(/5\.000/)
  })

  it('agregar una venta olvidada la suma al turno con la hora del cierre y anota quién y por qué', async () => {
    const result = getHandler('ipc:add-closed-shift-sale')(null, {
      shiftId: 'shift-cerrado', amount: 12_500, method: 'debit', reason: 'No se cargó el ticket',
    }) as { ok: boolean; data: { id: string } }
    expect(result.ok).toBe(true)
    const sale = db.select().from(sales).where(eq(sales.id, result.data.id)).get()
    expect(sale).toMatchObject({
      shiftId: 'shift-cerrado', total: 12_500, status: 'confirmed', manualEntry: true, createdAt: closedAt, syncedAt: null,
    })
    expect(db.select().from(salePayments).where(eq(salePayments.saleId, result.data.id)).all())
      .toEqual([expect.objectContaining({ paymentMethod: 'debit', amount: 12_500, createdBy: 'user-002' })])
    // La ficha sellada no se toca.
    expect(sealedSold()).toBe(15_000)
    const list = await getHandler('ipc:list-shift-revisions')(null, { shiftId: 'shift-cerrado' }) as {
      ok: boolean; data: Array<{ kind: string; after: string; createdByName: string }>
    }
    expect(list.data).toEqual([expect.objectContaining({ kind: 'add_sale', createdByName: 'Beto' })])
    expect(list.data[0]!.after).toMatch(/12\.500 en débito/)
  })

  it('una venta olvidada sin forma de pago queda «sin saber el medio»: suma en lo vendido, no en el efectivo', async () => {
    const result = getHandler('ipc:add-closed-shift-sale')(null, {
      shiftId: 'shift-cerrado', amount: 10_000, reason: 'Talón sin venta',
    }) as { ok: boolean; data: { id: string } }
    expect(result.ok).toBe(true)
    expect(db.select().from(salePayments).where(eq(salePayments.saleId, result.data.id)).all())
      .toEqual([expect.objectContaining({ paymentMethod: 'unknown', amount: 10_000 })])
    const money = computeShiftMoney(db as never, 'shift-cerrado')
    expect(money.soldTotal).toBe(25_000)
    expect(money.cashTotal).not.toBeGreaterThan(15_000)
    expect(money.cardWalletTotal).toBe(0)
    const list = await getHandler('ipc:list-shift-revisions')(null, { shiftId: 'shift-cerrado' }) as {
      data: Array<{ after: string }>
    }
    expect(list.data[0]!.after).toMatch(/sin saber el medio/)
  })

  describe('cuánto mueve cada corrección (lo suma el Resumen encima de la ficha)', () => {
    function lastDelta(): Record<string, number> {
      const rows = db.select().from(shiftRevisions).all()
      return JSON.parse(rows.at(-1)!.moneyDeltaJson ?? 'null') as Record<string, number>
    }

    it('venta olvidada sin saber el medio: suma en lo vendido y en «sin saber el medio», no en efectivo', () => {
      getHandler('ipc:add-closed-shift-sale')(null, { shiftId: 'shift-cerrado', amount: 10_000, reason: 'Talón sin venta' })
      expect(lastDelta()).toMatchObject({ soldTotal: 10_000, unknownTotal: 10_000, cashTotal: 0, cardWalletTotal: 0 })
    })

    it('venta olvidada en débito: suma en lo vendido, en tarjeta y en débito', () => {
      getHandler('ipc:add-closed-shift-sale')(null, { shiftId: 'shift-cerrado', amount: 3_000, method: 'debit', reason: 'Apareció en el posnet' })
      expect(lastDelta()).toMatchObject({ soldTotal: 3_000, cardWalletTotal: 3_000, debit: 3_000, unknownTotal: 0 })
    })

    it('anular una venta en efectivo resta lo vendido y el efectivo', () => {
      getHandler('ipc:void-closed-shift-sale')(null, { shiftId: 'shift-cerrado', saleId: SALE_ID, reason: 'Se cobró dos veces' })
      expect(lastDelta()).toMatchObject({ soldTotal: -5_000, cashTotal: -5_000 })
    })

    it('anular un fiado resta lo vendido y el fiado nuevo', () => {
      getHandler('ipc:void-closed-shift-sale')(null, { shiftId: 'shift-cerrado', saleId: FIADO_ID, reason: 'No se llevó nada' })
      expect(lastDelta()).toMatchObject({ soldTotal: -10_000, debtTotal: -10_000, cashTotal: 0 })
    })

    it('una corrección vieja sin el dato se rearma igual que la nueva y se vuelve a subir', () => {
      getHandler('ipc:add-closed-shift-sale')(null, { shiftId: 'shift-cerrado', amount: 10_000, reason: 'Talón sin venta' })
      getHandler('ipc:void-closed-shift-sale')(null, { shiftId: 'shift-cerrado', saleId: FIADO_ID, reason: 'No se llevó nada' })
      const added = getHandler('ipc:add-closed-shift-expense')(null, {
        shiftId: 'shift-cerrado', concept: 'Bolsas', amount: 2_500, reason: 'Se olvidó',
      }) as { data: { id: string } }
      getHandler('ipc:void-closed-shift-expense')(null, { shiftId: 'shift-cerrado', expenseId: added.data.id, reason: 'Era de otro día' })
      const original = new Map(db.select().from(shiftRevisions).all().map(row => [row.id, JSON.parse(row.moneyDeltaJson!)]))
      expect(original.size).toBe(4)
      // Como las guardaba la 0.7.14: sin el dato y ya subidas.
      db.update(shiftRevisions).set({ moneyDeltaJson: null, syncedAt: closedAt }).run()

      expect(fillMissingRevisionDeltas(db as never)).toBe(4)
      for (const row of db.select().from(shiftRevisions).all()) {
        expect(JSON.parse(row.moneyDeltaJson!), row.kind).toEqual(original.get(row.id))
        expect(row.syncedAt).toBeNull()
      }
    })

    it('una visita corregida no se rearma: queda sin el dato', () => {
      db.insert(shiftRevisions).values({
        id: 'rev-visita', shiftId: 'shift-cerrado', storeId: 'store-001', kind: 'visit', reason: 'Mal cargada',
        refId: 'intake-x', createdBy: 'user-001', createdAt: closedAt, syncedAt: closedAt,
      }).run()
      expect(fillMissingRevisionDeltas(db as never)).toBe(0)
      expect(db.select().from(shiftRevisions).where(eq(shiftRevisions.id, 'rev-visita')).get()?.moneyDeltaJson).toBeNull()
    })

    it('un gasto olvidado suma en gastos', () => {
      getHandler('ipc:add-closed-shift-expense')(null, { shiftId: 'shift-cerrado', concept: 'Bolsas', amount: 2_500, reason: 'Se olvidó' })
      expect(lastDelta()).toMatchObject({ expenseTotal: 2_500, soldTotal: 0 })
    })
  })

  it('no agrega una venta sin motivo ni a un turno viejo', () => {
    expect(getHandler('ipc:add-closed-shift-sale')(null, {
      shiftId: 'shift-cerrado', amount: 1000, method: 'cash', reason: '',
    })).toMatchObject({ ok: false, code: 'REASON_REQUIRED' })
    expect(getHandler('ipc:add-closed-shift-sale')(null, {
      shiftId: 'shift-viejo', amount: 1000, method: 'cash', reason: 'Se olvidó',
    })).toMatchObject({ ok: false, code: 'TOO_OLD' })
  })

  it('anular un fiado devuelve la deuda del cliente', () => {
    const result = getHandler('ipc:void-closed-shift-sale')(null, {
      shiftId: 'shift-cerrado', saleId: FIADO_ID, reason: 'No se llevó nada',
    })
    expect(result).toMatchObject({ ok: true })
    const back = db.select().from(debtEvents).where(eq(debtEvents.eventType, 'cancelled')).get()
    expect(back).toMatchObject({ amount: -10_000, customerId: 'cli-1', createdBy: 'user-002' })
    expect(back?.notes).toContain('No se llevó nada')
  })

  it('si la deuda ya se canceló desde Fiados, anular el fiado no la deja a favor', () => {
    // Primero se cancela la deuda en Fiados (sin venta), después se anula la venta.
    db.insert(debtEvents).values({
      id: 'cancelada-en-fiados', customerId: 'cli-1', saleId: null, storeId: 'store-001', eventType: 'cancelled',
      amount: -10_000, notes: 'Se acordó con el cliente', createdAt: new Date().toISOString(), createdBy: 'user-002',
    }).run()
    const result = getHandler('ipc:void-closed-shift-sale')(null, {
      shiftId: 'shift-cerrado', saleId: FIADO_ID, reason: 'No se llevó nada',
    })
    expect(result).toMatchObject({ ok: true })
    expect(db.select().from(sales).where(eq(sales.id, FIADO_ID)).get()?.status).toBe('cancelled')
    const balance = db.select().from(debtEvents).where(eq(debtEvents.customerId, 'cli-1')).all()
      .reduce((sum, ev) => sum + ev.amount, 0)
    expect(balance).toBe(0)
  })

  it('agregar un gasto olvidado lo suma al turno y queda anotado', () => {
    const result = getHandler('ipc:add-closed-shift-expense')(null, {
      shiftId: 'shift-cerrado', concept: 'Bolsas', amount: 3000, reason: 'Se olvidó de cargarlo',
    }) as { ok: boolean; data: { id: string } }
    expect(result.ok).toBe(true)
    expect(db.select().from(expenses).where(eq(expenses.id, result.data.id)).get())
      .toMatchObject({ shiftId: 'shift-cerrado', amount: 3000, concept: 'Bolsas' })
    expect(computeShiftMoney(db as unknown as ReturnType<typeof getDb>, 'shift-cerrado').expenseTotal).toBe(3000)
    expect(db.select().from(shiftRevisions).all()[0]).toMatchObject({ kind: 'add_expense', refId: result.data.id })
    expect(sealedSold()).toBe(15_000)
  })

  it('anular un gasto lo deja tachado, deja de sumar y devuelve el pago al proveedor', () => {
    db.insert(providers).values({ id: 'oso', name: 'Oso', nameKey: 'oso', createdAt: startedAt }).run()
    db.insert(expenses).values({
      id: 'gasto-1', storeId: 'store-001', shiftId: 'shift-cerrado', concept: 'Pago al Oso', providerId: 'oso',
      amount: 20_000, createdAt: startedAt, createdBy: 'user-001',
    }).run()
    db.insert(providerDebtEvents).values({
      id: 'pago-oso', storeId: 'store-001', providerId: 'oso', provider: 'Oso', type: 'payment', amount: 20_000,
      expenseId: 'gasto-1', shiftId: 'shift-cerrado', createdAt: startedAt, createdBy: 'user-001',
    }).run()
    const result = getHandler('ipc:void-closed-shift-expense')(null, {
      shiftId: 'shift-cerrado', expenseId: 'gasto-1', reason: 'Se cargó en el turno equivocado',
    })
    expect(result).toMatchObject({ ok: true })
    expect(db.select().from(expenses).where(eq(expenses.id, 'gasto-1')).get()).toMatchObject({
      voidedByName: 'Beto', voidedReason: 'Se cargó en el turno equivocado', syncedAt: null,
    })
    expect(computeShiftMoney(db as unknown as ReturnType<typeof getDb>, 'shift-cerrado').expenseTotal).toBe(0)
    const balance = db.select().from(providerDebtEvents).all()
      .reduce((sum, ev) => sum + (ev.type === 'debt' ? ev.amount : -ev.amount), 0)
    expect(balance).toBe(0)
    expect(getHandler('ipc:void-closed-shift-expense')(null, {
      shiftId: 'shift-cerrado', expenseId: 'gasto-1', reason: 'Otra vez',
    })).toMatchObject({ ok: false, code: 'ALREADY_VOIDED' })
  })

  it('el gasto de una visita se anula desde la visita', () => {
    db.insert(expenses).values({
      id: 'gasto-visita', storeId: 'store-001', shiftId: 'shift-cerrado', amount: 1000, createdAt: startedAt, createdBy: 'user-001',
    }).run()
    db.insert(merchandiseIntakes).values({
      id: 'visita-1', storeId: 'store-001', shiftId: 'shift-cerrado', paymentKind: 'paid_now', paidAmount: 1000,
      debtAmount: 0, expenseId: 'gasto-visita', createdBy: 'user-001', createdAt: startedAt,
    }).run()
    expect(getHandler('ipc:void-closed-shift-expense')(null, {
      shiftId: 'shift-cerrado', expenseId: 'gasto-visita', reason: 'Duplicada',
    })).toMatchObject({ ok: false, code: 'IS_VISIT' })
  })

  it('un turno de hace semanas o uno abierto no se corrige desde acá', () => {
    const add = getHandler('ipc:add-closed-shift-expense')
    expect(add(null, { shiftId: 'shift-viejo', concept: 'X', amount: 1, reason: 'Motivo' }))
      .toMatchObject({ ok: false, code: 'TOO_OLD' })
    expect(add(null, { shiftId: 'shift-hoy', concept: 'X', amount: 1, reason: 'Motivo' }))
      .toMatchObject({ ok: false, code: 'SHIFT_OPEN' })
    expect(db.select().from(expenses).all()).toHaveLength(0)
  })

  it('pide motivo y rechaza datos mal formados', () => {
    expect(getHandler('ipc:void-closed-shift-sale')(null, { shiftId: 'shift-cerrado', saleId: SALE_ID, reason: ' a ' }))
      .toMatchObject({ ok: false, code: 'REASON_REQUIRED' })
    expect(getHandler('ipc:void-closed-shift-sale')(null, { shiftId: 'shift-cerrado', saleId: 'no-uuid', reason: 'Motivo' }))
      .toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(getHandler('ipc:add-closed-shift-expense')(null, { shiftId: 'shift-cerrado', concept: 'X', amount: -5, reason: 'Motivo' }))
      .toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(db.select().from(sales).where(eq(sales.id, SALE_ID)).get()?.status).toBe('confirmed')
  })

  it('una venta de otro turno no se anula desde este', () => {
    expect(getHandler('ipc:void-closed-shift-sale')(null, {
      shiftId: 'shift-viejo', saleId: SALE_ID, reason: 'Motivo',
    })).toMatchObject({ ok: false, code: 'TOO_OLD' })
  })
})
