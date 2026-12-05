/**
 * Turno de ejemplo para probar «Consultar turno» — SOLO desarrollo (APP_ENV=dev).
 *
 * Carga en el turno abierto varios movimientos de cada pestaña (ventas, gastos,
 * aportes, efectivo por digital, fiados, señas, vales y entregas parciales),
 * incluidos anulados y corregidos, para ver cómo se ve cuando hay muchos.
 *
 * Igual que `devSeed.handler.ts`, este handler NO se registra en producción
 * (ver `index.ts`). Todo lo que carga lleva «[dev]» en las notas.
 */
import { ipcMain } from 'electron'
import { v4 as uuidv4 } from 'uuid'
import log from 'electron-log'
import { and, eq } from 'drizzle-orm'
import { injectConceptForReason, type InjectReason } from '@carniceria/shared'
import { IPC } from './channels'
import { getDb } from '../db/client'
import {
  customers,
  debtEvents,
  employeeVales,
  employees,
  expenses,
  orders,
  sales,
  shiftCashDeliveries,
} from '../db/schema'
import { getActiveSession } from '../activeSession'
import { insertSampleSales, loadPricedProducts, type PricedProduct } from './devSeed.handler'
import type { IpcResult } from '../../src/types/hw-api'

type Db = ReturnType<typeof getDb>
/** Lo que necesitan los helpers: sirve tanto la base como la transacción. */
type Tx = Pick<Db, 'insert' | 'select'>

export interface ShiftSampleCounts {
  sales: number
  expenses: number
  injects: number
  sobre: number
  debts: number
  deposits: number
  vales: number
  partials: number
}

interface SampleCtx {
  storeId: string
  shiftId: string
  userId: string
  userName: string
}

const TAG = '[dev]'

/** Hora de hace `min` minutos. */
function ago(min: number): string {
  return new Date(Date.now() - min * 60_000).toISOString()
}

function insertExpenses(tx: Tx, ctx: SampleCtx): number {
  const rows: Array<{ concept: string; amount: number; notes: string | null; minAgo: number }> = [
    { concept: 'Hielo', amount: 8_500, notes: null, minAgo: 300 },
    { concept: 'Bolsas y film', amount: 12_300, notes: 'Para los dos mostradores', minAgo: 250 },
    { concept: 'Limpieza', amount: 6_200, notes: null, minAgo: 200 },
    { concept: 'Flete de mercadería', amount: 25_000, notes: 'Lo trajo el hijo del proveedor', minAgo: 140 },
    { concept: 'Arreglo de la balanza', amount: 45_000, notes: 'Cambio de celda de carga', minAgo: 60 },
  ]
  for (const r of rows) {
    tx.insert(expenses).values({
      id: uuidv4(),
      storeId: ctx.storeId,
      shiftId: ctx.shiftId,
      kind: 'expense',
      concept: r.concept,
      amount: r.amount,
      notes: r.notes ? `${TAG} ${r.notes}` : TAG,
      createdAt: ago(r.minAgo),
      createdBy: ctx.userId,
    }).run()
  }
  return rows.length
}

/** Inserta un ingreso (aporte o efectivo por digital). Devuelve su id. */
function insertInject(
  tx: Tx,
  ctx: SampleCtx,
  row: {
    reason: InjectReason
    amount: number
    notes: string | null
    createdAt: string
    voidedAt?: string
    voidedReason?: string
  },
): string {
  const id = uuidv4()
  tx.insert(expenses).values({
    id,
    storeId: ctx.storeId,
    shiftId: ctx.shiftId,
    kind: 'inject',
    injectReason: row.reason,
    concept: injectConceptForReason(row.reason),
    amount: row.amount,
    notes: row.notes ? `${TAG} ${row.notes}` : TAG,
    voidedAt: row.voidedAt ?? null,
    voidedBy: row.voidedAt ? ctx.userId : null,
    voidedByName: row.voidedAt ? ctx.userName : null,
    voidedReason: row.voidedReason ?? null,
    createdAt: row.createdAt,
    createdBy: ctx.userId,
  }).run()
  return id
}

