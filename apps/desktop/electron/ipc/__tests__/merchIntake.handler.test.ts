import { describe, it, expect, vi, beforeEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import {
  stores,
  users,
  shifts,
  merchandiseIntakes,
  merchandiseIntakeLines,
  merchWeekPulls,
  expenses,
  products,
  providerDebtEvents,
  providerPurchasePrices,
  providers,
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

vi.mock('../../licensing/debtBalanceLive', () => ({
  getLiveDebtState: vi.fn(() => null),
  isDebtBalanceLiveOffline: vi.fn(() => true),
  isDebtBalanceLiveRunning: vi.fn(() => false),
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
import { pullMerchandiseIntakesForStoreWeek } from '../../licensing/merchIntakeSync'
import { isFirebaseAvailable } from '../../licensing/firebase'
import { formatMerchVisitQty, mondayWeekRange, type MerchIntakeLineSnapshot, type MerchVisitFormLine } from '@carniceria/shared'
import { registerMerchIntakeHandlers } from '../merchIntake.handler'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown

function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'shift-001', displayName: 'Ana' }

const MAPLE_LINE = {
  productId: 'prod-maple',
  name: 'Maple',
  catalogUnit: 'unit' as const,
  purchasePackLabel: 'Cajón',
  purchasePackContents: 12,
  kg: null,
  packCount: 2,
  count: null,
  weightsKg: [] as number[],
  unitCost: 9000,
}

const FORM_LINE = {
  key: 'k1',
  productId: 'prod-maple',
  name: 'Maple',
  catalogUnit: 'unit' as const,
  purchasePackLabel: 'Cajón',
  purchasePackContents: 12,
  kgRaw: '',
  packCountRaw: '2',
  countRaw: '',
  weightRaws: [] as string[],
  unitCostRaw: '9000',
  weighPieces: false,
}

describe('merchIntake.handler visita', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.mocked(pullMerchandiseIntakesForStoreWeek).mockResolvedValue(0)
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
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
  })

  it('rechaza confirmar sin líneas', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [],
      amount: 0,
      acceptPriceUpdates: true,
      provider: 'Oso',
    }) as { ok: boolean; code?: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('INVALID_PAYLOAD')
  })

  it('rechaza visita sin proveedor', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      amount: 0,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(false)
  })

  it('guarda centavos en el unitario y redondea el total de la línea', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: 'prod-bondiola',
        name: 'Bondiola',
        catalogUnit: 'kg',
        purchasePackLabel: null,
        purchasePackContents: null,
        kg: 5,
        packCount: null,
        count: null,
        weightsKg: [],
        unitCost: 4800.5,
      }],
      provider: 'Oso',
      amount: 24_003,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    const line = db.select().from(merchandiseIntakeLines).all()[0]
    expect(line?.unitCost).toBe(4800.5)
    expect(line?.costTotal).toBe(24_003)
    expect(db.select().from(providerPurchasePrices).all()[0]?.unitCost).toBe(4800.5)
    expect(db.select().from(expenses).all()[0]?.amount).toBe(24_003)
    expect(db.select().from(merchandiseIntakes).all()[0]?.paidAmount).toBe(24_003)
  })

  it('confirma maple: cajones, gasto y deuda', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 0,
      newDebtAmount: 18_000,
      acceptPriceUpdates: true,
    }) as { ok: boolean; data?: { id: string; expenseId: string } }
    expect(result.ok).toBe(true)
    const intake = db.select().from(merchandiseIntakes).all()[0]
    const line = db.select().from(merchandiseIntakeLines).all()[0]
    const expense = db.select().from(expenses).all()[0]
    const event = db.select().from(providerDebtEvents).all()[0]
    expect(intake?.status).toBe('confirmed')
    expect(intake?.expenseId).toBe(expense?.id)
    expect(line?.packCount).toBe(2)
    expect(line?.unitCount).toBe(24)
    expect(line?.unitCost).toBe(9000)
    expect(line?.costTotal).toBe(18_000)
    expect(expense?.amount).toBe(0)
    expect(event?.type).toBe('debt')
    expect(event?.amount).toBe(18_000)
    const price = db.select().from(providerPurchasePrices).all()[0]
    expect(price?.unitCost).toBe(9000)
  })

  it('«No se vende» queda recordado con su forma y su precio, sin crear producto', async () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: null, name: 'Pan rallado', catalogUnit: 'kg', purchasePackLabel: null, purchasePackContents: null,
        kg: 5, packCount: null, count: null, weightsKg: [], unitCost: 1500, notForSale: true,
      }],
      provider: 'Oso',
      amount: 7500,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(products).all().some(p => p.name === 'Pan rallado')).toBe(false)
    const price = db.select().from(providerPurchasePrices).all()[0]
    expect(price).toMatchObject({ name: 'Pan rallado', costUnit: 'kg', unitCost: 1500, notForSale: true })

    const listed = await getHandler('ipc:get-provider-purchase-prices')(null, { providerId: price!.providerId }) as {
      ok: boolean; data: Array<{ name: string; notForSale: boolean }>
    }
    expect(listed.data).toEqual([expect.objectContaining({ name: 'Pan rallado', notForSale: true })])
  })

  it('si no acepta el precio nuevo, la memoria queda igual', () => {
    getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 0,
      newDebtAmount: 18_000,
      acceptPriceUpdates: true,
    })
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{ ...MAPLE_LINE, packCount: 1, unitCost: 11_000 }],
      provider: 'Oso',
      amount: 0,
      newDebtAmount: 11_000,
      acceptPriceUpdates: false,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    const prices = db.select().from(providerPurchasePrices).all()
    expect(prices).toHaveLength(1)
    expect(prices[0]?.unitCost).toBe(9000)
    const lines = db.select().from(merchandiseIntakeLines).all()
    const last = lines[lines.length - 1]
    expect(last?.unitCost).toBe(11_000)
    expect(last?.costTotal).toBe(11_000)
  })

  it('guarda, lee y descarta el borrador del turno', () => {
    const saved = getHandler('ipc:save-merch-visit-draft')(null, {
      provider: 'Oso',
      lines: [FORM_LINE],
      notes: 'Hielo',
    }) as { ok: boolean; data?: { id: string } }
    expect(saved.ok).toBe(true)
    const draft = getHandler('ipc:get-merch-visit-draft')(null) as {
      ok: boolean
      data: { providerName: string | null; notes: string | null; lines: Array<{ name: string }> } | null
    }
    expect(draft.ok).toBe(true)
    expect(draft.data?.providerName).toBe('Oso')
    expect(draft.data?.notes).toBe('Hielo')
    expect(draft.data?.lines[0]?.name).toBe('Maple')
    const discarded = getHandler('ipc:discard-merch-visit-draft')(null) as { ok: boolean }
    expect(discarded.ok).toBe(true)
    const empty = getHandler('ipc:get-merch-visit-draft')(null) as { data: unknown }
    expect(empty.data).toBeNull()
  })

  it('lista solo visitas confirmadas', async () => {
    getHandler('ipc:save-merch-visit-draft')(null, {
      provider: 'Oso',
      lines: [FORM_LINE],
    })
    const empty = await getHandler('ipc:list-shift-merch')(null) as { ok: boolean; data: unknown[] }
    expect(empty.ok).toBe(true)
    expect(empty.data).toHaveLength(0)

    getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 18_000,
      acceptPriceUpdates: true,
    })
    vi.mocked(pullMerchandiseIntakesForStoreWeek).mockClear()
    const list = await getHandler('ipc:list-shift-merch')(null) as {
      ok: boolean
      data: Array<{ createdByName: string }>
    }
    expect(list.data).toHaveLength(1)
    expect(list.data[0]?.createdByName).toBe('Ana')
    expect(vi.mocked(pullMerchandiseIntakesForStoreWeek)).not.toHaveBeenCalled()
  })

  it('rechaza listado con weekOffset inválido', async () => {
    const result = await getHandler('ipc:list-shift-merch')(null, { weekOffset: 2 }) as {
      ok: boolean
      code?: string
    }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('INVALID_PAYLOAD')
  })

  it('confirma reutilizando el id del borrador', () => {
    const saved = getHandler('ipc:save-merch-visit-draft')(null, {
      provider: 'Oso',
      lines: [FORM_LINE],
    }) as { ok: boolean; data: { id: string } }
    const confirmed = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 0,
      newDebtAmount: 18_000,
      acceptPriceUpdates: true,
    }) as { ok: boolean; data: { id: string } }
    expect(confirmed.ok).toBe(true)
    expect(confirmed.data.id).toBe(saved.data.id)
    expect(db.select().from(merchandiseIntakes).all()).toHaveLength(1)
    expect(db.select().from(merchandiseIntakes).all()[0]?.status).toBe('confirmed')
  })

  it('media res: kilos por pieza, sin gasto ni deuda', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: null,
        name: 'Media res',
        catalogUnit: null,
        purchasePackLabel: null,
        purchasePackContents: null,
        kg: null,
        packCount: null,
        count: null,
        weightsKg: [100, 98],
        unitCost: 0,
      }],
      provider: 'Frigorífico',
      visitKind: 'media_res',
      acceptPriceUpdates: false,
    }) as { ok: boolean; data?: { id: string; expenseId: string | null } }
    expect(result.ok).toBe(true)
    expect(result.data?.expenseId).toBeNull()
    const line = db.select().from(merchandiseIntakeLines).all()[0]
    expect(line?.count).toBe(2)
    expect(line?.netKg).toBe(198)
    expect(line?.costTotal).toBe(0)
    expect(line?.productId).toBeNull()
    expect(db.select().from(expenses).all()).toHaveLength(0)
    expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)
  })

  it('delantero: queda anotado sin gasto ni deuda', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: null,
        name: 'Delantero',
        catalogUnit: null,
        purchasePackLabel: null,
        purchasePackContents: null,
        kg: null,
        packCount: null,
        count: 1,
        weightsKg: [64.5],
        unitCost: 0,
        moneyRole: 'none',
      }],
      provider: 'Frigorífico',
      visitKind: 'media_res',
      acceptPriceUpdates: false,
    }) as { ok: boolean; data?: { expenseId: string | null } }
    expect(result.ok).toBe(true)
    expect(result.data?.expenseId).toBeNull()
    const line = db.select().from(merchandiseIntakeLines).all().find(row => row.rubroName === 'Delantero')
    expect(line?.rubroId).toBe('custom:delantero')
    expect(line?.netKg).toBe(64.5)
    expect(line?.costTotal).toBe(0)
    expect(db.select().from(expenses).all()).toHaveLength(0)
    expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)
  })

  it('pollo: cajones × precio, kilos como hecho', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: null,
        name: 'Pollo',
        catalogUnit: 'unit',
        purchasePackLabel: 'Cajón',
        purchasePackContents: null,
        kg: null,
        packCount: 2,
        count: null,
        weightsKg: [18, 19],
        unitCost: 9000,
        costUnit: 'pack',
      }],
      provider: 'Granja',
      visitKind: 'chicken',
      amount: 0,
      newDebtAmount: 18_000,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    const line = db.select().from(merchandiseIntakeLines).all()[0]
    expect(line?.packCount).toBe(2)
    expect(line?.netKg).toBe(37)
    expect(line?.costUnit).toBe('pack')
    expect(line?.costTotal).toBe(18_000)
    expect(db.select().from(expenses).all()).toHaveLength(1)
    expect(db.select().from(providerDebtEvents).all()[0]?.type).toBe('debt')
  })

  it('3 bolsas de 5 kg: guarda 15 kg, cobra por bolsa y recuerda el envase', async () => {
    const patitas = {
      productId: null,
      name: 'Patitas de pollo',
      catalogUnit: 'unit' as const,
      purchasePackLabel: 'Bolsa',
      purchasePackContents: null,
      kg: null,
      packCount: 3,
      count: null,
      weightsKg: [],
      unitCost: 12_000,
      costUnit: 'pack' as const,
      packKg: 5,
    }
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [patitas], provider: 'Guido', visitKind: 'catalog', amount: 36_000, acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    const line = db.select().from(merchandiseIntakeLines).all()[0]!
    expect(line).toMatchObject({ packCount: 3, packKg: 5, netKg: 15, packLabel: 'Bolsa', costTotal: 36_000 })
    expect(db.select().from(expenses).all()[0]?.amount).toBe(36_000)
    // Si no estaba en el catálogo, se crea por kilo.
    expect(db.select().from(products).where(eq(products.id, line.productId!)).get()?.unit).toBe('kg')

    const providerId = db.select().from(merchandiseIntakes).all()[0]!.providerId!
    const prices = await getHandler('ipc:get-provider-purchase-prices')(null, { providerId }) as {
      ok: boolean; data: Array<Record<string, unknown>>
    }
    expect(prices.data[0]).toMatchObject({ costUnit: 'pack', unitCost: 12_000, packKg: 5, packLabel: 'Bolsa', packContents: null })

    const week = await getHandler('ipc:list-merch-week')(null, { weekOffset: 0, storeIdFilter: 'store-001' }) as {
      data: { providers: Array<{ deliveries: Array<{ lines: MerchIntakeLineSnapshot[] }> }> }
    }
    expect(formatMerchVisitQty(week.data.providers[0]!.deliveries[0]!.lines[0]!)).toBe('3 bolsas · 15 kg')
  })

  it('rechaza kilos por envase en cero o negativos', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{ ...MAPLE_LINE, costUnit: 'pack', packKg: 0 }], provider: 'Guido', amount: 0, acceptPriceUpdates: true,
    }) as { ok: boolean; code?: string }
    expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
  })

  it('el borrador guarda los kilos por envase', () => {
    const saved = getHandler('ipc:save-merch-visit-draft')(null, {
      provider: 'Guido', lines: [{ ...FORM_LINE, purchasePackLabel: 'Bolsa', packKgRaw: '2,5' }],
    }) as { ok: boolean }
    expect(saved.ok).toBe(true)
    const draft = getHandler('ipc:get-merch-visit-draft')(null) as { data: { lines: MerchVisitFormLine[] } }
    expect(draft.data.lines[0]).toMatchObject({ purchasePackLabel: 'Bolsa', packKgRaw: '2,5' })
  })

  it('persiste intake_kind del proveedor al confirmar', () => {
    getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: null,
        name: 'Media res',
        catalogUnit: null,
        purchasePackLabel: null,
        purchasePackContents: null,
        kg: null,
        packCount: null,
        count: null,
        weightsKg: [110],
        unitCost: 0,
      }],
      provider: 'Frigorífico Sur',
      visitKind: 'media_res',
      notes: 'sin hueso',
      acceptPriceUpdates: false,
    })
    const row = db.select().from(providers).all()[0]
    expect(row?.intakeKind).toBe('media_res')
    expect(db.select().from(merchandiseIntakes).all()[0]?.notes).toBe('sin hueso')
  })

  it('media res rechaza si el renglón no es por pieza', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Frigorífico',
      visitKind: 'media_res',
      acceptPriceUpdates: false,
    }) as { ok: boolean; code?: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('INVALID_LINE')
  })

  it('rechaza producto sin precio de compra', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{ ...MAPLE_LINE, unitCost: 0 }],
      provider: 'Oso',
      amount: 0,
      acceptPriceUpdates: true,
    }) as { ok: boolean; code?: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('INVALID_LINE')
  })

  it('confirma con pago de deuda anterior sin sumarla al paidAmount', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 20_000,
      newDebtAmount: 0,
      paysOldDebt: 2_000,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(expenses).all()[0]?.amount).toBe(22_000)
    expect(db.select().from(merchandiseIntakes).all()[0]?.paidAmount).toBe(20_000)
    const events = db.select().from(providerDebtEvents).all()
    expect(events).toHaveLength(1)
    expect(events[0]?.type).toBe('payment')
    expect(events[0]?.amount).toBe(2_000)
  })

  it('guarda la deuda antes y después de la visita: la cuenta de la cajera (caso Guido)', () => {
    const first = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{ ...MAPLE_LINE, packCount: 1, unitCost: 2_440_692 }],
      provider: 'Guido',
      amount: 0,
      newDebtAmount: 2_440_692,
      acceptPriceUpdates: true,
    }) as { ok: boolean; data: { id: string } }
    expect(first.ok).toBe(true)
    const visit = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{ ...MAPLE_LINE, packCount: 1, unitCost: 1_187_300 }],
      provider: 'Guido',
      amount: 1_187_300,
      paysOldDebt: 112_700,
      acceptPriceUpdates: true,
    }) as { ok: boolean; data: { id: string } }
    expect(visit.ok).toBe(true)
    const rows = db.select().from(merchandiseIntakes).all()
    expect(rows.find(row => row.id === first.data.id))
      .toMatchObject({ debtBefore: 0, debtAfter: 2_440_692, debtConfirmed: true })
    expect(rows.find(row => row.id === visit.data.id))
      .toMatchObject({ debtBefore: 2_440_692, debtAfter: 2_327_992, debtConfirmed: true })
  })

  it('sin internet la deuda de la visita queda sin confirmar', () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{ ...MAPLE_LINE, packCount: 1, unitCost: 50_000 }],
      provider: 'Oso',
      amount: 20_000,
      newDebtAmount: 30_000,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(merchandiseIntakes).all()[0])
      .toMatchObject({ debtBefore: 0, debtAfter: 30_000, debtConfirmed: false })
  })

  it('visita con deuda vieja: la caja suma y el intake queda en la visita', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{ ...MAPLE_LINE, packCount: 1, unitCost: 100_000 }],
      provider: 'Guido',
      amount: 100_000,
      paysOldDebt: 2_634_642,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(expenses).all()[0]?.amount).toBe(2_734_642)
    expect(db.select().from(merchandiseIntakes).all()[0]?.paidAmount).toBe(100_000)
    const payment = db.select().from(providerDebtEvents).all()[0]
    expect(payment?.type).toBe('payment')
    expect(payment?.amount).toBe(2_634_642)
  })

  it('el exceso local de una visita cross no va al local ajeno', () => {
    const now = new Date().toISOString()
    db.insert(stores).values({ id: 'store-002', name: 'Local 2', createdAt: now }).run()
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 18_000,
      paysOldDebt: 5_000,
      debtStoreId: 'store-002',
      crossStorePayment: 2_000,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(expenses).all()[0]?.amount).toBe(23_000)
    expect(db.select().from(merchandiseIntakes).all()[0]?.paidAmount).toBe(18_000)
    const payments = db.select().from(providerDebtEvents).all()
    expect(payments.find(e => e.storeId === 'store-002')?.amount).toBe(2_000)
    expect(payments.find(e => e.storeId === 'store-001')?.amount).toBe(3_000)
  })

  it('rechaza proveedorId inexistente y visita sin sesión', () => {
    const missing = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      providerId: 'no-existe',
      amount: 0,
      acceptPriceUpdates: true,
    }) as { ok: boolean; code?: string }
    expect(missing.ok).toBe(false)
    expect(missing.code).toBe('PROVIDER_NOT_FOUND')

    vi.mocked(getActiveSession).mockReturnValue(null)
    const noSession = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 0,
      acceptPriceUpdates: true,
    }) as { ok: boolean; code?: string }
    expect(noSession.code).toBe('NO_SESSION')
  })

  it('rechaza confirmar sin turno', () => {
    vi.mocked(getActiveSession).mockReturnValue({
      ...SESSION,
      shiftId: null,
    })
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 0,
      acceptPriceUpdates: true,
    }) as { ok: boolean; code?: string }
    expect(result.code).toBe('NO_SHIFT')
  })

  it('lee costos de compra y rubros; cajera no crea rubro', async () => {
    getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 0,
      newDebtAmount: 18_000,
      acceptPriceUpdates: true,
    })
    const providerId = db.select().from(providers).all()[0]?.id
    const prices = await getHandler('ipc:get-provider-purchase-prices')(null, { providerId }) as {
      ok: boolean
      data: Array<{ unitCost: number }>
    }
    expect(prices.ok).toBe(true)
    expect(prices.data[0]?.unitCost).toBe(9000)

    const invalidPrices = await getHandler('ipc:get-provider-purchase-prices')(null, {}) as { code?: string }
    expect(invalidPrices.code).toBe('INVALID_PAYLOAD')

    const rubros = getHandler('ipc:list-merch-rubros')(null, {}) as { ok: boolean; data: unknown[] }
    expect(rubros.ok).toBe(true)
    expect(rubros.data.length).toBeGreaterThan(0)

    const forbidden = getHandler('ipc:create-merch-rubro')(null, {
      name: 'Costilla',
      template: 'weight',
    }) as { ok: boolean; code?: string }
    expect(forbidden.code).toBe('FORBIDDEN')
  })

  it('admin crea, archiva y desarchiva un rubro', () => {
    vi.mocked(getActiveSession).mockReturnValue({
      ...SESSION,
      role: 'admin',
    } as ReturnType<typeof getActiveSession>)
    const created = getHandler('ipc:create-merch-rubro')(null, {
      name: 'Costilla',
      template: 'weight',
    }) as { ok: boolean; data: { id: string; name: string } }
    expect(created.ok).toBe(true)
    expect(created.data.name).toBe('Costilla')

    const updated = getHandler('ipc:update-merch-rubro')(null, {
      id: created.data.id,
      name: 'Costilla vacía',
    }) as { ok: boolean; data: { name: string } }
    expect(updated.data.name).toBe('Costilla vacía')

    const archived = getHandler('ipc:archive-merch-rubro')(null, { id: created.data.id }) as { ok: boolean }
    expect(archived.ok).toBe(true)
    const hidden = getHandler('ipc:list-merch-rubros')(null, {}) as { data: Array<{ id: string }> }
    expect(hidden.data.some(r => r.id === created.data.id)).toBe(false)
    const withArchived = getHandler('ipc:list-merch-rubros')(null, { includeArchived: true }) as {
      data: Array<{ id: string }>
    }
    expect(withArchived.data.some(r => r.id === created.data.id)).toBe(true)

    const restored = getHandler('ipc:unarchive-merch-rubro')(null, { id: created.data.id }) as { ok: boolean }
    expect(restored.ok).toBe(true)
  })

  it('rechaza visitKind inválido y draft malformado', () => {
    const kind = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      visitKind: 'catalogo',
      amount: 0,
      acceptPriceUpdates: true,
    }) as { ok: boolean; code?: string }
    expect(kind.code).toBe('INVALID_PAYLOAD')

    const draft = getHandler('ipc:save-merch-visit-draft')(null, { lines: 'no' }) as { code?: string }
    expect(draft.code).toBe('INVALID_PAYLOAD')
  })

  it('list-shift-merch pide pull si la semana está vacía', async () => {
    const list = await getHandler('ipc:list-shift-merch')(null, { weekOffset: -1 }) as {
      ok: boolean
      data: unknown[]
    }
    expect(list.ok).toBe(true)
    expect(list.data).toHaveLength(0)
    expect(vi.mocked(pullMerchandiseIntakesForStoreWeek)).toHaveBeenCalled()
  })

  it('rechaza un renglón que se paga sin precio', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{ ...MAPLE_LINE, unitCost: 0 }],
      provider: 'Oso',
      amount: 0,
      acceptPriceUpdates: true,
    }) as { ok: boolean; code?: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('INVALID_LINE')
  })

  it('no duplica la visita si la pantalla reintenta la misma confirmación', () => {
    const clientRequestId = '6f1e8b2a-1c3d-4e5f-9a0b-1c2d3e4f5a6b'
    const payload = {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 18_000,
      acceptPriceUpdates: true,
      clientRequestId,
    }
    const first = getHandler('ipc:confirm-merch-visit')(null, payload) as { ok: boolean; data: { id: string } }
    const second = getHandler('ipc:confirm-merch-visit')(null, payload) as { ok: boolean; data: { id: string } }
    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    expect(second.data.id).toBe(first.data.id)
    expect(db.select().from(merchandiseIntakes).all()).toHaveLength(1)
    expect(db.select().from(expenses).all()).toHaveLength(1)
  })

  it('el pago digital baja la deuda y no mueve la caja', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 18_000,
      paysOldDebt: 2_000,
      acceptPriceUpdates: true,
      paymentChannel: 'digital',
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(expenses).all()[0]?.amount).toBe(0)
    const payment = db.select().from(providerDebtEvents).all().find(e => e.type === 'payment')
    expect(payment?.amount).toBe(2_000)
    expect(db.select().from(merchandiseIntakes).all()[0]?.paymentChannel).toBe('digital')
    expect(db.select().from(merchandiseIntakes).all()[0]?.paidAmount).toBe(18_000)
  })

  it('crea el producto al confirmar y descartar el borrador no lo crea', () => {
    const discarded = getHandler('ipc:save-merch-visit-draft')(null, {
      provider: 'Oso',
      lines: [{
        ...FORM_LINE,
        productId: null,
        name: 'Corte nuevo',
        catalogUnit: 'kg',
        kgRaw: '2',
        packCountRaw: '',
        unitCostRaw: '1.000,00',
      }],
    }) as { ok: boolean }
    expect(discarded.ok).toBe(true)
    expect(db.select().from(products).all()).toHaveLength(0)
    getHandler('ipc:discard-merch-visit-draft')(null)
    expect(db.select().from(products).all()).toHaveLength(0)

    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: null,
        name: 'Corte nuevo',
        catalogUnit: 'kg',
        purchasePackLabel: null,
        purchasePackContents: null,
        kg: 2,
        packCount: null,
        count: null,
        weightsKg: [],
        unitCost: 1000,
      }],
      provider: 'Oso',
      amount: 2_000,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    const created = db.select().from(products).all()
    expect(created).toHaveLength(1)
    expect(created[0]?.pluNumber ?? null).toBeNull()
    expect(created[0]?.name).toBe('Corte nuevo')
    const line = db.select().from(merchandiseIntakeLines).all()[0]
    expect(line?.rubroName).toBe('Corte nuevo')
    expect(line?.costTotal).toBe(2_000)
    db.update(products).set({ active: false }).run()
    const after = db.select().from(merchandiseIntakeLines).all()[0]
    expect(after?.rubroName).toBe('Corte nuevo')
    expect(after?.costTotal).toBe(2_000)
  })

  describe('productos repetidos con el mismo nombre', () => {
    const T_OLD = '2026-10-02T18:28:15.417Z'

    function addProduct(id: string, pluNumber: number | null, active = true): void {
      db.insert(products).values({
        id, name: 'Papa carita', category: 'other', unit: 'unit', pluNumber, active, createdAt: T_OLD,
      }).run()
    }

    function confirmPapa(productId: string | null) {
      return getHandler('ipc:confirm-merch-visit')(null, {
        lines: [{
          productId,
          name: 'Papa carita',
          catalogUnit: 'unit',
          purchasePackLabel: null,
          purchasePackContents: null,
          kg: null,
          packCount: null,
          count: 10,
          weightsKg: [],
          unitCost: 2000,
        }],
        provider: 'Guido',
        amount: 20_000,
        acceptPriceUpdates: true,
      }) as { ok: boolean }
    }

    it('la mercadería va al que tiene PLU, aunque el sin PLU sea más viejo', () => {
      addProduct('papa-vieja', null)
      addProduct('papa-lista', 504)

      expect(confirmPapa(null).ok).toBe(true)
      const line = db.select().from(merchandiseIntakeLines).all()[0]
      expect(line?.productId).toBe('papa-lista')
      expect(line?.rubroId).toBe('papa-lista')
    })

    it('elegir la copia sin PLU deja la mercadería en la del PLU', () => {
      addProduct('papa-vieja', null)
      addProduct('papa-lista', 504)

      expect(confirmPapa('papa-vieja').ok).toBe(true)
      expect(db.select().from(merchandiseIntakeLines).all()[0]?.productId).toBe('papa-lista')
      expect(db.select().from(products).all()).toHaveLength(2)
    })

    it('un renglón de un producto dado de baja va al del mismo nombre con PLU', () => {
      addProduct('papa-baja', null, false)
      addProduct('papa-lista', 504)

      expect(confirmPapa('papa-baja').ok).toBe(true)
      expect(db.select().from(merchandiseIntakeLines).all()[0]?.productId).toBe('papa-lista')
    })

    it('la memoria del proveedor de un producto dado de baja se muestra en el del PLU', async () => {
      addProduct('papa-baja', null, false)
      addProduct('papa-lista', 504)
      db.insert(providers).values({
        id: 'prov-guido', name: 'Guido', nameKey: 'guido', createdAt: T_OLD, createdBy: 'user-001',
      }).run()
      db.insert(providerPurchasePrices).values({
        providerId: 'prov-guido', productKey: 'p:papa-baja', name: 'Papa carita', costUnit: 'unit',
        unitCost: 2000, updatedAt: '2026-12-01T11:21:12.935Z', syncedAt: '2026-12-01T11:21:12.935Z',
      }).run()

      const prices = await getHandler('ipc:get-provider-purchase-prices')(null, { providerId: 'prov-guido' }) as {
        ok: boolean
        data: Array<{ productKey: string; unitCost: number }>
      }
      expect(prices.data).toEqual([expect.objectContaining({ productKey: 'p:papa-lista', unitCost: 2000 })])
    })

    it('si recuerda los dos, muestra el más nuevo una sola vez', async () => {
      addProduct('papa-baja', null, false)
      addProduct('papa-lista', 504)
      db.insert(providers).values({
        id: 'prov-guido', name: 'Guido', nameKey: 'guido', createdAt: T_OLD, createdBy: 'user-001',
      }).run()
      db.insert(providerPurchasePrices).values([
        {
          providerId: 'prov-guido', productKey: 'p:papa-baja', name: 'Papa carita', costUnit: 'unit',
          unitCost: 1800, updatedAt: '2026-11-01T11:00:00.000Z', syncedAt: '2026-11-01T11:00:00.000Z',
        },
        {
          providerId: 'prov-guido', productKey: 'p:papa-lista', name: 'Papa carita', costUnit: 'unit',
          unitCost: 2100, updatedAt: '2026-12-05T11:00:00.000Z', syncedAt: '2026-12-05T11:00:00.000Z',
        },
      ]).run()

      const prices = await getHandler('ipc:get-provider-purchase-prices')(null, { providerId: 'prov-guido' }) as {
        data: Array<{ productKey: string; unitCost: number }>
      }
      expect(prices.data).toEqual([expect.objectContaining({ productKey: 'p:papa-lista', unitCost: 2100 })])
    })
  })

  it('el costo informado no entra a la caja ni a la deuda', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [
        MAPLE_LINE,
        {
          productId: null,
          name: 'Media res',
          catalogUnit: null,
          purchasePackLabel: null,
          purchasePackContents: null,
          kg: null,
          packCount: null,
          count: null,
          weightsKg: [100],
          unitCost: 2000,
          moneyRole: 'informed',
        },
      ],
      provider: 'Oso',
      amount: 18_000,
      acceptPriceUpdates: false,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(expenses).all()[0]?.amount).toBe(18_000)
    expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)
    const media = db.select().from(merchandiseIntakeLines).all().find(l => l.rubroName === 'Media res')
    expect(media?.moneyRole).toBe('informed')
    expect(media?.costTotal).toBe(200_000)
  })

  it('la media res con monto de la entrega no genera gasto ni deuda', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: null,
        name: 'Media res',
        catalogUnit: null,
        purchasePackLabel: null,
        purchasePackContents: null,
        kg: null,
        packCount: null,
        count: null,
        weightsKg: [100],
        unitCost: 2000,
        deliveryPaid: 450_000,
      }],
      provider: 'Frigorífico',
      amount: 0,
      acceptPriceUpdates: false,
    }) as { ok: boolean; data?: { expenseId: string | null } }
    expect(result.ok).toBe(true)
    expect(result.data?.expenseId).toBeNull()
    const line = db.select().from(merchandiseIntakeLines).all().find(row => row.rubroName === 'Media res')
    expect(line?.costTotal).toBe(450_000)
    expect(line?.unitCost).toBe(0)
    expect(line?.moneyRole).toBe('informed')
    expect(db.select().from(expenses).all()).toHaveLength(0)
    expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)
  })

  it('la media res sin monto queda sin precio y se puede cargar después', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: null,
        name: 'Media res',
        catalogUnit: null,
        purchasePackLabel: null,
        purchasePackContents: null,
        kg: null,
        packCount: null,
        count: null,
        weightsKg: [90],
        unitCost: 0,
      }],
      provider: 'Frigorífico',
      amount: 0,
      acceptPriceUpdates: false,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    const line = db.select().from(merchandiseIntakeLines).all()[0]
    expect(line?.costTotal).toBe(0)
    expect(line?.moneyRole).toBe('none')
    expect(db.select().from(expenses).all()).toHaveLength(0)
    expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)

    const denied = getHandler('ipc:set-media-res-delivery-paid')(null, {
      lineId: line?.id,
      amount: 120_000,
    }) as { ok: boolean; code?: string }
    expect(denied.ok).toBe(false)
    expect(denied.code).toBe('FORBIDDEN')
    expect(db.select().from(merchandiseIntakeLines).all()[0]?.costTotal).toBe(0)

    const malformed = getHandler('ipc:set-media-res-delivery-paid')(null, {
      lineId: 'no-es-uuid',
      amount: 120_000,
    }) as { ok: boolean; code?: string }
    expect(malformed.ok).toBe(false)
    expect(malformed.code).toBe('INVALID_PAYLOAD')

    asAdmin()
    const saved = getHandler('ipc:set-media-res-delivery-paid')(null, {
      lineId: line?.id,
      amount: 120_000,
    }) as { ok: boolean; data?: { costTotal: number; moneyRole: string } }
    expect(saved.ok).toBe(true)
    expect(saved.data?.costTotal).toBe(120_000)
    expect(saved.data?.moneyRole).toBe('informed')
    expect(db.select().from(expenses).all()).toHaveLength(0)
    expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)
    expect(db.select().from(merchandiseIntakes).all()[0]?.syncedAt ?? null).toBeNull()

    const cleared = getHandler('ipc:set-media-res-delivery-paid')(null, {
      lineId: line?.id,
      amount: null,
    }) as { ok: boolean; data?: { costTotal: number; moneyRole: string } }
    expect(cleared.ok).toBe(true)
    expect(cleared.data).toEqual({ lineId: line?.id, costTotal: 0, moneyRole: 'none' })
    expect(db.select().from(expenses).all()).toHaveLength(0)
    expect(db.select().from(providerDebtEvents).all()).toHaveLength(0)
  })

  it('el monto de la entrega no se puede cargar en otro producto', () => {
    const confirmed = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [MAPLE_LINE],
      provider: 'Oso',
      amount: 18_000,
      acceptPriceUpdates: false,
    }) as { ok: boolean }
    expect(confirmed.ok).toBe(true)
    const line = db.select().from(merchandiseIntakeLines).all()[0]
    asAdmin()
    const result = getHandler('ipc:set-media-res-delivery-paid')(null, {
      lineId: line?.id,
      amount: 10_000,
    }) as { ok: boolean; code?: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('NOT_MEDIA_RES')
    expect(db.select().from(merchandiseIntakeLines).all()[0]?.costTotal).toBe(line?.costTotal)
    expect(db.select().from(expenses).all()).toHaveLength(1)
  })

  it('no se vende suma y no crea producto', () => {
    const result = getHandler('ipc:confirm-merch-visit')(null, {
      lines: [{
        productId: null,
        name: 'Lavandina',
        catalogUnit: 'unit',
        purchasePackLabel: null,
        purchasePackContents: null,
        kg: null,
        packCount: null,
        count: 2,
        weightsKg: [],
        unitCost: 1500,
        notForSale: true,
      }],
      provider: 'Oso',
      amount: 3_000,
      acceptPriceUpdates: true,
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(db.select().from(products).all()).toHaveLength(0)
    expect(db.select().from(expenses).all()[0]?.amount).toBe(3_000)
    expect(db.select().from(merchandiseIntakeLines).all()[0]?.notForSale).toBe(true)
  })

  function asAdmin() {
    vi.mocked(getActiveSession).mockReturnValue({
      ...SESSION,
      role: 'admin',
      shiftId: null,
    } as ReturnType<typeof getActiveSession>)
  }

  function insertWeekIntake(opts: {
    id: string
    storeId: string
    shiftId: string
    createdAt: string
    providerName: string
    rubroName: string
  }) {
    db.insert(merchandiseIntakes).values({
      id: opts.id,
      storeId: opts.storeId,
      shiftId: opts.shiftId,
      paymentKind: 'paid_now',
      paidAmount: 1_000,
      debtAmount: 0,
      providerName: opts.providerName,
      expenseId: null,
      status: 'confirmed',
      paymentChannel: 'cash',
      createdBy: 'user-001',
      createdAt: opts.createdAt,
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: `${opts.id}-l1`,
      intakeId: opts.id,
      rubroId: `rubro-${opts.rubroName}`,
      rubroName: opts.rubroName,
      template: 'weight',
      sortOrder: 0,
      count: 1,
      netKg: 2,
      grossKg: 2,
    }).run()
  }

  it('lista la semana pedida con payload válido', async () => {
    asAdmin()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const bounds = mondayWeekRange(0)
    const createdAt = new Date(new Date(bounds.startIso).getTime() + 3_600_000).toISOString()
    insertWeekIntake({
      id: 'week-1',
      storeId: 'store-001',
      shiftId: 'shift-001',
      createdAt,
      providerName: 'Oso',
      rubroName: 'Bondiola',
    })
    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: 0,
      storeIdFilter: 'all',
    }) as { ok: boolean; data: { providers: Array<{ providerName: string }>; warning: string | null } }
    expect(result.ok).toBe(true)
    expect(result.data.providers.map(p => p.providerName)).toEqual(['Oso'])
    expect(result.data.warning).toBeNull()
  })

  it('dos visitas del mismo proveedor en el turno, cada una con su pago, sin gastos locales', async () => {
    asAdmin()
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    const bounds = mondayWeekRange(0)
    const createdAt = new Date(new Date(bounds.startIso).getTime() + 3_600_000).toISOString()
    db.insert(providers).values({
      id: 'oso',
      name: 'Oso',
      nameKey: 'oso',
      createdAt,
    }).run()

    function visit(id: string, expenseId: string, paidAmount: number, debtAmount: number): void {
      db.insert(merchandiseIntakes).values({
        id,
        storeId: 'store-001',
        shiftId: 'shift-001',
        paymentKind: paidAmount > 0 ? 'paid_now' : 'on_account',
        paidAmount,
        debtAmount,
        providerId: 'oso',
        providerName: 'Oso',
        expenseId,
        status: 'confirmed',
        paymentChannel: 'cash',
        createdBy: 'user-001',
        createdAt,
      }).run()
      db.insert(merchandiseIntakeLines).values({
        id: `${id}-l1`,
        intakeId: id,
        rubroId: 'rubro-bondiola',
        rubroName: 'Bondiola',
        template: 'weight',
        sortOrder: 0,
        count: 1,
        netKg: 2,
        grossKg: 2,
        costTotal: paidAmount + debtAmount,
      }).run()
    }

    visit('visita-manana', 'gasto-manana', 0, 100_000)
    visit('visita-tarde', 'gasto-tarde', 40_000, 60_000)
    db.insert(providerDebtEvents).values([
      {
        id: 'pago-manana',
        storeId: 'store-001',
        providerId: 'oso',
        provider: 'Oso',
        type: 'payment',
        amount: 25_000,
        expenseId: 'gasto-manana',
        shiftId: 'shift-001',
        createdAt,
        createdBy: 'user-001',
      },
      {
        id: 'pago-tarde',
        storeId: 'store-001',
        providerId: 'oso',
        provider: 'Oso',
        type: 'payment',
        amount: 10_000,
        expenseId: 'gasto-tarde',
        shiftId: 'shift-001',
        createdAt,
        createdBy: 'user-001',
      },
    ]).run()
    expect(db.select().from(expenses).all()).toHaveLength(0)

    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: 0,
      storeIdFilter: 'all',
    }) as {
      ok: boolean
      data: {
        providers: Array<{
          deliveries: Array<{ id: string; paid: number; oldDebtSettled: number }>
        }>
      }
    }
    expect(result.ok).toBe(true)
    const deliveries = result.data.providers[0]?.deliveries ?? []
    const byId = new Map(deliveries.map(row => [row.id, row]))
    expect(byId.get('visita-manana')).toMatchObject({ paid: 25_000, oldDebtSettled: 25_000 })
    expect(byId.get('visita-tarde')).toMatchObject({ paid: 50_000, oldDebtSettled: 10_000 })
  })

  it('zod rechaza el listado de semana malformado', async () => {
    asAdmin()
    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: 1,
      storeIdFilter: 'all',
    }) as { ok: boolean; code?: string }
    expect(result.ok).toBe(false)
    expect(result.code).toBe('INVALID_PAYLOAD')
  })

  it('la cajera lee la semana y no ve el monto de la media res', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const bounds = mondayWeekRange(0)
    const createdAt = new Date(new Date(bounds.startIso).getTime() + 3_600_000).toISOString()
    insertWeekIntake({
      id: 'week-cashier',
      storeId: 'store-001',
      shiftId: 'shift-001',
      createdAt,
      providerName: 'Oso',
      rubroName: 'Bondiola',
    })
    db.update(merchandiseIntakeLines).set({
      unitCost: 2500,
      costTotal: 5000,
      moneyRole: 'payable',
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'week-cashier-media',
      intakeId: 'week-cashier',
      rubroId: 'rubro_media_res',
      rubroName: 'Media res',
      template: 'pieces_weight',
      sortOrder: 1,
      count: 1,
      netKg: 90,
      grossKg: 90,
      unitCost: 0,
      costTotal: 250_000,
      moneyRole: 'informed',
    }).run()
    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: 0,
      storeIdFilter: 'all',
    }) as {
      ok: boolean
      data: {
        paid: number
        providers: Array<{
          deliveries: Array<{ paid: number; lines: Array<{ rubroId: string; unitCost: number; costTotal: number; moneyRole: string }> }>
        }>
      }
    }
    expect(result.ok).toBe(true)
    const lines = result.data.providers[0]?.deliveries[0]?.lines ?? []
    expect(lines.find(line => line.rubroId.startsWith('rubro-'))).toMatchObject({
      unitCost: 2500,
      costTotal: 5000,
    })
    expect(lines.find(line => line.rubroId === 'rubro_media_res')).toMatchObject({
      unitCost: 0,
      costTotal: 0,
      moneyRole: 'none',
    })
    expect(result.data.paid).toBe(1_000)
  })

  it('el admin sigue viendo el monto de la media res', async () => {
    asAdmin()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const bounds = mondayWeekRange(0)
    const createdAt = new Date(new Date(bounds.startIso).getTime() + 3_600_000).toISOString()
    insertWeekIntake({
      id: 'week-admin-media',
      storeId: 'store-001',
      shiftId: 'shift-001',
      createdAt,
      providerName: 'Oso',
      rubroName: 'Bondiola',
    })
    db.insert(merchandiseIntakeLines).values({
      id: 'week-admin-media-line',
      intakeId: 'week-admin-media',
      rubroId: 'rubro_media_res',
      rubroName: 'Media res',
      template: 'pieces_weight',
      sortOrder: 1,
      count: 1,
      netKg: 90,
      grossKg: 90,
      unitCost: 0,
      costTotal: 250_000,
      moneyRole: 'informed',
    }).run()
    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: 0,
      storeIdFilter: 'all',
    }) as {
      ok: boolean
      data: { providers: Array<{ deliveries: Array<{ lines: Array<{ rubroId: string; costTotal: number }> }> }> }
    }
    expect(result.ok).toBe(true)
    const lines = result.data.providers[0]?.deliveries[0]?.lines ?? []
    expect(lines.find(line => line.rubroId === 'rubro_media_res')?.costTotal).toBe(250_000)
  })

  it('pedir la semana actual no pide la anterior', async () => {
    asAdmin()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const current = mondayWeekRange(0)
    const previous = mondayWeekRange(-1)
    await getHandler('ipc:list-merch-week')(null, { weekOffset: 0, storeIdFilter: 'all' })
    const starts = vi.mocked(pullMerchandiseIntakesForStoreWeek).mock.calls.map(call => call[2])
    expect(starts.length).toBeGreaterThan(0)
    expect(starts.every(start => start === current.startIso)).toBe(true)
    expect(starts).not.toContain(previous.startIso)
  })

  it('semana cerrada con marca no llama al pull', async () => {
    asAdmin()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const previous = mondayWeekRange(-1)
    const createdAt = new Date(new Date(previous.startIso).getTime() + 3_600_000).toISOString()
    db.insert(merchWeekPulls).values({
      storeId: 'store-001',
      weekStartIso: previous.startIso,
      pulledAt: previous.endIso,
    }).run()
    insertWeekIntake({
      id: 'old-1',
      storeId: 'store-001',
      shiftId: 'shift-001',
      createdAt,
      providerName: 'Guido',
      rubroName: 'Cerdo',
    })
    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: -1,
      storeIdFilter: 'store-001',
    }) as { ok: boolean; data: { providers: Array<{ providerName: string }> } }
    expect(result.ok).toBe(true)
    expect(result.data.providers.map(p => p.providerName)).toEqual(['Guido'])
    expect(vi.mocked(pullMerchandiseIntakesForStoreWeek)).not.toHaveBeenCalled()
  })

  it('semana marcada antes de terminar se vuelve a pedir', async () => {
    asAdmin()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const previous = mondayWeekRange(-1)
    const midWeek = new Date(new Date(previous.startIso).getTime() + 3_600_000).toISOString()
    db.insert(merchWeekPulls).values({
      storeId: 'store-001',
      weekStartIso: previous.startIso,
      pulledAt: midWeek,
    }).run()
    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: -1,
      storeIdFilter: 'store-001',
    }) as { ok: boolean }
    expect(result.ok).toBe(true)
    expect(vi.mocked(pullMerchandiseIntakesForStoreWeek)).toHaveBeenCalledTimes(1)
    const marks = db.select().from(merchWeekPulls).all()
    expect(marks).toHaveLength(1)
    expect(marks[0].pulledAt >= previous.endIso).toBe(true)
  })

  it('la primera consulta de una semana vacía deja marca', async () => {
    asAdmin()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const previous = mondayWeekRange(-1)
    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: -1,
      storeIdFilter: 'store-001',
    }) as { ok: boolean; data: { providers: unknown[]; warning: string | null } }
    expect(result.ok).toBe(true)
    expect(result.data.providers).toEqual([])
    expect(result.data.warning).toBeNull()
    const marks = db.select().from(merchWeekPulls).all()
    expect(marks).toEqual([expect.objectContaining({
      storeId: 'store-001',
      weekStartIso: previous.startIso,
    })])
    expect(vi.mocked(pullMerchandiseIntakesForStoreWeek)).toHaveBeenCalledTimes(1)
  })

  it('pull fallido no marca y devuelve lo local', async () => {
    asAdmin()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    vi.mocked(pullMerchandiseIntakesForStoreWeek).mockRejectedValue(new Error('red'))
    const previous = mondayWeekRange(-1)
    const createdAt = new Date(new Date(previous.startIso).getTime() + 3_600_000).toISOString()
    insertWeekIntake({
      id: 'local-1',
      storeId: 'store-001',
      shiftId: 'shift-001',
      createdAt,
      providerName: 'Oso',
      rubroName: 'Bondiola',
    })
    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: -1,
      storeIdFilter: 'store-001',
    }) as { ok: boolean; data: { providers: Array<{ providerName: string }>; warning: string | null } }
    expect(result.ok).toBe(true)
    expect(result.data.providers.map(p => p.providerName)).toEqual(['Oso'])
    expect(result.data.warning).toBe('Puede faltar mercadería cargada en otra caja.')
    expect(db.select().from(merchWeekPulls).all()).toHaveLength(0)
  })

  it('el filtro de un local no mezcla el otro', async () => {
    asAdmin()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const now = new Date().toISOString()
    db.insert(stores).values({ id: 'store-002', name: 'Local 2', createdAt: now }).run()
    db.insert(shifts).values({
      id: 'shift-002',
      storeId: 'store-002',
      userId: 'user-001',
      shiftType: 'morning',
      startedAt: now,
      openingCash: 0,
      source: 'desktop',
    }).run()
    const bounds = mondayWeekRange(0)
    const createdAt = new Date(new Date(bounds.startIso).getTime() + 3_600_000).toISOString()
    insertWeekIntake({
      id: 'here',
      storeId: 'store-001',
      shiftId: 'shift-001',
      createdAt,
      providerName: 'Oso',
      rubroName: 'Bondiola',
    })
    insertWeekIntake({
      id: 'there',
      storeId: 'store-002',
      shiftId: 'shift-002',
      createdAt,
      providerName: 'Guido',
      rubroName: 'Cerdo',
    })
    const result = await getHandler('ipc:list-merch-week')(null, {
      weekOffset: 0,
      storeIdFilter: 'store-001',
    }) as { ok: boolean; data: { providers: Array<{ providerName: string }>; rubros: Array<{ rubroName: string }> } }
    expect(result.ok).toBe(true)
    expect(result.data.providers.map(p => p.providerName)).toEqual(['Oso'])
    expect(result.data.rubros.map(r => r.rubroName)).toEqual(['Bondiola'])
    const pulledStores = vi.mocked(pullMerchandiseIntakesForStoreWeek).mock.calls.map(call => call[1])
    expect(pulledStores).toEqual(['store-001'])
  })
})
