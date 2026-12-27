import { describe, it, expect, vi, beforeEach } from 'vitest'
import { groupStoreTransfers, transferOccurredAt } from '@carniceria/shared'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { debtEvents, expenses, merchandiseIntakes, products, storeTransfers, stores, users } from '../../db/schema'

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
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'lic-1' })),
}))

vi.mock('../../licensing/storeTransferSync', () => ({
  pushUnsyncedStoreTransfers: vi.fn().mockResolvedValue(undefined),
  listStoreTransfersForRange: vi.fn().mockResolvedValue([]),
  loadPendingStoreTransfers: vi.fn().mockResolvedValue({ ok: true, rows: [], incomplete: false }),
}))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { pushUnsyncedStoreTransfers, listStoreTransfersForRange, loadPendingStoreTransfers } from '../../licensing/storeTransferSync'
import { registerStoreTransferHandlers } from '../storeTransfer.handler'

type HandlerFn = (_event: unknown, payload?: unknown) => { ok: boolean; code?: string; data?: unknown }

function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(call => call[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const WHEN = transferOccurredAt('2026-11-15') ?? ''
const CASHIER = {
  userId: 'ana',
  storeId: 'norte',
  role: 'cashier' as const,
  shiftId: null,
  displayName: 'Ana',
}
const OTHER = { ...CASHIER, userId: 'luis', displayName: 'Luis' }
const ADMIN = {
  userId: 'admin-1',
  storeId: 'norte',
  role: 'admin' as const,
  shiftId: null,
  displayName: 'Admin',
}

function draft(overrides: Record<string, unknown> = {}) {
  const { productId = 'p-vacio', quantity = 4, unit = 'kg', estimatedValue = null, ...shipment } = overrides
  return {
    items: [{ productId, quantity, unit, estimatedValue }],
    fromStoreId: 'norte',
    toStoreId: 'sur',
    occurredAt: WHEN,
    notes: null,
    ...shipment,
  }
}

describe('storeTransfer.handler', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    const instance = await createInMemoryDb()
    db = instance.db
    const now = '2026-11-20T15:00:00.000Z'
    db.insert(stores).values([
      { id: 'norte', name: 'Norte', createdAt: now },
      { id: 'sur', name: 'Sur', createdAt: now },
      { id: 'archivado', name: 'Viejo', createdAt: now, archivedAt: now },
    ]).run()
    db.insert(users).values({ id: 'ana', name: 'Ana', createdAt: now }).run()
    db.insert(users).values({ id: 'luis', name: 'Luis', createdAt: now }).run()
    db.insert(products).values([
      { id: 'p-vacio', name: 'Vacío', category: 'beef_cut', unit: 'kg', pluNumber: 7, createdAt: now },
      { id: 'p-asado', name: 'Asado', category: 'beef_cut', unit: 'kg', pluNumber: 1, createdAt: now },
      { id: 'p-pollo', name: 'Pollo', category: 'poultry', unit: 'kg', createdAt: now },
      { id: 'p-maple', name: 'Maple', category: 'other', unit: 'unit', createdAt: now },
      { id: 'p-baja', name: 'Viejo', category: 'other', unit: 'kg', active: false, createdAt: now },
    ]).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(CASHIER)
    registerStoreTransferHandlers()
  })

  function others() {
    return {
      expenses: db.select().from(expenses).all().length,
      debts: db.select().from(debtEvents).all().length,
      intakes: db.select().from(merchandiseIntakes).all().length,
    }
  }

  describe('alta', () => {
    it('la cajera guarda un pendiente sin turno y sin gastos, deuda ni ingresos', () => {
      const result = getHandler('ipc:create-store-transfer')(null, draft())
      expect(result.ok).toBe(true)
      expect(pushUnsyncedStoreTransfers).toHaveBeenCalledWith('lic-1')
      const row = db.select().from(storeTransfers).all()[0]
      expect(row).toMatchObject({
        status: 'pending',
        createdBy: 'ana',
        receivedQuantity: null,
        hasDifference: false,
        quantity: 4,
      })
      expect(others()).toEqual({ expenses: 0, debts: 0, intakes: 0 })
    })

    it('guarda el producto, con el nombre y el PLU del catálogo y no los de la pantalla', () => {
      const result = getHandler('ipc:create-store-transfer')(null, {
        ...draft(),
        items: [{ productId: 'p-vacio', productName: 'Inventado', pluNumber: 999, quantity: 4, unit: 'kg' }],
      })
      expect(result.ok).toBe(true)
      expect(db.select().from(storeTransfers).all()[0]).toMatchObject({ productId: 'p-vacio', productName: 'Vacío', pluNumber: 7 })
    })

    it('un nombre escrito a mano, sin producto elegido, se rechaza', () => {
      const result = getHandler('ipc:create-store-transfer')(null, {
        ...draft(),
        items: [{ productName: 'Vacío', quantity: 4, unit: 'kg' }],
      })
      expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
      expect(getDb).not.toHaveBeenCalled()
      expect(db.select().from(storeTransfers).all()).toHaveLength(0)
    })

    it('un admin sin fila en users también puede dar de alta', () => {
      vi.mocked(getActiveSession).mockReturnValue(ADMIN)
      const result = getHandler('ipc:create-store-transfer')(null, draft({ unit: 'cajon', quantity: 2 }))
      expect(result.ok).toBe(true)
      expect(db.select().from(storeTransfers).all()[0]).toMatchObject({
        createdBy: 'admin-1',
        unit: 'cajon',
        status: 'pending',
      })
    })

    it('un payload malformado no toca la base', () => {
      const result = getHandler('ipc:create-store-transfer')(null, { productName: 'Vacío', quantity: '4' })
      expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
      expect(getDb).not.toHaveBeenCalled()
      expect(pushUnsyncedStoreTransfers).not.toHaveBeenCalled()
      expect(db.select().from(storeTransfers).all()).toHaveLength(0)
    })

    it('sin sesión no toca la base', () => {
      vi.mocked(getActiveSession).mockReturnValue(null)
      const result = getHandler('ipc:create-store-transfer')(null, draft())
      expect(result).toMatchObject({ ok: false, code: 'NO_SESSION' })
      expect(getDb).not.toHaveBeenCalled()
      expect(pushUnsyncedStoreTransfers).not.toHaveBeenCalled()
      expect(db.select().from(storeTransfers).all()).toHaveLength(0)
    })

    it('la misma fecha con hora, o el mismo local, no abre la base', () => {
      const dated = getHandler('ipc:create-store-transfer')(null, draft({
        occurredAt: '2026-11-15T22:00:00.000Z',
      }))
      expect(dated).toMatchObject({ ok: false, code: 'DATE' })
      const sameStore = getHandler('ipc:create-store-transfer')(null, draft({ toStoreId: 'norte' }))
      expect(sameStore).toMatchObject({ ok: false, code: 'STORES' })
      expect(getDb).not.toHaveBeenCalled()
    })
  })

  describe('envío con varios productos', () => {
    const shipment = {
      ...draft(),
      notes: 'flete',
      items: [
        { productId: 'p-asado', quantity: 50, unit: 'kg', estimatedValue: 1_000_000 },
        { productId: 'p-vacio', quantity: 12.5, unit: 'kg', estimatedValue: null },
        { productId: 'p-pollo', quantity: 3, unit: 'cajon', estimatedValue: 150_000 },
      ],
    }
    const create = (): string[] =>
      (getHandler('ipc:create-store-transfer')(null, shipment).data as { ids: string[] }).ids

    it('los productos comparten el momento de alta, y dos envíos seguidos no se mezclan', () => {
      create()
      create()
      const rows = db.select().from(storeTransfers).all()
      expect(rows).toHaveLength(6)
      const groups = groupStoreTransfers(rows)
      expect(groups.map(group => group.rows.map(row => row.productName))).toEqual([
        ['Asado', 'Vacío', 'Pollo'],
        ['Asado', 'Vacío', 'Pollo'],
      ])
      expect(pushUnsyncedStoreTransfers).toHaveBeenCalledTimes(2)
    })

    it('si un producto no es válido, no se guarda ninguno', () => {
      const result = getHandler('ipc:create-store-transfer')(null, {
        ...shipment,
        items: [...shipment.items, { productId: 'p-maple', quantity: 1.5, unit: 'u' }],
      })
      expect(result).toMatchObject({ ok: false, code: 'QUANTITY' })
      expect(db.select().from(storeTransfers).all()).toHaveLength(0)
    })

    it('si un producto ya no está en el catálogo, no se guarda ninguno y lo explica', () => {
      for (const productId of ['no-existe', 'p-baja']) {
        const result = getHandler('ipc:create-store-transfer')(null, {
          ...shipment,
          items: [...shipment.items, { productId, quantity: 1, unit: 'kg' }],
        })
        expect(result).toMatchObject({
          ok: false,
          code: 'NOT_IN_CATALOG',
          error: 'Ese producto ya no está en el catálogo. Elegilo de nuevo.',
        })
      }
      expect(db.select().from(storeTransfers).all()).toHaveLength(0)
      expect(pushUnsyncedStoreTransfers).not.toHaveBeenCalled()
    })

    it('confirma todo junto; si uno ya no está pendiente, no confirma ninguno', () => {
      const [asado, vacio, pollo] = create() as [string, string, string]
      getHandler('ipc:confirm-store-transfer')(null, { items: [{ id: pollo, receivedQuantity: 3 }] })
      const stale = getHandler('ipc:confirm-store-transfer')(null, {
        items: [{ id: asado, receivedQuantity: 50 }, { id: pollo, receivedQuantity: 3 }],
      })
      expect(stale).toMatchObject({ ok: false, code: 'NOT_PENDING' })
      expect(db.select().from(storeTransfers).all().find(row => row.id === asado)?.status).toBe('pending')

      const ok = getHandler('ipc:confirm-store-transfer')(null, {
        items: [{ id: asado, receivedQuantity: 49 }, { id: vacio, receivedQuantity: 12.5 }],
      })
      expect(ok).toEqual({ ok: true, data: { hasDifference: true } })
      expect(db.select().from(storeTransfers).all().map(row => row.status)).toEqual(['confirmed', 'confirmed', 'confirmed'])
    })

    it('cancela el envío entero', () => {
      const ids = create()
      expect(getHandler('ipc:cancel-store-transfer')(null, { ids })).toEqual({ ok: true, data: { ids } })
      expect(db.select().from(storeTransfers).all().every(row => row.status === 'cancelled')).toBe(true)
    })
  })

  describe('confirmación', () => {
    function createOne(): string {
      const created = getHandler('ipc:create-store-transfer')(null, draft()) as {
        ok: boolean
        data: { ids: string[] }
      }
      expect(created.ok).toBe(true)
      vi.mocked(getDb).mockClear()
      vi.mocked(pushUnsyncedStoreTransfers).mockClear()
      return created.data.ids[0]!
    }

    it('confirma con diferencia y la segunda vez no cambia la cantidad', () => {
      const id = createOne()
      vi.mocked(getActiveSession).mockReturnValue(OTHER)
      const first = getHandler('ipc:confirm-store-transfer')(null, { items: [{ id, receivedQuantity: 3.5 }] })
      expect(first).toEqual({ ok: true, data: { hasDifference: true } })
      expect(pushUnsyncedStoreTransfers).toHaveBeenCalledTimes(1)
      const second = getHandler('ipc:confirm-store-transfer')(null, { items: [{ id, receivedQuantity: 4 }] })
      expect(second).toMatchObject({ ok: false, code: 'NOT_PENDING' })
      expect(pushUnsyncedStoreTransfers).toHaveBeenCalledTimes(1)
      expect(db.select().from(storeTransfers).all()[0]).toMatchObject({
        status: 'confirmed',
        receivedQuantity: 3.5,
        hasDifference: true,
        confirmedBy: 'luis',
      })
      expect(others()).toEqual({ expenses: 0, debts: 0, intakes: 0 })
    })

    it('un payload malformado no toca la base', () => {
      createOne()
      const result = getHandler('ipc:confirm-store-transfer')(null, { items: [{ id: 'no-es-uuid', receivedQuantity: 1 }] })
      expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
      expect(getDb).not.toHaveBeenCalled()
      expect(pushUnsyncedStoreTransfers).not.toHaveBeenCalled()
      expect(db.select().from(storeTransfers).all()[0]?.status).toBe('pending')
    })

    it('sin sesión no toca la base', () => {
      const id = createOne()
      vi.mocked(getActiveSession).mockReturnValue(null)
      const result = getHandler('ipc:confirm-store-transfer')(null, { items: [{ id, receivedQuantity: 4 }] })
      expect(result).toMatchObject({ ok: false, code: 'NO_SESSION' })
      expect(getDb).not.toHaveBeenCalled()
      expect(pushUnsyncedStoreTransfers).not.toHaveBeenCalled()
      expect(db.select().from(storeTransfers).all()[0]?.status).toBe('pending')
    })
  })

  describe('cancelación', () => {
    function createOne(): string {
      const created = getHandler('ipc:create-store-transfer')(null, draft()) as {
        ok: boolean
        data: { ids: string[] }
      }
      vi.mocked(getDb).mockClear()
      vi.mocked(pushUnsyncedStoreTransfers).mockClear()
      return created.data.ids[0]!
    }

    it('la cancela quien la creó', () => {
      const id = createOne()
      const result = getHandler('ipc:cancel-store-transfer')(null, { ids: [id] })
      expect(result).toEqual({ ok: true, data: { ids: [id] } })
      expect(pushUnsyncedStoreTransfers).toHaveBeenCalledWith('lic-1')
      expect(db.select().from(storeTransfers).all()[0]?.status).toBe('cancelled')
      expect(others()).toEqual({ expenses: 0, debts: 0, intakes: 0 })
    })

    it('otra cajera no puede, y un admin sí si sigue pendiente', () => {
      const id = createOne()
      vi.mocked(getActiveSession).mockReturnValue(OTHER)
      const denied = getHandler('ipc:cancel-store-transfer')(null, { ids: [id] })
      expect(denied).toMatchObject({ ok: false, code: 'FORBIDDEN' })
      expect(db.select().from(storeTransfers).all()[0]?.status).toBe('pending')

      vi.mocked(getActiveSession).mockReturnValue(ADMIN)
      const allowed = getHandler('ipc:cancel-store-transfer')(null, { ids: [id] })
      expect(allowed).toEqual({ ok: true, data: { ids: [id] } })
      expect(db.select().from(storeTransfers).all()[0]).toMatchObject({
        status: 'cancelled',
        updatedBy: 'admin-1',
      })
    })

    it('un confirmado no se puede cancelar', () => {
      const id = createOne()
      getHandler('ipc:confirm-store-transfer')(null, { items: [{ id, receivedQuantity: 4 }] })
      vi.mocked(getActiveSession).mockReturnValue(ADMIN)
      const result = getHandler('ipc:cancel-store-transfer')(null, { ids: [id] })
      expect(result).toMatchObject({ ok: false, code: 'NOT_PENDING' })
      expect(db.select().from(storeTransfers).all()[0]?.status).toBe('confirmed')
    })

    it('un payload malformado no toca la base', () => {
      createOne()
      const result = getHandler('ipc:cancel-store-transfer')(null, { ids: [12] })
      expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
      expect(getDb).not.toHaveBeenCalled()
      expect(pushUnsyncedStoreTransfers).not.toHaveBeenCalled()
      expect(db.select().from(storeTransfers).all()[0]?.status).toBe('pending')
    })

    it('sin sesión no toca la base', () => {
      const id = createOne()
      vi.mocked(getActiveSession).mockReturnValue(null)
      const result = getHandler('ipc:cancel-store-transfer')(null, { ids: [id] })
      expect(result).toMatchObject({ ok: false, code: 'NO_SESSION' })
      expect(getDb).not.toHaveBeenCalled()
      expect(pushUnsyncedStoreTransfers).not.toHaveBeenCalled()
      expect(db.select().from(storeTransfers).all()[0]?.status).toBe('pending')
    })
  })

  describe('envío de antes, sin producto', () => {
    const OLD = '44444444-4444-4444-8444-444444444444'
    beforeEach(() => {
      db.insert(storeTransfers).values({
        id: OLD, productName: 'Matambre casero', quantity: 4, unit: 'kg', fromStoreId: 'norte', toStoreId: 'sur',
        occurredAt: WHEN, status: 'pending', createdAt: '2026-11-20T15:00:00.000Z', createdBy: 'ana',
      }).run()
    })

    it('se confirma igual y sigue sin producto', () => {
      const result = getHandler('ipc:confirm-store-transfer')(null, { items: [{ id: OLD, receivedQuantity: 4 }] })
      expect(result).toEqual({ ok: true, data: { hasDifference: false } })
      expect(db.select().from(storeTransfers).all()[0]).toMatchObject({ status: 'confirmed', productId: null, productName: 'Matambre casero' })
    })

    it('se cancela igual', () => {
      expect(getHandler('ipc:cancel-store-transfer')(null, { ids: [OLD] }).ok).toBe(true)
      expect(db.select().from(storeTransfers).all()[0]).toMatchObject({ status: 'cancelled', productId: null })
    })
  })

  describe('lista', () => {
    it('un payload malformado o sin sesión no lee', async () => {
      const bad = await getHandler('ipc:list-store-transfers')(null, { startIso: 'no' })
      expect(bad).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
      vi.mocked(getActiveSession).mockReturnValue(null)
      const missing = await getHandler('ipc:list-store-transfers')(null, {
        startIso: '2026-11-15T03:00:00.000Z',
        endIso: '2026-11-22T03:00:00.000Z',
      })
      expect(missing).toMatchObject({ ok: false, code: 'NO_SESSION' })
      expect(listStoreTransfersForRange).not.toHaveBeenCalled()
      expect(getDb).not.toHaveBeenCalled()
    })

    it('la cajera pide el rango y Actualizar fuerza otra lectura', async () => {
      const range = {
        startIso: '2026-11-15T03:00:00.000Z',
        endIso: '2026-11-22T03:00:00.000Z',
      }
      const first = await getHandler('ipc:list-store-transfers')(null, range) as { ok: boolean }
      expect(first.ok).toBe(true)
      expect(listStoreTransfersForRange).toHaveBeenCalledWith('lic-1', range.startIso, range.endIso, false)
      await getHandler('ipc:list-store-transfers')(null, { ...range, refresh: true })
    expect(listStoreTransfersForRange).toHaveBeenLastCalledWith('lic-1', range.startIso, range.endIso, true)
  })
})

describe('pendientes del resumen', () => {
  const range = {
    startIso: '2026-11-15T03:00:00.000Z',
    endIso: '2026-11-22T03:00:00.000Z',
  }

  it('un payload malformado, sin sesión o de una cajera no consulta', async () => {
    const bad = await getHandler('ipc:get-pending-store-transfers')(null, { startIso: 'no' })
    expect(bad).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    vi.mocked(getActiveSession).mockReturnValue(null)
    const missing = await getHandler('ipc:get-pending-store-transfers')(null, range)
    expect(missing).toMatchObject({ ok: false, code: 'NO_SESSION' })
    vi.mocked(getActiveSession).mockReturnValue(CASHIER)
    const cashier = await getHandler('ipc:get-pending-store-transfers')(null, range)
    expect(cashier).toMatchObject({ ok: false, code: 'FORBIDDEN' })
    expect(loadPendingStoreTransfers).not.toHaveBeenCalled()
    expect(getDb).not.toHaveBeenCalled()
  })

  it('el admin recibe la lista y, sin conexión, un error', async () => {
    vi.mocked(getActiveSession).mockReturnValue(ADMIN)
    vi.mocked(loadPendingStoreTransfers).mockResolvedValueOnce({ ok: true, rows: [], incomplete: true })
    const listed = await getHandler('ipc:get-pending-store-transfers')(null, range) as { ok: boolean; data?: { incomplete: boolean } }
    expect(listed.ok).toBe(true)
    expect(listed.data?.incomplete).toBe(true)
    expect(loadPendingStoreTransfers).toHaveBeenCalledWith('lic-1', range.startIso, range.endIso)

    vi.mocked(loadPendingStoreTransfers).mockResolvedValueOnce({ ok: false, reason: 'OFFLINE' })
    const offline = await getHandler('ipc:get-pending-store-transfers')(null, range)
    expect(offline).toMatchObject({ ok: false, code: 'OFFLINE' })
  })
})
})
