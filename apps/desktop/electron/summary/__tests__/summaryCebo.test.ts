import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mondayWeekRange } from '@carniceria/shared'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import type { getDb } from '../../db/client'
import { stores, users, shifts, ceboEntries } from '../../db/schema'
import { eq } from 'drizzle-orm'

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

vi.mock('../../db/client', () => ({
  getDb: vi.fn(),
}))

vi.mock('../../licensing/firebase', () => ({
  isFirebaseAvailable: vi.fn(() => true),
}))

vi.mock('../../businessConfig', () => ({
  getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-license' })),
}))

vi.mock('../../licensing/ceboSync', () => ({
  pullCeboForStoreWeek: vi.fn().mockResolvedValue(0),
}))

import { isFirebaseAvailable } from '../../licensing/firebase'
import { pullCeboForStoreWeek } from '../../licensing/ceboSync'
import { loadSummaryCebo } from '../summaryCebo'

const NOW = new Date('2026-12-16T15:00:00.000Z')
const CURRENT = mondayWeekRange(0, NOW)
const PREVIOUS = mondayWeekRange(-1, NOW)

describe('loadSummaryCebo', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  const appDb = () => db as unknown as ReturnType<typeof getDb>

  function addEntry(id: string, storeId: string, createdAt: string, quantityKg: number, bonesKg: number) {
    db.insert(ceboEntries).values({
      id,
      storeId,
      shiftId: 'shift-001',
      quantityKg,
      bonesKg,
      createdBy: 'user-001',
      createdAt,
      syncedAt: createdAt,
    }).run()
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    const instance = await createInMemoryDb()
    db = instance.db
    const at = '2026-12-01T12:00:00.000Z'
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: at }).run()
    db.insert(stores).values({ id: 'store-002', name: 'Local 2', createdAt: at }).run()
    db.insert(users).values({
      id: 'user-001', name: 'Ana', storeId: 'store-001', role: 'cashier', active: true, createdAt: at,
    }).run()
    db.insert(shifts).values({
      id: 'shift-001', storeId: 'store-001', userId: 'user-001',
      shiftType: 'morning', startedAt: at, openingCash: 0, source: 'desktop',
    }).run()
  })

  it('suma sebo y huesos del local en el período', async () => {
    addEntry('a', 'store-001', '2026-12-14T12:00:00.000Z', 10.25, 3)
    addEntry('b', 'store-001', '2026-12-15T12:00:00.000Z', 0, 4.5)
    addEntry('c', 'store-001', '2026-12-16T12:00:00.000Z', 2.1, 0)
    addEntry('otro-local', 'store-002', '2026-12-15T12:00:00.000Z', 50, 50)
    addEntry('semana-pasada', 'store-001', '2026-12-10T12:00:00.000Z', 99, 99)

    const totals = await loadSummaryCebo(appDb(), 'store-001', CURRENT.startIso, CURRENT.endIso, NOW)

    expect(totals).toMatchObject({ seboKg: 12.35, bonesKg: 7.5 })
  })

  it('trae cada entrega con quién la cargó, la nota y el cobro', async () => {
    addEntry('primera', 'store-001', '2026-12-14T12:00:00.000Z', 10, 3)
    addEntry('segunda', 'store-001', '2026-12-15T12:00:00.000Z', 0, 4.5)
    db.update(ceboEntries).set({ notes: 'Se lo llevó Juan' }).where(eq(ceboEntries.id, 'segunda')).run()

    const totals = await loadSummaryCebo(appDb(), 'store-001', CURRENT.startIso, CURRENT.endIso, NOW)

    expect(totals.entries.map(entry => entry.id)).toEqual(['primera', 'segunda'])
    expect(totals.entries[1]).toMatchObject({
      seboKg: 0,
      bonesKg: 4.5,
      notes: 'Se lo llevó Juan',
      createdByName: 'Ana',
      amount: null,
      paymentMethod: null,
    })
  })

  it('sin entregas da cero', async () => {
    const totals = await loadSummaryCebo(appDb(), 'store-001', CURRENT.startIso, CURRENT.endIso, NOW)
    expect(totals).toMatchObject({ seboKg: 0, bonesKg: 0 })
  })

  it('una semana terminada se baja una sola vez; la en curso, siempre', async () => {
    await loadSummaryCebo(appDb(), 'store-001', PREVIOUS.startIso, CURRENT.endIso, NOW)
    expect(pullCeboForStoreWeek).toHaveBeenCalledTimes(2)

    vi.mocked(pullCeboForStoreWeek).mockClear()
    await loadSummaryCebo(appDb(), 'store-001', PREVIOUS.startIso, CURRENT.endIso, NOW)
    expect(pullCeboForStoreWeek).toHaveBeenCalledTimes(1)
    expect(pullCeboForStoreWeek).toHaveBeenCalledWith('test-license', 'store-001', CURRENT.startIso, CURRENT.endIso)
  })

  it('si falla la bajada, la semana se vuelve a pedir', async () => {
    vi.mocked(pullCeboForStoreWeek).mockRejectedValueOnce(new Error('offline'))
    addEntry('local', 'store-001', '2026-12-10T12:00:00.000Z', 5, 1)

    const totals = await loadSummaryCebo(appDb(), 'store-001', PREVIOUS.startIso, PREVIOUS.endIso, NOW)
    expect(totals).toMatchObject({ seboKg: 5, bonesKg: 1 })

    vi.mocked(pullCeboForStoreWeek).mockClear()
    await loadSummaryCebo(appDb(), 'store-001', PREVIOUS.startIso, PREVIOUS.endIso, NOW)
    expect(pullCeboForStoreWeek).toHaveBeenCalledTimes(1)
  })

  it('sin nube suma lo que tiene esta PC y no pide nada', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    addEntry('a', 'store-001', '2026-12-14T12:00:00.000Z', 1, 2)

    const totals = await loadSummaryCebo(appDb(), 'store-001', CURRENT.startIso, CURRENT.endIso, NOW)

    expect(totals).toMatchObject({ seboKg: 1, bonesKg: 2 })
    expect(pullCeboForStoreWeek).not.toHaveBeenCalled()
  })
})
