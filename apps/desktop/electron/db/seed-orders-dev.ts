/**
 * Seed de pedidos de prueba, solo para la base de dev.
 * Borra los pedidos del local de prueba y carga una tanda repartida en
 * fechas (hoy, mañana, pasado, el resto de la semana y la semana que viene)
 * para probar cómo los separa la pantalla de Pedidos.
 *
 * Uso:
 *   pnpm seed:orders:dev
 */

import Database from 'better-sqlite3'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import { runMigrations } from './migrate'
import { getDbPathForEnv } from './paths'

const APP_ENV = process.env['APP_ENV'] ?? 'dev'

if (APP_ENV !== 'dev') {
  console.error('[seed:orders] Este script es solo para la base de dev. Abortado.')
  process.exit(1)
}

const DB_PATH = getDbPathForEnv(APP_ENV)
const DEFAULT_STORE_ID = '00000000-0000-0000-0000-000000000001'
const SEED_USER_ID = 'dev-cashier-cajera1@dev.local'

interface OrderSeed {
  customerName: string
  phone?: string
  items: string
  timeSlot?: 'morning' | 'afternoon' | 'specific'
  pickupTime?: string
  priority?: boolean
  depositAmount?: number
  notes?: string
}

const ITEM_SETS = [
  'Asado · 2 kg, Chorizo · 1 kg',
  'Milanesa de nalga · 1.5 kg',
  'Pollo entero · 2 unid',
  'Vacío · 3 kg, Bife de chorizo · 1 kg',
  'Matambre · 1 kg',
  'Costillar · 4 kg',
  'Carne picada · 2 kg, Chorizo · 1 kg, Morcilla · 6 unid',
  'Bife angosto · 1 kg, Bife ancho · 1 kg',
  'Pechuga de pollo · 2 kg',
  'Entraña · 1 kg',
  'Cerdo bola de lomo · 2 kg, Chorizo cerdo · 1 kg',
  'Tira de asado · 3 kg',
]

const NAMES = [
  'María Gómez', 'Juan Pérez', 'Lucía Fernández', 'Carlos Rodríguez', 'Ana Martínez',
  'Pedro Sánchez', 'Rosa Díaz', 'Jorge López', 'Silvia Torres', 'Miguel Ruiz',
  'Laura Romero', 'Diego Alvarez', 'Patricia Flores', 'Raúl Benítez', 'Marta Suárez',
  'Hugo Acosta', 'Noelia Giménez', 'Fabián Castro', 'Estela Rojas', 'Walter Medina',
]

function pick<T>(arr: T[], i: number): T {
  return arr[i % arr.length]!
}

function ymdPlusDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

function buildOrdersForDay(dayOffset: number, count: number, startIndex: number): OrderSeed[] {
  const out: OrderSeed[] = []
  for (let i = 0; i < count; i++) {
    const n = startIndex + i
    const timeSlotPick = n % 3
    out.push({
      customerName: pick(NAMES, n),
      phone: n % 2 === 0 ? `11${String(4000000 + n * 137).slice(-7)}` : undefined,
      items: pick(ITEM_SETS, n + dayOffset),
      timeSlot: timeSlotPick === 0 ? 'morning' : timeSlotPick === 1 ? 'afternoon' : 'specific',
      pickupTime: timeSlotPick === 2 ? (n % 2 === 0 ? '10:30' : '17:00') : undefined,
      priority: n % 6 === 0,
      depositAmount: n % 3 === 0 ? 2000 + n * 500 : 0,
    })
  }
  return out
}

// hoy, mañana, pasado, dos días más esta semana, y uno para la semana siguiente
const PLAN: Array<{ dayOffset: number; count: number }> = [
  { dayOffset: 0, count: 4 },
  { dayOffset: 1, count: 5 },
  { dayOffset: 2, count: 3 },
  { dayOffset: 4, count: 4 },
  { dayOffset: 8, count: 3 },
]

async function main() {
  console.log('[seed:orders] Preparando DB dev en:', DB_PATH)

  const migrate = await runMigrations(DB_PATH, path.resolve(process.cwd(), 'drizzle'))
  if (!migrate.ok) {
    console.error('[seed:orders] Error al preparar la DB:', migrate.error)
    process.exit(1)
  }

  const db = new Database(DB_PATH)

  const store = db.prepare('SELECT id FROM stores WHERE id = ?').get(DEFAULT_STORE_ID)
  if (!store) {
    console.error('[seed:orders] No se encontró el local de prueba. Correr primero: pnpm seed:dev')
    process.exit(1)
  }
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(SEED_USER_ID)
  if (!user) {
    console.error('[seed:orders] No se encontró el usuario de prueba. Correr primero: pnpm seed:dev')
    process.exit(1)
  }

  const deleted = db.prepare('DELETE FROM orders WHERE store_id = ?').run(DEFAULT_STORE_ID)
  console.log(`[seed:orders] ${deleted.changes} pedidos de prueba anteriores borrados`)

  const now = new Date().toISOString()
  const insert = db.prepare(`
    INSERT INTO orders (
      id, store_id, customer_name, phone, items, pickup_date, time_slot, pickup_time,
      priority, status, notes, deposit_amount, created_at, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
  `)

  let total = 0
  let runningIndex = 0
  for (const { dayOffset, count } of PLAN) {
    const pickupDate = ymdPlusDays(dayOffset)
    const dayOrders = buildOrdersForDay(dayOffset, count, runningIndex)
    runningIndex += count
    for (const o of dayOrders) {
      insert.run(
        uuidv4(), DEFAULT_STORE_ID, o.customerName, o.phone ?? null, o.items, pickupDate,
        o.timeSlot ?? null, o.pickupTime ?? null, o.priority ? 1 : 0, o.notes ?? null,
        o.depositAmount ?? 0, now, SEED_USER_ID,
      )
      total++
    }
    console.log(`[seed:orders] ${dayOrders.length} pedidos para ${pickupDate} (día +${dayOffset})`)
  }

  db.close()
  console.log(`\n[seed:orders] ✓ ${total} pedidos de prueba cargados.`)
}

main().catch(err => {
  console.error('[seed:orders] Error inesperado:', err)
  process.exit(1)
})
