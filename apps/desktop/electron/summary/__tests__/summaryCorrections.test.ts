import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mondayWeekRange, type SummaryShiftCard } from '@carniceria/shared'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { revisionWeekPulls, shiftRevisions, stores } from '../../db/schema'

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))
vi.mock('../../licensing/firebase', () => ({ isFirebaseAvailable: vi.fn(() => true) }))
vi.mock('../../businessConfig', () => ({ getBusinessConfig: vi.fn(() => ({ tenant_id: 'lic' })) }))
vi.mock('../../licensing/shiftRevisionSync', () => ({ pullShiftRevisionsForShifts: vi.fn() }))

import { isFirebaseAvailable } from '../../licensing/firebase'
import { pullShiftRevisionsForShifts } from '../../licensing/shiftRevisionSync'
import { applySummaryCorrections, correctionsFinalAt } from '../summaryCorrections'

const STORE = 'store-1'

function card(id: string, startedAt: string, over: Partial<SummaryShiftCard> = {}): SummaryShiftCard {
  return {
    id, cashierName: 'Ana', shiftType: 'morning', startedAt, closedAt: startedAt,
    openingCash: 0, cashLeft: null, withdrawn: null,
    soldTotal: 1000, cashTotal: 1000, cardWalletTotal: 0, debtTotal: 0, expenseTotal: 0,
    contributionTotal: 0, walletCashTotal: 0, moneySnapshottedAt: startedAt, live: false,
    ...over,
  }
}

describe('applySummaryCorrections', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    vi.mocked(pullShiftRevisionsForShifts).mockResolvedValue(0)
    db = (await createInMemoryDb()).db
    db.insert(stores).values({ id: STORE, name: 'Centro', createdAt: '2026-01-01T00:00:00.000Z' }).run()
  })

  it('el plazo para corregir termina una semana después del fin de la semana', () => {
    expect(correctionsFinalAt('2026-12-14T03:00:00.000Z')).toBe('2026-12-21T03:00:00.000Z')
  })

  it('pide a la nube las correcciones de una semana que todavía se puede corregir, cada vez', async () => {
    const week = mondayWeekRange(0)
    const cards = [card('s1', week.startIso)]
    await applySummaryCorrections(db as never, STORE, cards, new Date())
    await applySummaryCorrections(db as never, STORE, cards, new Date())
    expect(pullShiftRevisionsForShifts).toHaveBeenCalledTimes(2)
    expect(pullShiftRevisionsForShifts).toHaveBeenCalledWith('lic', ['s1'])
  })

  it('una semana que ya no se puede corregir se pide una vez y queda guardada', async () => {
    const week = mondayWeekRange(-5)
    const cards = [card('s-vieja', week.startIso)]
    await applySummaryCorrections(db as never, STORE, cards, new Date())
    await applySummaryCorrections(db as never, STORE, cards, new Date())
    expect(pullShiftRevisionsForShifts).toHaveBeenCalledTimes(1)
    expect(db.select().from(revisionWeekPulls).all()).toHaveLength(1)
  })

  it('no pide nada por un turno abierto ni por uno sin ficha', async () => {
    const week = mondayWeekRange(0)
    await applySummaryCorrections(db as never, STORE, [
      card('abierto', week.startIso, { live: true, closedAt: null, moneySnapshottedAt: null }),
      card('sin-ficha', week.startIso, { moneySnapshottedAt: null }),
    ], new Date())
    expect(pullShiftRevisionsForShifts).not.toHaveBeenCalled()
  })

  it('sin internet suma lo que ya está en la PC', async () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    const week = mondayWeekRange(-1)
    db.insert(shiftRevisions).values({
      id: 'r1', shiftId: 's1', storeId: STORE, kind: 'add_expense', reason: 'Olvidado', createdBy: 'u1',
      createdAt: '2099-01-01T00:00:00.000Z', moneyDeltaJson: JSON.stringify({ expenseTotal: 300 }),
    }).run()
    const [result] = await applySummaryCorrections(db as never, STORE, [card('s1', week.startIso)], new Date())
    expect(pullShiftRevisionsForShifts).not.toHaveBeenCalled()
    expect(result!.expenseTotal).toBe(300)
  })
})
