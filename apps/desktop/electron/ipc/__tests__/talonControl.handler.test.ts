/**
 * Control de talones: borrador que se guarda en el momento, resumen al terminar
 * y lista de turnos para elegir desde la caja.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createInMemoryDb } from '../../db/__tests__/helpers/inMemoryDb'
import { stores, users, shifts, talonControls } from '../../db/schema'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('electron-log', () => ({ default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() } }))
vi.mock('../../db/client', () => ({ getDb: vi.fn() }))
vi.mock('../../activeSession', () => ({ getActiveSession: vi.fn() }))
vi.mock('../../businessConfig', () => ({ getBusinessConfig: vi.fn(() => ({ tenant_id: 'test-tenant' })) }))
vi.mock('../../licensing/talonControlSync', () => ({ pushUnsyncedTalonControls: vi.fn().mockResolvedValue(undefined) }))

import { ipcMain } from 'electron'
import { getDb } from '../../db/client'
import { getActiveSession } from '../../activeSession'
import { registerTalonControlHandlers, talonSummariesByShift } from '../talonControl.handler'
import { pushUnsyncedTalonControls } from '../../licensing/talonControlSync'

type HandlerFn = (_event: unknown, payload?: unknown) => unknown
function getHandler(channel: string): HandlerFn {
  const calls = vi.mocked(ipcMain.handle).mock.calls.filter(c => c[0] === channel)
  const call = calls[calls.length - 1]
  if (!call) throw new Error(`Handler no registrado: ${channel}`)
  return call[1] as HandlerFn
}

const SESSION = { userId: 'user-001', storeId: 'store-001', role: 'cashier' as const, shiftId: 'turno-hoy', displayName: 'Ana' }
const now = '2026-12-11T12:00:00.000Z'
const entry = (id: string, amount: number) => ({
  id, scannedAt: now, code: null, brand: 'kretz' as const, amount, articles: null,
})

describe('control de talones', () => {
  let db: Awaited<ReturnType<typeof createInMemoryDb>>['db']

  beforeEach(async () => {
    vi.clearAllMocks()
    db = (await createInMemoryDb()).db
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({ id: 'user-001', name: 'Ana', storeId: 'store-001', role: 'cashier', active: true, createdAt: now }).run()
    db.insert(shifts).values([
      { id: 'turno-ayer', storeId: 'store-001', userId: 'user-001', shiftType: 'evening', startedAt: '2026-12-10T19:00:00.000Z', closedAt: '2026-12-10T23:00:00.000Z', openingCash: 0, source: 'desktop', openedLocally: true },
      { id: 'turno-hoy', storeId: 'store-001', userId: 'user-001', shiftType: 'morning', startedAt: '2026-12-11T11:00:00.000Z', openingCash: 0, source: 'desktop', openedLocally: true },
    ]).run()
    vi.mocked(getDb).mockReturnValue(db as unknown as ReturnType<typeof getDb>)
    vi.mocked(getActiveSession).mockReturnValue(SESSION as ReturnType<typeof getActiveSession>)
    registerTalonControlHandlers()
  })

  it('el borrador se guarda en el momento y se retoma donde quedó', () => {
    expect(getHandler('ipc:talon-control-get')(null, { shiftId: 'turno-ayer' })).toEqual({ ok: true, data: null })
    expect(getHandler('ipc:talon-control-save')(null, { shiftId: 'turno-ayer', storeId: 'store-001', entries: [entry('a', 1000)] }))
      .toEqual({ ok: true, data: { explainedBy: {} } })
    getHandler('ipc:talon-control-save')(null, { shiftId: 'turno-ayer', entries: [entry('a', 1000), entry('b', 2000)] })
    const state = getHandler('ipc:talon-control-get')(null, { shiftId: 'turno-ayer' }) as { ok: true; data: { status: string; entries: unknown[]; startedByName: string } }
    expect(state.data).toMatchObject({ status: 'draft', startedByName: 'Ana' })
    expect(state.data.entries).toHaveLength(2)
    expect(db.select().from(talonControls).all()).toHaveLength(1)
  })

  it('un talón explicado guarda quién lo explicó, y una explicación vieja conserva su nombre', () => {
    const explained = { reason: 'cancelled' as const, note: 'Lo anuló el carnicero', at: now }
    const first = getHandler('ipc:talon-control-save')(null, {
      shiftId: 'turno-ayer',
      entries: [{ ...entry('a', 1000), explained }],
    }) as { ok: true; data: { explainedBy: Record<string, string> } }
    expect(first.data.explainedBy).toEqual({ a: 'Ana' })

    // Otra cajera sigue el control: lo que ya estaba explicado sigue siendo de Ana.
    vi.mocked(getActiveSession).mockReturnValue({ ...SESSION, userId: 'user-002', displayName: 'Jaz' } as ReturnType<typeof getActiveSession>)
    const result = getHandler('ipc:talon-control-finish')(null, {
      shiftId: 'turno-ayer',
      entries: [{ ...entry('a', 1000), explained }, { ...entry('b', 2000), explained: { reason: 'mistake' as const, note: null, at: now } }],
      counts: { talonCount: 2, green: 0, doubtful: 0, noSale: 0, salesWithoutTalon: 0, explained: 2 },
      problems: [
        { kind: 'explained', amount: 1000, at: now, reason: 'cancelled', note: 'Lo anuló el carnicero' },
        { kind: 'explained', amount: 2000, at: now, reason: 'mistake', note: null },
      ],
    }) as { ok: true; data: { explained: number; problems: Array<{ byName?: string }> } }
    expect(result.data.explained).toBe(2)
    expect(result.data.problems.map(problem => problem.byName)).toEqual(['Ana', 'Jaz'])
    const state = getHandler('ipc:talon-control-get')(null, { shiftId: 'turno-ayer' }) as { ok: true; data: { entries: Array<{ explained?: { byName?: string } }> } }
    expect(state.data.entries.map(item => item.explained?.byName)).toEqual(['Ana', 'Jaz'])
  })

  it('rechaza un motivo que no está en la lista', () => {
    const result = getHandler('ipc:talon-control-save')(null, {
      shiftId: 'turno-ayer',
      entries: [{ ...entry('a', 1000), explained: { reason: 'porque si', note: null, at: now } }],
    }) as { ok: false; code: string }
    expect(result).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
  })

  it('terminar guarda el resumen con quién y cuándo, y lo manda a subir', () => {
    const result = getHandler('ipc:talon-control-finish')(null, {
      shiftId: 'turno-ayer',
      storeId: 'store-001',
      entries: [entry('a', 1000), entry('b', 999)],
      counts: { talonCount: 2, green: 1, doubtful: 0, noSale: 1, salesWithoutTalon: 0 },
      problems: [{ kind: 'no_sale', amount: 999, at: now }],
    }) as { ok: true; data: { doneByName: string; noSale: number } }
    expect(result.data).toMatchObject({ doneByName: 'Ana', noSale: 1 })
    expect(db.select().from(talonControls).get()).toMatchObject({ status: 'done', syncedAt: null })
    expect(pushUnsyncedTalonControls).toHaveBeenCalled()
    expect(talonSummariesByShift(db as never, ['turno-ayer', 'otro']).get('turno-ayer')).toMatchObject({ talonCount: 2, noSale: 1 })
  })

  it('sin «Terminar», el Historial ve el control en curso y sube recién al pausar', () => {
    getHandler('ipc:talon-control-save')(null, {
      shiftId: 'turno-ayer',
      entries: [entry('a', 1000)],
      counts: { talonCount: 1, green: 1, doubtful: 0, noSale: 0, salesWithoutTalon: 5 },
      problems: [],
    })
    expect(pushUnsyncedTalonControls).not.toHaveBeenCalled()
    expect(talonSummariesByShift(db as never, ['turno-ayer']).get('turno-ayer'))
      .toMatchObject({ inProgress: true, talonCount: 1, green: 1, doneByName: 'Ana' })
    getHandler('ipc:talon-control-save')(null, {
      shiftId: 'turno-ayer',
      entries: [entry('a', 1000)],
      counts: { talonCount: 1, green: 1, doubtful: 0, noSale: 0, salesWithoutTalon: 5 },
      problems: [],
      pause: true,
    })
    expect(pushUnsyncedTalonControls).toHaveBeenCalled()
    expect(db.select().from(talonControls).get()).toMatchObject({ status: 'draft', syncedAt: null })
  })

  it('un borrador sin resumen se ve en el Historial con los talones que lleva', () => {
    getHandler('ipc:talon-control-save')(null, { shiftId: 'turno-ayer', entries: [entry('a', 1000), entry('b', 2000)] })
    expect(talonSummariesByShift(db as never, ['turno-ayer']).get('turno-ayer'))
      .toMatchObject({ inProgress: true, talonCount: 2, doneByName: 'Ana' })
  })

  it('rechaza un talón con un código que no son 13 números o un monto en cero', () => {
    expect(getHandler('ipc:talon-control-save')(null, {
      shiftId: 'turno-ayer', entries: [{ ...entry('a', 1000), code: '123' }],
    })).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
    expect(getHandler('ipc:talon-control-save')(null, {
      shiftId: 'turno-ayer', entries: [entry('a', 0)],
    })).toMatchObject({ ok: false, code: 'INVALID_PAYLOAD' })
  })

  it('sin sesión no guarda nada', () => {
    vi.mocked(getActiveSession).mockReturnValue(null)
    expect(getHandler('ipc:talon-control-save')(null, { shiftId: 'turno-ayer', entries: [] })).toMatchObject({ ok: false, code: 'NO_SESSION' })
  })

  it('la caja lista los turnos cerrados del local, del más nuevo al más viejo, con su estado', () => {
    getHandler('ipc:talon-control-save')(null, { shiftId: 'turno-ayer', entries: [entry('a', 1000)] })
    const list = getHandler('ipc:talon-control-shifts')(null) as { ok: true; data: Array<{ shiftId: string; controlStatus: string; talonCount: number; cashierName: string }> }
    expect(list.data).toEqual([
      expect.objectContaining({ shiftId: 'turno-ayer', controlStatus: 'draft', talonCount: 1, cashierName: 'Ana' }),
    ])
  })
})