/**
 * Aportes y efectivo por digital: unos vigentes, uno anulado y uno corregido.
 * Un ingreso corregido son dos filas: el original anulado («Corregido a …») y el
 * nuevo, creado en el mismo instante (ver `src/lib/injectChains.ts`).
 */
function insertInjects(tx: Tx, ctx: SampleCtx): { injects: number; sobre: number } {
  insertInject(tx, ctx, { reason: 'aporte', amount: 20_000, notes: 'Cambio para la mañana', createdAt: ago(320) })
  insertInject(tx, ctx, { reason: 'aporte', amount: 35_000, notes: null, createdAt: ago(210), voidedAt: ago(205), voidedReason: 'Cargado dos veces' })
  const corrected = ago(150)
  insertInject(tx, ctx, { reason: 'aporte', amount: 50_000, notes: 'Para pagar al proveedor', createdAt: ago(170), voidedAt: corrected, voidedReason: 'Corregido a $ 40.000: Contó mal los billetes' })
  insertInject(tx, ctx, { reason: 'aporte', amount: 40_000, notes: 'Para pagar al proveedor', createdAt: corrected })
  insertInject(tx, ctx, { reason: 'aporte', amount: 15_000, notes: null, createdAt: ago(90) })

  insertInject(tx, ctx, { reason: 'sobre_aparte', amount: 570_000, notes: 'Clienta del restaurante', createdAt: ago(280) })
  insertInject(tx, ctx, { reason: 'sobre_aparte', amount: 120_000, notes: null, createdAt: ago(180) })
  insertInject(tx, ctx, { reason: 'sobre_aparte', amount: 80_000, notes: 'Pago en efectivo de una transferencia', createdAt: ago(100), voidedAt: ago(95), voidedReason: 'No llegó la transferencia' })
  return { injects: 5, sobre: 3 }
}

/** Busca un cliente del local por nombre; si no está, lo crea. */
function ensureCustomer(tx: Tx, ctx: SampleCtx, name: string): string {
  const found = tx
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.storeId, ctx.storeId), eq(customers.name, name)))
    .get()
  if (found) return found.id
  const id = uuidv4()
  tx.insert(customers).values({
    id,
    storeId: ctx.storeId,
    name,
    type: 'other',
    notes: TAG,
    active: true,
    createdAt: ago(60 * 24 * 30),
    createdBy: ctx.userId,
  }).run()
  return id
}

/**
 * Fiados: tres clientes con deuda nueva y varios cobros (efectivo, débito y
 * billetera). Cada deuda nace de una venta sin pagos, como en la caja real.
 */
function insertDebts(tx: Tx, ctx: SampleCtx): number {
  const clients = [
    { name: 'Lucrecia Fernández', debt: 18_500, minAgo: 270 },
    { name: 'Restaurante La Esquina', debt: 42_300, minAgo: 190 },
    { name: 'Don Aníbal', debt: 9_800, minAgo: 110 },
  ]
  const dueDate = new Date(Date.now() + 7 * 24 * 60 * 60_000).toISOString()
  const customerIds = clients.map(c => ensureCustomer(tx, ctx, c.name))

  clients.forEach((c, i) => {
    const saleId = uuidv4()
    tx.insert(sales).values({
      id: saleId,
      storeId: ctx.storeId,
      shiftId: ctx.shiftId,
      customerId: customerIds[i]!,
      total: c.debt,
      isDebt: true,
      status: 'confirmed',
      manualEntry: false,
      notes: `${TAG} venta fiada`,
      createdAt: ago(c.minAgo),
      createdBy: ctx.userId,
    }).run()
    tx.insert(debtEvents).values({
      id: uuidv4(),
      customerId: customerIds[i]!,
      saleId,
      storeId: ctx.storeId,
      eventType: 'created',
      amount: c.debt,
      dueDate,
      notes: null,
      shiftId: ctx.shiftId,
      createdAt: ago(c.minAgo),
      createdByName: ctx.userName,
      createdBy: ctx.userId,
    }).run()
  })

  const payments: Array<{ client: number; type: 'partial_payment' | 'paid'; amount: number; method: 'cash' | 'debit' | 'wallet'; notes: string | null; minAgo: number }> = [
    { client: 0, type: 'partial_payment', amount: 10_000, method: 'cash', notes: 'Dejó una parte', minAgo: 150 },
    { client: 1, type: 'partial_payment', amount: 20_000, method: 'debit', notes: null, minAgo: 120 },
    { client: 1, type: 'partial_payment', amount: 12_300, method: 'wallet', notes: null, minAgo: 70 },
    { client: 2, type: 'paid', amount: 9_800, method: 'cash', notes: 'Saldó la deuda', minAgo: 40 },
  ]
  for (const p of payments) {
    tx.insert(debtEvents).values({
      id: uuidv4(),
      customerId: customerIds[p.client]!,
      storeId: ctx.storeId,
      eventType: p.type,
      amount: -p.amount,
      notes: p.notes,
      paymentMethod: p.method,
      shiftId: ctx.shiftId,
      cashStoreId: ctx.storeId,
      createdAt: ago(p.minAgo),
      createdByName: ctx.userName,
      createdBy: ctx.userId,
    }).run()
  }
  return clients.length + payments.length
}

