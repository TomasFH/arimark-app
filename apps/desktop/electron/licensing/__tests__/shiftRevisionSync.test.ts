import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { shiftRevisions } from '../../db/schema'

const { mockSetDoc, mockGetDocs, mockWhere } = vi.hoisted(() => ({
  mockSetDoc: vi.fn().mockResolvedValue(undefined),
  mockGetDocs: vi.fn(),
  mockWhere: vi.fn((...args: unknown[]) => ({ where: args })),
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  doc: (...args: unknown[]) => ({ path: args.slice(1).join('/') }),
  collection: vi.fn(() => ({})),
  setDoc: mockSetDoc,
  getDocs: mockGetDocs,
  query: vi.fn((...args: unknown[]) => args),
  where: mockWhere,
  limit: vi.fn((n: number) => ({ limit: n })),
}))
vi.mock('../firebase', () => ({
  getFirebaseApp: vi.fn(() => ({})),
  isFirebaseAvailable: vi.fn(() => true),
}))
vi.mock('../../db/client', () => ({
  getDb: vi.fn(),
}))
vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

import { getDb } from '../../db/client'
import { pullShiftRevisions, pullShiftRevisionsForShifts, pushUnsyncedShiftRevisions } from '../shiftRevisionSync'

describe('shiftRevisionSync', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    db = (await createInMemoryDb()).db
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
  })

  it('sube las correcciones pendientes y las marca', async () => {
    db.insert(shiftRevisions).values({
      id: 'rev-1', shiftId: 'shift-1', storeId: 'local-1', kind: 'void_sale', reason: 'Se cobró dos veces',
      beforeText: 'Venta de $ 5.000', afterText: 'Anulada', refId: 'sale-1', createdBy: 'u1', createdByName: 'Ana',
      createdAt: '2026-11-29T22:00:00.000Z', syncedAt: null,
    }).run()
    await pushUnsyncedShiftRevisions('lic')
    expect(mockSetDoc).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'licenses/lic/shiftRevisions/rev-1' }),
      expect.objectContaining({ kind: 'void_sale', reason: 'Se cobró dos veces', createdBy: 'u1' }),
    )
    expect(db.select().from(shiftRevisions).all()[0]?.syncedAt).not.toBeNull()
  })

  it('baja solo las del turno pedido, descarta las rotas y no pisa una pendiente', async () => {
    db.insert(shiftRevisions).values({
      id: 'rev-local', shiftId: 'shift-1', storeId: 'local-1', kind: 'close', reason: 'Local sin subir',
      createdBy: 'u1', createdAt: '2026-11-29T21:00:00.000Z', syncedAt: null,
    }).run()
    mockGetDocs.mockResolvedValue({
      docs: [
        { id: 'rev-otra-pc', data: () => ({ shiftId: 'shift-1', storeId: 'local-1', kind: 'add_expense', reason: 'Olvidado', createdBy: 'u2', createdByName: 'Beto', createdAt: '2026-11-29T22:00:00.000Z', afterText: 'Bolsas · $ 3.000' }) },
        { id: 'rev-rota', data: () => ({ shiftId: 'shift-1', kind: 'borrar', reason: 'x' }) },
        { id: 'rev-local', data: () => ({ shiftId: 'shift-1', storeId: 'local-1', kind: 'close', reason: 'Versión vieja', createdBy: 'u1', createdAt: '2026-11-29T21:00:00.000Z' }) },
      ],
    })
    const saved = await pullShiftRevisions('lic', 'shift-1')
    expect(saved).toBe(1)
    expect(mockWhere).toHaveBeenCalledWith('shiftId', '==', 'shift-1')
    const rows = db.select().from(shiftRevisions).all()
    expect(rows.find(row => row.id === 'rev-otra-pc')).toMatchObject({ createdByName: 'Beto', afterText: 'Bolsas · $ 3.000' })
    expect(rows.some(row => row.id === 'rev-rota')).toBe(false)
    expect(rows.find(row => row.id === 'rev-local')?.reason).toBe('Local sin subir')
  })

  it('sube cuánto movió la corrección; sin el dato, no manda el campo', async () => {
    db.insert(shiftRevisions).values([
      {
        id: 'rev-con', shiftId: 'shift-1', storeId: 'local-1', kind: 'add_sale', reason: 'Talón sin venta',
        createdBy: 'u1', createdAt: '2026-11-29T22:00:00.000Z', syncedAt: null,
        moneyDeltaJson: JSON.stringify({ soldTotal: 10_000, unknownTotal: 10_000 }),
      },
      {
        id: 'rev-sin', shiftId: 'shift-1', storeId: 'local-1', kind: 'visit', reason: 'Visita mal cargada',
        createdBy: 'u1', createdAt: '2026-11-29T22:05:00.000Z', syncedAt: null,
      },
    ]).run()
    await pushUnsyncedShiftRevisions('lic')
    const sent = new Map(mockSetDoc.mock.calls.map(call => [(call[0] as { path: string }).path, call[1] as Record<string, unknown>]))
    expect(sent.get('licenses/lic/shiftRevisions/rev-con')?.['moneyDelta']).toMatchObject({ soldTotal: 10_000, unknownTotal: 10_000, cashTotal: 0 })
    expect(sent.get('licenses/lic/shiftRevisions/rev-sin')).not.toHaveProperty('moneyDelta')
  })

  it('baja el dato de la nube y no borra uno que ya está', async () => {
    db.insert(shiftRevisions).values({
      id: 'rev-ya', shiftId: 'shift-1', storeId: 'local-1', kind: 'add_expense', reason: 'Olvidado',
      createdBy: 'u1', createdAt: '2026-11-29T22:00:00.000Z', syncedAt: '2026-11-29T22:01:00.000Z',
      moneyDeltaJson: JSON.stringify({ expenseTotal: 3_000 }),
    }).run()
    mockGetDocs.mockResolvedValue({
      docs: [
        { id: 'rev-ya', data: () => ({ shiftId: 'shift-1', storeId: 'local-1', kind: 'add_expense', reason: 'Olvidado', createdBy: 'u1', createdAt: '2026-11-29T22:00:00.000Z' }) },
        { id: 'rev-nueva', data: () => ({ shiftId: 'shift-2', storeId: 'local-1', kind: 'add_sale', reason: 'Talón', createdBy: 'u2', createdAt: '2026-11-30T10:00:00.000Z', moneyDelta: { soldTotal: 500, cashTotal: 500 } }) },
      ],
    })
    await pullShiftRevisionsForShifts('lic', ['shift-1', 'shift-2'])
    expect(mockWhere).toHaveBeenCalledWith('shiftId', 'in', ['shift-1', 'shift-2'])
    const rows = new Map(db.select().from(shiftRevisions).all().map(row => [row.id, row]))
    expect(JSON.parse(rows.get('rev-ya')!.moneyDeltaJson!)).toMatchObject({ expenseTotal: 3_000 })
    expect(JSON.parse(rows.get('rev-nueva')!.moneyDeltaJson!)).toMatchObject({ soldTotal: 500, cashTotal: 500 })
  })

  it('pide de a 30 turnos', async () => {
    mockGetDocs.mockResolvedValue({ docs: [] })
    const ids = Array.from({ length: 31 }, (_, i) => `shift-${i}`)
    await pullShiftRevisionsForShifts('lic', ids)
    expect(mockGetDocs).toHaveBeenCalledTimes(2)
  })
})
