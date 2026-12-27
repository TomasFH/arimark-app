/** Sync de conteos de stock: qué sube, qué baja y qué no se pisa. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stockCountItems, stockCounts, stores, users } from '../../db/schema'

const { mockSetDoc, mockGetDocs, mockWhere, FakeTimestamp } = vi.hoisted(() => {
  class FakeTimestamp {
    constructor(public seconds: number, public nanoseconds: number) {}
  }
  return {
    mockSetDoc: vi.fn(),
    mockGetDocs: vi.fn(),
    mockWhere: vi.fn(),
    FakeTimestamp,
  }
})

vi.mock('firebase/firestore', () => ({
  Timestamp: FakeTimestamp,
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn(),
  doc: (...args: unknown[]) => ({ path: args.slice(1).join('/') }),
  setDoc: mockSetDoc,
  getDocsFromServer: mockGetDocs,
  query: vi.fn(),
  where: mockWhere,
  orderBy: vi.fn(),
  limit: vi.fn(),
  serverTimestamp: vi.fn(() => 'HORA-DEL-SERVIDOR'),
}))
vi.mock('../firebase', () => ({ getFirebaseApp: vi.fn(() => ({})), isFirebaseAvailable: vi.fn(() => true) }))
vi.mock('electron-log', () => ({ default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))

import { getDb } from '../../db/client'
import { isFirebaseAvailable } from '../firebase'
import { pullStockCounts, pushUnsyncedStockCounts } from '../stockCountSync'

const NOW = '2027-01-03T21:00:00.000Z'

function remote(over: Record<string, unknown> = {}) {
  return {
    storeId: 'camarones',
    countDate: '2027-01-03',
    status: 'final',
    recordedBy: 'cajera-de-otra-pc',
    recordedByName: 'Celeste',
    createdAt: NOW,
    updatedAt: NOW,
    lastEditedBy: null,
    lastEditedByName: null,
    lastEditedAt: null,
    items: JSON.stringify([
      { catalogProductId: 'p-asado', pluNumber: 1, productName: 'Asado', quantityKg: 12500, quantityUnits: null, notes: null, countedAt: NOW },
      { catalogProductId: 'p-vacio', pluNumber: 5, productName: 'Vacío', quantityKg: 0, quantityUnits: null, notes: 'Se terminó', countedAt: NOW },
    ]),
    originalItems: null,
    syncedAt: new FakeTimestamp(1_800_000_000, 5000),
    ...over,
  }
}

const snap = (...docs: [string, Record<string, unknown>][]) => ({ docs: docs.map(([id, data]) => ({ id, data: () => data })) })

describe('stockCountSync', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    mockSetDoc.mockResolvedValue(undefined)
    mockGetDocs.mockResolvedValue(snap())
    db = (await createInMemoryDb()).db
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    db.insert(stores).values({ id: 'camarones', name: 'Camarones', createdAt: NOW }).run()
    db.insert(users).values({ id: 'ana', name: 'Ana', storeId: 'camarones', role: 'cashier', active: true, createdAt: NOW }).run()
  })

  function local(id: string, over: Partial<typeof stockCounts.$inferInsert> = {}) {
    db.insert(stockCounts).values({ id, storeId: 'camarones', countDate: '2027-01-03', recordedBy: 'ana', createdAt: NOW, updatedAt: NOW, status: 'final', ...over }).run()
    db.insert(stockCountItems).values({ id: `${id}-1`, stockCountId: id, catalogProductId: 'p-asado', productId: 1, productName: 'Asado', quantityKg: 0, countedAt: NOW }).run()
  }

  it('sube el conteo finalizado en un solo documento, con el 0 y quién contó', async () => {
    local('c1')
    await pushUnsyncedStockCounts('tenant')

    expect(mockSetDoc).toHaveBeenCalledTimes(1)
    const [ref, data] = mockSetDoc.mock.calls[0]!
    expect(ref.path).toBe('licenses/tenant/stockCounts/c1')
    expect(data).toMatchObject({ storeId: 'camarones', recordedByName: 'Ana', syncedAt: 'HORA-DEL-SERVIDOR' })
    expect(JSON.parse(data.items)).toEqual([
      { catalogProductId: 'p-asado', pluNumber: 1, productName: 'Asado', quantityKg: 0, quantityUnits: null, notes: null, countedAt: NOW },
    ])

    await pushUnsyncedStockCounts('tenant')
    expect(mockSetDoc).toHaveBeenCalledTimes(1)
  })

  it('no sube borradores ni los conteos de antes de la nube', async () => {
    local('borrador', { status: 'draft' })
    local('viejo', { syncedAt: 'before-cloud' })
    await pushUnsyncedStockCounts('tenant')
    expect(mockSetDoc).not.toHaveBeenCalled()
  })

  it('si falla o se corrige mientras sube, queda pendiente', async () => {
    local('c1')
    mockSetDoc.mockRejectedValueOnce(new Error('sin internet'))
    await pushUnsyncedStockCounts('tenant')
    expect(db.select().from(stockCounts).get()?.syncedAt).toBeNull()

    mockSetDoc.mockImplementationOnce(async () => {
      db.update(stockCounts).set({ updatedAt: '2027-01-03T21:05:00.000Z' }).where(eq(stockCounts.id, 'c1')).run()
    })
    await pushUnsyncedStockCounts('tenant')
    expect(db.select().from(stockCounts).get()?.syncedAt).toBeNull()
  })

  it('baja un conteo de otra PC y después lee solo lo nuevo', async () => {
    mockGetDocs.mockResolvedValueOnce(snap(['c9', remote()]))
    expect(await pullStockCounts('tenant')).toBe(1)
    expect(mockWhere).not.toHaveBeenCalled()

    expect(db.select().from(stockCounts).get()).toMatchObject({ id: 'c9', status: 'final', recordedBy: 'cajera-de-otra-pc' })
    expect(db.select().from(stockCountItems).all().map(i => [i.productName, i.quantityKg, i.notes])).toEqual([
      ['Asado', 12500, null],
      ['Vacío', 0, 'Se terminó'],
    ])
    expect(db.select().from(users).where(eq(users.id, 'cajera-de-otra-pc')).get()?.name).toBe('Celeste')

    await pullStockCounts('tenant')
    expect(mockWhere).toHaveBeenCalledWith('syncedAt', '>', new FakeTimestamp(1_800_000_000, 5000))
  })

  it('una corrección de otra PC reemplaza los renglones, sin duplicarlos', async () => {
    mockGetDocs.mockResolvedValueOnce(snap(['c9', remote()]))
    await pullStockCounts('tenant')
    mockGetDocs.mockResolvedValueOnce(snap(['c9', remote({
      items: JSON.stringify([{ catalogProductId: 'p-asado', pluNumber: 1, productName: 'Asado', quantityKg: 9000, quantityUnits: null, notes: null, countedAt: NOW }]),
      syncedAt: new FakeTimestamp(1_800_000_100, 0),
    })]))
    await pullStockCounts('tenant')
    expect(db.select().from(stockCounts).all()).toHaveLength(1)
    expect(db.select().from(stockCountItems).all().map(i => i.quantityKg)).toEqual([9000])
  })

  it('no pisa una corrección de esta PC que todavía no subió', async () => {
    local('c1')
    mockGetDocs.mockResolvedValueOnce(snap(['c1', remote()]))
    expect(await pullStockCounts('tenant')).toBe(0)
    expect(db.select().from(stockCountItems).all().map(i => i.quantityKg)).toEqual([0])
  })

  it('saltea lo ilegible y frena si el local no está, para volver a leerlo', async () => {
    mockGetDocs.mockResolvedValueOnce(snap(
      ['roto', remote({ items: 'no es json' })],
      ['negativo', remote({ items: JSON.stringify([{ catalogProductId: null, pluNumber: 1, productName: 'Asado', quantityKg: -1, quantityUnits: null, notes: null, countedAt: null }]) })],
      ['bien', remote()],
      ['otro-local', remote({ storeId: 'san-martin' })],
      ['despues', remote({ syncedAt: new FakeTimestamp(1_900_000_000, 0) })],
    ))
    expect(await pullStockCounts('tenant')).toBe(1)
    expect(db.select().from(stockCounts).all().map(c => c.id)).toEqual(['bien'])
  })

  it('sin internet falla: no se hace pasar por «no hay conteos»', async () => {
    mockGetDocs.mockRejectedValueOnce(new Error('unavailable'))
    await expect(pullStockCounts('tenant')).rejects.toThrow('unavailable')
  })
})