/** Señas: pedidos con plata dejada, en un solo medio de pago o combinada. */
function insertDeposits(tx: Tx, ctx: SampleCtx): number {
  const pickup = new Date(Date.now() + 2 * 24 * 60 * 60_000).toISOString().slice(0, 10)
  const rows: Array<{ name: string; items: string; payments: Array<{ method: 'cash' | 'debit' | 'wallet'; amount: number }>; minAgo: number }> = [
    { name: 'Marta Giménez', items: 'Asado 5 kg, chorizo 2 kg', payments: [{ method: 'cash', amount: 15_000 }], minAgo: 260 },
    { name: 'Club Atlético Barrio Norte', items: 'Costillar 12 kg, vacío 6 kg, chorizo 4 kg', payments: [{ method: 'cash', amount: 10_000 }, { method: 'wallet', amount: 15_000 }], minAgo: 160 },
    { name: 'Julián Paz', items: 'Lechón 1 unidad', payments: [{ method: 'debit', amount: 8_000 }], minAgo: 80 },
  ]
  for (const r of rows) {
    tx.insert(orders).values({
      id: uuidv4(),
      storeId: ctx.storeId,
      customerName: r.name,
      items: r.items,
      pickupDate: pickup,
      status: 'pending',
      notes: TAG,
      depositAmount: r.payments.reduce((sum, p) => sum + p.amount, 0),
      depositMethod: r.payments[0]!.method,
      depositPayments: JSON.stringify(r.payments),
      depositShiftId: ctx.shiftId,
      createdAt: ago(r.minAgo),
      createdBy: ctx.userId,
    }).run()
  }
  return rows.length
}

/** Busca un empleado por nombre; si no está, lo crea. El nombre es único en la tabla. */
function ensureEmployee(tx: Tx, ctx: SampleCtx, name: string): string {
  const found = tx.select({ id: employees.id }).from(employees).where(eq(employees.name, name)).get()
  if (found) return found.id
  const id = uuidv4()
  tx.insert(employees).values({
    id,
    name,
    weeklyWage: 180_000,
    kind: 'butcher',
    homeStoreId: ctx.storeId,
    active: true,
    createdAt: ago(60 * 24 * 60),
  }).run()
  return id
}

