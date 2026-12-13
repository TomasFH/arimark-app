/**
 * Turnos cerrados de ejemplo para probar «Dio bien / Faltó / Sobró» en el
 * Historial — SOLO desarrollo (APP_ENV=dev, no se registra en producción).
 *
 * Cada turno tiene ventas reales (el detalle las cuenta igual que la lista),
 * ficha sellada y un cierre armado para que salga un estado distinto. Todo
 * lleva «[dev]» en las notas.
 */
import { ipcMain } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { eq } from 'drizzle-orm'
import { fichaExpectedCash } from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import { shifts } from '../db/schema'
import { snapshotShiftMoney } from '../db/shiftMoney'
import { currentCashMargin } from '../db/cashMargin'
import { getActiveSession } from '../activeSession'
import { insertSampleSales, loadPricedProducts } from './devSeed.handler'
import type { IpcResult } from '../../src/types/hw-api'

type Db = ReturnType<typeof getDb>

interface Scenario {
  /** Esperado − contado. Positivo = faltó. Null = cierre sin anotar. */
  difference: number | null
  note: string
  /** true = cerrado «antes» de guardar el margen: usa el de hoy. */
  noSavedMargin?: boolean
}

const SCENARIOS: Scenario[] = [
  { difference: 0, note: 'Caja exacta' },
  { difference: 320, note: 'Faltaron $320 (dentro del margen)' },
  { difference: -700, note: 'Sobraron $700 (dentro del margen)' },
  { difference: 12_481, note: 'Faltó $12.481' },
  { difference: -10_000, note: 'Sobró $10.000: probá «Agregar venta olvidada» en efectivo por $10.000' },
  { difference: 1_800, note: 'Faltaron $1.800, sin margen guardado: cambia con el margen de hoy', noSavedMargin: true },
  { difference: null, note: 'Cierre sin anotar' },
]

/** Mañana y tarde de los días anteriores a hoy, del más nuevo al más viejo. */
function slot(index: number): { startedAt: string; closedAt: string; shiftType: 'morning' | 'evening' } {
  const day = Math.floor(index / 2) + 1
  const evening = index % 2 === 0
  const base = new Date()
  base.setDate(base.getDate() - day)
  const start = new Date(base)
  start.setHours(evening ? 15 : 8, 0, 0, 0)
  const end = new Date(base)
  end.setHours(evening ? 21 : 14, 0, 0, 0)
  return { startedAt: start.toISOString(), closedAt: end.toISOString(), shiftType: evening ? 'evening' : 'morning' }
}

export function seedCashStatusSample(db: Db, ctx: { storeId: string; userId: string }): number {
  const nowIso = new Date().toISOString()
  const catalog = loadPricedProducts(db, ctx.storeId, nowIso)
  if (catalog.length === 0) throw new Error('No hay productos con precio en este local.')
  const margin = currentCashMargin(db)
  let created = 0
  SCENARIOS.forEach((scenario, index) => {
    const when = slot(index)
    const shiftId = uuidv4()
    const openingCash = 20_000
    db.insert(shifts).values({
      id: shiftId,
      storeId: ctx.storeId,
      userId: ctx.userId,
      shiftType: when.shiftType,
      startedAt: when.startedAt,
      openingCash,
      openedLocally: true,
      notes: `[dev] ${scenario.note}`,
      syncedAt: nowIso,
    }).run()
    insertSampleSales(db, { storeId: ctx.storeId, shiftId, userId: ctx.userId }, catalog, 12)

    const money = snapshotShiftMoney(db, { id: shiftId, openedLocally: true }, when.closedAt)
    const expected = money ? fichaExpectedCash({ openingCash, ...money }) : null
    if (!money || expected == null) throw new Error('No se pudo sellar el turno de ejemplo.')

    const cashLeft = scenario.difference == null ? null : Math.min(30_000, Math.round(expected / 4))
    const withdrawn = scenario.difference == null || cashLeft == null
      ? null
      : Math.round(expected) - cashLeft - scenario.difference
    db.update(shifts).set({
      ...money,
      closedAt: when.closedAt,
      cashLeft,
      deliveredAmount: withdrawn,
      deliveredTo: withdrawn != null ? 'Dueño' : null,
      closingCash: cashLeft != null && withdrawn != null ? cashLeft + withdrawn : null,
      cashMargin: scenario.noSavedMargin ? null : margin,
      closedByUserId: ctx.userId,
      syncedAt: nowIso,
    }).where(eq(shifts.id, shiftId)).run()
    created++
  })
  return created
}

export function registerDevCashStatusSampleHandler(): void {
  ipcMain.handle(IPC.DEV_SEED_CASH_STATUS_SAMPLE, (): IpcResult<{ shifts: number }> => {
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    try {
      const count = seedCashStatusSample(getDb(), { storeId: session.storeId, userId: session.userId })
      log.info('[ipc:dev-seed-cash-status-sample] Turnos de ejemplo cargados', { count })
      return { ok: true, data: { shifts: count } }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:dev-seed-cash-status-sample] Error', message)
      return { ok: false, error: message }
    }
  })
}