/** Vales: adelantos en efectivo, uno con productos y uno anulado. */
function insertVales(tx: Tx, ctx: SampleCtx, catalog: PricedProduct[]): number {
  const marcos = ensureEmployee(tx, ctx, 'Marcos Prueba')
  const lucia = ensureEmployee(tx, ctx, 'Lucía Prueba')
  const product = catalog[0]
  const items = product
    ? JSON.stringify([{
      productId: product.id,
      productName: product.name,
      unit: product.unit,
      quantity: 2,
      unitPrice: product.price,
      subtotal: product.price * 2,
    }])
    : null
  const itemsAmount = product ? product.price * 2 : 0

  const rows: Array<{ employeeId: string; amount: number; description: string | null; items: string | null; minAgo: number; cancelled?: boolean }> = [
    { employeeId: marcos, amount: 30_000, description: 'Adelanto', items: null, minAgo: 240 },
    { employeeId: lucia, amount: 20_000, description: 'Adelanto para el colectivo', items: null, minAgo: 200 },
    ...(items ? [{ employeeId: marcos, amount: itemsAmount, description: 'Se llevó carne', items, minAgo: 130 }] : []),
    { employeeId: lucia, amount: 15_000, description: 'Adelanto cargado por error', items: null, minAgo: 75, cancelled: true },
  ]
  for (const r of rows) {
    tx.insert(employeeVales).values({
      id: uuidv4(),
      employeeId: r.employeeId,
      shiftId: ctx.shiftId,
      amount: r.amount,
      description: r.description ? `${TAG} ${r.description}` : TAG,
      items: r.items,
      paidAt: ago(r.minAgo),
      recordedBy: ctx.userId,
      createdAt: ago(r.minAgo),
      cancelledAt: r.cancelled ? ago(r.minAgo - 3) : null,
      cancelledBy: r.cancelled ? ctx.userId : null,
    }).run()
  }
  return rows.length
}

/** Entregas parciales: plata que se llevó el dueño durante el turno; una anulada. */
function insertPartials(tx: Tx, ctx: SampleCtx): number {
  const rows: Array<{ amount: number; notes: string; minAgo: number; voided?: string }> = [
    { amount: 100_000, notes: 'Se la llevó el dueño', minAgo: 220 },
    { amount: 150_000, notes: 'Para el banco', minAgo: 120 },
    { amount: 50_000, notes: 'Entrega repetida', minAgo: 55, voided: 'Se cargó dos veces' },
  ]
  for (const r of rows) {
    tx.insert(shiftCashDeliveries).values({
      id: uuidv4(),
      shiftId: ctx.shiftId,
      storeId: ctx.storeId,
      amount: r.amount,
      notes: `${TAG} ${r.notes}`,
      createdBy: ctx.userId,
      createdByName: ctx.userName,
      createdAt: ago(r.minAgo),
      voidedAt: r.voided ? ago(r.minAgo - 2) : null,
      voidedByName: r.voided ? ctx.userName : null,
      voidedReason: r.voided ?? null,
    }).run()
  }
  return rows.length
}

/** Carga el turno de ejemplo completo en una sola transacción. */
export function seedShiftSample(db: Db, ctx: SampleCtx): ShiftSampleCounts {
  const catalog = loadPricedProducts(db, ctx.storeId, new Date().toISOString())
  let counts!: ShiftSampleCounts
  db.transaction(tx => {
    const salesCount = catalog.length > 0 ? insertSampleSales(tx, ctx, catalog, 8) : 0
    const { injects, sobre } = insertInjects(tx, ctx)
    counts = {
      sales: salesCount,
      expenses: insertExpenses(tx, ctx),
      injects,
      sobre,
      debts: insertDebts(tx, ctx),
      deposits: insertDeposits(tx, ctx),
      vales: insertVales(tx, ctx, catalog),
      partials: insertPartials(tx, ctx),
    }
  })
  return counts
}

export function registerDevShiftSampleHandler(): void {
  ipcMain.handle(IPC.DEV_SEED_SHIFT_SAMPLE, (): IpcResult<ShiftSampleCounts> => {
    const session = getActiveSession()
    if (!session) return { ok: false, error: 'No hay sesión activa.', code: 'NO_SESSION' }
    if (!session.shiftId) return { ok: false, error: 'No hay turno activo.', code: 'NO_SHIFT' }

    try {
      const counts = seedShiftSample(getDb(), {
        storeId: session.storeId,
        shiftId: session.shiftId,
        userId: session.userId,
        userName: session.displayName ?? 'Cajera de prueba',
      })
      log.info('[ipc:dev-seed-shift-sample] Turno de ejemplo cargado', counts)
      return { ok: true, data: counts }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log.error('[ipc:dev-seed-shift-sample] Error inesperado', message)
      return { ok: false, error: 'Error al cargar el turno de ejemplo.' }
    }
  })
}
