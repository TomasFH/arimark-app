import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { createInMemoryDb } from './helpers/inMemoryDb'
import { sql } from 'drizzle-orm'
import {
  stores,
  users,
  shifts,
  expenses,
  providerDebtEvents,
  merchandiseIntakes,
  merchandiseIntakeLines,
  providers,
  providerPurchasePrices,
  products,
} from '../schema'

describe('migrations', () => {
  it('aplica todas las migraciones sin error', async () => {
    await expect(createInMemoryDb()).resolves.toBeDefined()
  })

  it('crea todas las tablas esperadas', async () => {
    const { sqlite } = await createInMemoryDb()

    const tables = sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != '__drizzle_migrations'")
      .all() as { name: string }[]

    const tableNames = tables.map(t => t.name)

    const expected = [
      'stores',
      'users',
      'admin_devices',
      'products',
      'store_products',
      'product_prices',
      'customers',
      'customer_prices',
      'shifts',
      'sales',
      'sale_items',
      'sale_payments',
      'scale_tickets',
      'debt_events',
      'providers',
      'expenses',
      'bill_denominations',
      'stock_entries',
      'orders',
      'employees',
      'employee_vales',
      'attendance',
      'salary_payments',
      'stock_counts',
      'stock_count_items',
      'catalog_audit_events',
      'cash_discount_audits',
      'cebo_entries',
      'merchandise_intakes',
      'merchandise_intake_rubros',
      'merchandise_intake_lines',
      'merch_week_pulls',
      'summary_week_pulls',
      'summary_shift_cache',
      'summary_expense_cache',
      'provider_purchase_prices',
      'store_transfers',
    ]

    for (const table of expected) {
      expect(tableNames, `Tabla "${table}" debe existir`).toContain(table)
    }
  })

  it('activa foreign_keys', async () => {
    const { sqlite } = await createInMemoryDb()
    const result = sqlite.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }
    expect(result.foreign_keys).toBe(1)
  })

  it('tiene el índice idx_sales_store', async () => {
    const { db } = await createInMemoryDb()
    const indexes = db.all(
      sql`SELECT name FROM sqlite_master WHERE type='index' AND name='idx_sales_store'`
    )
    expect(indexes.length).toBe(1)
  })

    it('tiene products.updated_at (migración 0025)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(products)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('updated_at')
    })

    it('tiene notes en provider_debt_events (migración 0028)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(provider_debt_events)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('notes')
    })

    it('tiene notes y vales_snapshot en salary_payments (migración 0029)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(salary_payments)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('notes')
      expect(cols.map(c => c.name)).toContain('vales_snapshot')
    })

    it('tiene kind en employees (migración 0030)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(employees)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('kind')
    })

    it('tiene status y updated_at en stock_counts (migración 0031)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(stock_counts)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('status')
      expect(cols.map(c => c.name)).toContain('updated_at')
    })

    it('tiene original_items y last_edited_by en stock_counts (migración 0032)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(stock_counts)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('original_items')
      expect(cols.map(c => c.name)).toContain('last_edited_by')
      expect(cols.map(c => c.name)).toContain('last_edited_at')
    })

    it('tiene kind en expenses (migración 0033)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(expenses)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('kind')
    })

    it('tiene columnas de catalog_audit_events (migración 0035)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(catalog_audit_events)').all() as { name: string }[]
      const names = cols.map(c => c.name)
      expect(names).toEqual(expect.arrayContaining([
        'id',
        'product_id',
        'store_id',
        'action',
        'actor_user_id',
        'summary',
        'created_at',
      ]))
    })

    it('tiene home_store_id en employees y store_id en attendance (migración 0034)', async () => {
      const { sqlite } = await createInMemoryDb()
      const empCols = sqlite.prepare('PRAGMA table_info(employees)').all() as { name: string }[]
      const attCols = sqlite.prepare('PRAGMA table_info(attendance)').all() as { name: string }[]
      expect(empCols.map(c => c.name)).toContain('home_store_id')
      expect(attCols.map(c => c.name)).toContain('store_id')
    })

    it('tiene ready_at/ready_by/budget_items en orders (migración 0036)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(orders)').all() as { name: string }[]
      const names = cols.map(c => c.name)
      expect(names).toContain('ready_at')
      expect(names).toContain('ready_by')
      expect(names).toContain('ready_by_name')
      expect(names).toContain('budget_items')
    })

    it('tiene firebase_uid en employees (migración 0037)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(employees)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('firebase_uid')
    })

    it('tiene hours_schedule en stores (migración 0038)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(stores)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('hours_schedule')
    })

    it('tiene inject_reason en expenses (migración 0039)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(expenses)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('inject_reason')
    })

    it('tiene descuento efectivo en stores/sales y tabla de auditoría (migración 0040)', async () => {
      const { sqlite } = await createInMemoryDb()
      const storeCols = sqlite.prepare('PRAGMA table_info(stores)').all() as { name: string }[]
      const saleCols = sqlite.prepare('PRAGMA table_info(sales)').all() as { name: string }[]
      const auditCols = sqlite.prepare('PRAGMA table_info(cash_discount_audits)').all() as { name: string }[]
      expect(storeCols.map(c => c.name)).toEqual(expect.arrayContaining([
        'cash_discount_min_amount',
        'cash_discount_percent',
      ]))
      expect(saleCols.map(c => c.name)).toEqual(expect.arrayContaining([
        'discount_amount',
        'discount_percent',
      ]))
      expect(auditCols.map(c => c.name)).toEqual(expect.arrayContaining([
        'id',
        'store_id',
        'actor_user_id',
        'actor_name',
        'created_at',
        'previous_min_amount',
        'previous_percent',
        'next_min_amount',
        'next_percent',
      ]))
    })

    it('tiene cebo_entries (migración 0041) y sale_id (migración 0048)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(cebo_entries)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toEqual(expect.arrayContaining([
        'id',
        'store_id',
        'shift_id',
        'quantity_kg',
        'notes',
        'created_by',
        'created_at',
        'updated_by',
        'updated_at',
        'synced_at',
        'sale_id',
        'bones_kg',
      ]))
    })

    it('tiene merchandise_intakes (migración 0044)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(merchandise_intakes)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toEqual(expect.arrayContaining([
        'id',
        'store_id',
        'shift_id',
        'notes',
        'payment_kind',
        'paid_amount',
        'debt_amount',
        'provider_id',
        'provider_name',
        'expense_id',
        'created_by',
        'created_at',
        'updated_by',
        'updated_at',
        'synced_at',
      ]))
      expect(cols.map(c => c.name)).not.toContain('category')
    })

    it('tiene handover de caja en shifts y kind en bill_denominations (migración 0042)', async () => {
      const { sqlite } = await createInMemoryDb()
      const shiftCols = sqlite.prepare('PRAGMA table_info(shifts)').all() as { name: string }[]
      const billCols = sqlite.prepare('PRAGMA table_info(bill_denominations)').all() as { name: string }[]
      expect(shiftCols.map(c => c.name)).toEqual(expect.arrayContaining([
        'opening_counted',
        'closing_counted',
        'handover_from_shift_id',
        'handover_from_cashier_name',
        'handover_from_closed_at',
      ]))
      expect(billCols.map(c => c.name)).toContain('kind')
      const indexes = sqlite.prepare(
        "SELECT name FROM sqlite_master WHERE type='index' AND name='idx_bill_denoms_shift_kind'",
      ).all() as { name: string }[]
      expect(indexes.length).toBe(1)
    })

    it('tiene rubros y líneas de mercadería (migración 0045)', async () => {
      const { sqlite } = await createInMemoryDb()
      const headerCols = sqlite.prepare('PRAGMA table_info(merchandise_intakes)').all() as { name: string }[]
      const names = headerCols.map(c => c.name)
      expect(names).not.toContain('category')
      expect(names).not.toContain('unit')
      expect(names).not.toContain('quantity')
      expect(names).toEqual(expect.arrayContaining(['payment_kind', 'created_at', 'store_id']))
      const rubros = sqlite.prepare('SELECT COUNT(*) AS n FROM merchandise_intake_rubros').get() as { n: number }
      expect(rubros.n).toBeGreaterThanOrEqual(12)
      const lineCols = sqlite.prepare('PRAGMA table_info(merchandise_intake_lines)').all() as { name: string }[]
      expect(lineCols.map(c => c.name)).toEqual(expect.arrayContaining([
        'intake_id', 'rubro_id', 'net_kg', 'unit_count', 'kg_per_unit', 'weights_json',
      ]))
    })

    it('tiene visita de mercadería y último costo (migración 0046)', async () => {
      const { sqlite } = await createInMemoryDb()
      const productCols = sqlite.prepare('PRAGMA table_info(products)').all() as { name: string }[]
      expect(productCols.map(c => c.name)).toEqual(expect.arrayContaining([
        'purchase_pack_label',
        'purchase_pack_contents',
      ]))
      const headerCols = sqlite.prepare('PRAGMA table_info(merchandise_intakes)').all() as { name: string }[]
      expect(headerCols.map(c => c.name)).toEqual(expect.arrayContaining(['status', 'draft_json']))
      const lineCols = sqlite.prepare('PRAGMA table_info(merchandise_intake_lines)').all() as { name: string }[]
      expect(lineCols.map(c => c.name)).toEqual(expect.arrayContaining([
        'product_id', 'name_key', 'cost_unit', 'unit_cost', 'cost_total', 'pack_count',
      ]))
      const priceCols = sqlite.prepare('PRAGMA table_info(provider_purchase_prices)').all() as { name: string }[]
      expect(priceCols.map(c => c.name)).toEqual(expect.arrayContaining([
        'provider_id', 'product_key', 'unit_cost',
      ]))
    })

    it('tiene discount_exception en sales (migración 0049)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(sales)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('discount_exception')
    })

    it('tiene intake_kind en providers (migración 0047)', async () => {
      const { sqlite } = await createInMemoryDb()
      const cols = sqlite.prepare('PRAGMA table_info(providers)').all() as { name: string }[]
      expect(cols.map(c => c.name)).toContain('intake_kind')
    })

  it('suma la deuda vieja pagada al gasto y no toca pay-from-shift (migración 0050)', async () => {
    const { db, sqlite } = await createInMemoryDb()
    const now = '2026-10-11T12:00:00.000Z'
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({ id: 'user-001', name: 'Cajera', storeId: 'store-001', createdAt: now }).run()
    db.insert(shifts).values({
      id: 'shift-001',
      storeId: 'store-001',
      userId: 'user-001',
      shiftType: 'morning',
      startedAt: now,
      openingCash: 10_040_001,
      source: 'desktop',
    }).run()

    db.insert(expenses).values([
      {
        id: 'exp-visit',
        storeId: 'store-001',
        shiftId: 'shift-001',
        amount: 100_000,
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'exp-pay-shift',
        storeId: 'store-001',
        shiftId: 'shift-001',
        amount: 350_000,
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: '2026-02-01T00:00:00.000Z',
      },
      {
        id: 'exp-intake',
        storeId: 'store-001',
        shiftId: 'shift-001',
        amount: 5_000,
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: '2026-03-01T00:00:00.000Z',
      },
      {
        id: 'exp-with-debt',
        storeId: 'store-001',
        shiftId: 'shift-001',
        amount: 20_000,
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: '2026-04-01T00:00:00.000Z',
      },
      {
        id: 'exp-plain',
        storeId: 'store-001',
        shiftId: 'shift-001',
        amount: 1_000,
        createdAt: now,
        createdBy: 'user-001',
        syncedAt: '2026-05-01T00:00:00.000Z',
      },
    ]).run()

    db.insert(providerDebtEvents).values([
      {
        id: 'pay-visit',
        storeId: 'store-001',
        provider: 'Guido',
        type: 'payment',
        amount: 2_634_642,
        expenseId: 'exp-visit',
        shiftId: 'shift-001',
        createdAt: now,
        createdBy: 'user-001',
      },
      {
        id: 'pay-shift-a',
        storeId: 'store-001',
        provider: 'Guido',
        type: 'payment',
        amount: 50_000,
        expenseId: 'exp-pay-shift',
        shiftId: 'shift-001',
        createdAt: now,
        createdBy: 'user-001',
      },
      {
        id: 'pay-shift-b',
        storeId: 'store-001',
        provider: 'Guido',
        type: 'payment',
        amount: 300_000,
        expenseId: 'exp-pay-shift',
        shiftId: 'shift-001',
        createdAt: now,
        createdBy: 'user-001',
      },
      {
        id: 'pay-intake',
        storeId: 'store-001',
        provider: 'Guido',
        type: 'payment',
        amount: 5_000,
        expenseId: 'exp-intake',
        shiftId: 'shift-001',
        createdAt: now,
        createdBy: 'user-001',
      },
      {
        id: 'debt-with',
        storeId: 'store-001',
        provider: 'Guido',
        type: 'debt',
        amount: 5_000,
        expenseId: 'exp-with-debt',
        shiftId: 'shift-001',
        createdAt: now,
        createdBy: 'user-001',
      },
      {
        id: 'pay-with-debt',
        storeId: 'store-001',
        provider: 'Guido',
        type: 'payment',
        amount: 20_000,
        expenseId: 'exp-with-debt',
        shiftId: 'shift-001',
        createdAt: now,
        createdBy: 'user-001',
      },
    ]).run()

    db.insert(merchandiseIntakes).values({
      id: 'intake-1',
      storeId: 'store-001',
      shiftId: 'shift-001',
      paymentKind: 'paid_now',
      paidAmount: 5_000,
      debtAmount: 0,
      expenseId: 'exp-intake',
      status: 'confirmed',
      createdBy: 'user-001',
      createdAt: now,
    }).run()

    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/0050_expense_old_debt_cash.sql'),
      'utf8',
    )
    sqlite.exec(migrationSql)

    const rows = sqlite.prepare(
      'SELECT id, amount, synced_at AS syncedAt FROM expenses ORDER BY id',
    ).all() as Array<{ id: string; amount: number; syncedAt: string | null }>
    const byId = new Map(rows.map(row => [row.id, row]))

    expect(byId.get('exp-visit')).toMatchObject({ amount: 2_734_642, syncedAt: null })
    expect(byId.get('exp-pay-shift')).toMatchObject({
      amount: 350_000,
      syncedAt: '2026-02-01T00:00:00.000Z',
    })
    expect(byId.get('exp-intake')).toMatchObject({ amount: 10_000, syncedAt: null })
    expect(byId.get('exp-with-debt')).toMatchObject({ amount: 40_000, syncedAt: null })
    expect(byId.get('exp-plain')).toMatchObject({
      amount: 1_000,
      syncedAt: '2026-05-01T00:00:00.000Z',
    })
  })

  it('pasa unit_cost de compra a REAL sin reescalar (migración 0051)', async () => {
    const { db, sqlite } = await createInMemoryDb()
    const now = '2026-10-11T12:00:00.000Z'
    db.insert(stores).values({ id: 'store-001', name: 'Local 1', createdAt: now }).run()
    db.insert(users).values({ id: 'user-001', name: 'Cajera', storeId: 'store-001', createdAt: now }).run()
    db.insert(shifts).values({
      id: 'shift-001',
      storeId: 'store-001',
      userId: 'user-001',
      shiftType: 'morning',
      startedAt: now,
      openingCash: 0,
      source: 'desktop',
    }).run()
    db.insert(merchandiseIntakes).values({
      id: 'intake-1',
      storeId: 'store-001',
      shiftId: 'shift-001',
      paymentKind: 'paid_now',
      paidAmount: 9_000,
      debtAmount: 0,
      status: 'confirmed',
      createdBy: 'user-001',
      createdAt: now,
    }).run()
    db.insert(merchandiseIntakeLines).values({
      id: 'line-1',
      intakeId: 'intake-1',
      rubroId: 'rubro_bondiola',
      rubroName: 'Bondiola',
      template: 'weight',
      sortOrder: 0,
      count: 1,
      hasIce: false,
      unitCost: 9000,
      costTotal: 9000,
    }).run()
    db.insert(providers).values({
      id: 'prov-1',
      name: 'Oso',
      nameKey: 'oso',
      createdAt: now,
      createdBy: 'user-001',
    }).run()
    db.insert(providerPurchasePrices).values({
      providerId: 'prov-1',
      productKey: 'p:bondiola',
      name: 'Bondiola',
      costUnit: 'kg',
      unitCost: 4800.5,
      updatedAt: now,
    }).run()

    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/0051_purchase_unit_cost_cents.sql'),
      'utf8',
    ).replaceAll('--> statement-breakpoint', '')
    expect(migrationSql).not.toMatch(/unit_cost\s*[*\/]\s*100/)
    sqlite.exec(migrationSql)

    const lineCols = sqlite.prepare('PRAGMA table_info(merchandise_intake_lines)').all() as Array<{ name: string; type: string }>
    expect(lineCols.find(c => c.name === 'unit_cost')?.type.toUpperCase()).toBe('REAL')
    expect(lineCols.find(c => c.name === 'cost_total')?.type.toUpperCase()).toBe('INTEGER')
    const priceCols = sqlite.prepare('PRAGMA table_info(provider_purchase_prices)').all() as Array<{ name: string; type: string }>
    expect(priceCols.find(c => c.name === 'unit_cost')?.type.toUpperCase()).toBe('REAL')
    const intakeCols = sqlite.prepare('PRAGMA table_info(merchandise_intakes)').all() as Array<{ name: string; type: string }>
    expect(intakeCols.find(c => c.name === 'paid_amount')?.type.toUpperCase()).toBe('INTEGER')
    expect(intakeCols.find(c => c.name === 'debt_amount')?.type.toUpperCase()).toBe('INTEGER')

    const line = sqlite.prepare('SELECT unit_cost AS unitCost, cost_total AS costTotal FROM merchandise_intake_lines').get() as {
      unitCost: number
      costTotal: number
    }
    expect(line.unitCost).toBe(9000)
    expect(line.costTotal).toBe(9000)
    const price = sqlite.prepare('SELECT unit_cost AS unitCost FROM provider_purchase_prices').get() as { unitCost: number }
    expect(price.unitCost).toBe(4800.5)
    const intake = sqlite.prepare('SELECT paid_amount AS paidAmount FROM merchandise_intakes').get() as { paidAmount: number }
    expect(intake.paidAmount).toBe(9000)
  })

  it('agrega forma de compra e idempotencia (migración 0052)', async () => {
    const { sqlite } = await createInMemoryDb()
    const priceCols = sqlite.prepare('PRAGMA table_info(provider_purchase_prices)').all() as { name: string }[]
    const lineCols = sqlite.prepare('PRAGMA table_info(merchandise_intake_lines)').all() as { name: string }[]
    const intakeCols = sqlite.prepare('PRAGMA table_info(merchandise_intakes)').all() as { name: string }[]
    expect(priceCols.map(c => c.name)).toEqual(expect.arrayContaining(['pack_contents', 'weigh_mode']))
    expect(lineCols.map(c => c.name)).toEqual(expect.arrayContaining(['weigh_mode', 'money_role', 'not_for_sale']))
    expect(intakeCols.map(c => c.name)).toEqual(expect.arrayContaining(['client_request_id', 'payment_channel']))
  })

  it('agrega el peso de referencia por unidad (migración 0053)', async () => {
    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(product_piece_weights)').all() as { name: string }[]
    expect(cols.map(c => c.name)).toEqual(expect.arrayContaining(['product_id', 'kg_per_unit', 'updated_at']))
  })

  it('agrega el concepto recordado de insumos (migración 0054)', async () => {
    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(providers)').all() as { name: string }[]
    expect(cols.map(c => c.name)).toContain('supply_concept')
  })

  it('enlaza ofertas al corte suelto por PLU (migración 0055)', async () => {
    const { db, sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(products)').all() as { name: string }[]
    expect(cols.map(c => c.name)).toContain('base_product_id')

    const now = '2026-01-01T00:00:00.000Z'
    const row = (id: string, name: string, plu: number, category: 'beef_cut' | 'pork' = 'beef_cut') => ({
      id,
      name,
      category,
      unit: 'kg' as const,
      pluNumber: plu,
      active: true,
      createdAt: now,
    })
    db.insert(products).values([
      row('asado', 'Asado', 1),
      row('pack', 'Asado x2kg', 301),
      row('vacio', 'Vacío', 4),
      row('vacio-pack', 'Vacío x2kg', 303),
      row('vacio-pieza', 'Vacío pieza entera', 401),
      row('bondiola', 'Bondiola', 154, 'pork'),
      row('bondiola-u', 'Bondiola c/3 u. $/kg', 341, 'pork'),
      row('bondiola-x2', 'Bondiola x2kg', 342, 'pork'),
      row('puchero', 'Falda puchero x2kg', 313),
      row('bola', 'Bola/cuadrada pieza', 406),
      row('rinonada', 'Riñonada', 24),
      row('tapa-pack', 'Tapa de asado x2kg', 302),
    ]).run()

    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/0055_product_base_product.sql'),
      'utf8',
    )
    const updateSql = migrationSql.split('--> statement-breakpoint')[1]?.trim()
    expect(updateSql).toMatch(/^WITH links/)
    sqlite.exec(updateSql!)
    sqlite.exec(updateSql!)

    const linked = (id: string) => sqlite.prepare(
      'SELECT base_product_id AS base FROM products WHERE id = ?',
    ).get(id) as { base: string | null }

    expect(linked('pack').base).toBe('asado')
    expect(linked('vacio-pack').base).toBe('vacio')
    expect(linked('vacio-pieza').base).toBe('vacio')
    expect(linked('bondiola-u').base).toBe('bondiola')
    expect(linked('bondiola-x2').base).toBe('bondiola')
    expect(linked('asado').base).toBeNull()
    expect(linked('vacio').base).toBeNull()
    expect(linked('bondiola').base).toBeNull()
    expect(linked('puchero').base).toBeNull()
    expect(linked('bola').base).toBeNull()
    expect(linked('rinonada').base).toBeNull()
    expect(linked('tapa-pack').base).toBeNull()
  })

  it('guarda la marca de semana bajada (migración 0056)', async () => {
    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(merch_week_pulls)').all() as { name: string }[]
    expect(cols.map(c => c.name)).toEqual(['store_id', 'week_start_iso', 'pulled_at'])
  })

  it('guarda las semanas de resumen ya bajadas (migración 0058)', async () => {
    const { sqlite } = await createInMemoryDb()
    const pulls = sqlite.prepare('PRAGMA table_info(summary_week_pulls)').all() as { name: string }[]
    expect(pulls.map(c => c.name)).toEqual(['store_id', 'week_start_iso', 'pulled_at'])
    const cache = sqlite.prepare('PRAGMA table_info(summary_shift_cache)').all() as { name: string }[]
    expect(cache.map(c => c.name)).toContain('debt_total')
    expect(cache.map(c => c.name)).toContain('money_snapshotted_at')
  })

  it('deja vacío el gasto a proveedores en una copia con turnos viejos (migración 0062)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0061_shift_sold_hours')
    const current = journal.entries.find(entry => entry.tag === '0062_shift_provider_expense')
    expect(previous?.when).toBe(1795062321949)
    expect(current?.when).toBeGreaterThan(1795062321949)

    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/0062_shift_provider_expense.sql'),
      'utf8',
    )
    expect(migrationSql.toLowerCase()).not.toContain('default')
    expect(migrationSql.toLowerCase()).not.toContain('not null')

    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({
      locateFile: (file: string) => path.resolve(sqlJsDir, file),
    })
    const original = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    for (const entry of journal.entries) {
      if (entry.tag === '0062_shift_provider_expense') break
      const sqlText = fs.readFileSync(path.join(folder, `${entry.tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) original.run(trimmed)
      }
    }
    original.run('PRAGMA foreign_keys = OFF')
    original.run(`INSERT INTO shifts (
      id, store_id, user_id, shift_type, started_at, opening_cash, source
    ) VALUES ('shift-viejo', 'store-1', 'user-1', 'morning', '2026-10-01T12:00:00.000Z', 0, 'desktop')`)

    const copy = new SQL.Database(original.export())
    for (const statement of migrationSql.split('--> statement-breakpoint')) {
      const trimmed = statement.trim()
      if (trimmed) copy.run(trimmed)
    }

    const before = original.exec('PRAGMA table_info(shifts)')[0]?.values.map(row => String(row[1])) ?? []
    expect(before).not.toContain('provider_expense_total')

    const info = copy.exec('PRAGMA table_info(shifts)')[0]
    const names = info?.columns ?? []
    const providerCol = info?.values.find(row => row[names.indexOf('name')] === 'provider_expense_total')
    expect(providerCol).toBeTruthy()
    const notNullIndex = names.indexOf('notnull')
    const defaultIndex = names.indexOf('dflt_value')
    expect(providerCol?.[notNullIndex]).toBe(0)
    expect(providerCol?.[defaultIndex] ?? null).toBeNull()

    const stored = copy.exec(`SELECT provider_expense_total FROM shifts WHERE id = 'shift-viejo'`)
    expect(stored[0]?.values[0]?.[0] ?? null).toBeNull()
    original.close()
    copy.close()

    const { sqlite } = await createInMemoryDb()
    for (const table of ['shifts', 'summary_shift_cache']) {
      const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
        name: string
        notnull: number
        dflt_value: string | null
      }[]
      const column = cols.find(col => col.name === 'provider_expense_total')
      expect(column, table).toMatchObject({ notnull: 0, dflt_value: null })
    }
  })

  it('guarda las horas vendidas en la ficha (migración 0061)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0060_summary_expense_cache')
    const current = journal.entries.find(entry => entry.tag === '0061_shift_sold_hours')
    expect(previous?.when).toBe(1794993468431)
    expect(current?.when).toBeGreaterThan(1794993468431)

    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/0061_shift_sold_hours.sql'),
      'utf8',
    )
    expect(migrationSql).toContain('ALTER TABLE `shifts` ADD `sold_hours_json` text;')
    expect(migrationSql).toContain('ALTER TABLE `summary_shift_cache` ADD `sold_hours_json` text;')
    expect(migrationSql.toLowerCase()).not.toContain('default')
    expect(migrationSql.toLowerCase()).not.toContain('not null')

    const { sqlite } = await createInMemoryDb()
    for (const table of ['shifts', 'summary_shift_cache']) {
      const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
        name: string
        type: string
        notnull: number
        dflt_value: string | null
      }[]
      const column = cols.find(col => col.name === 'sold_hours_json')
      expect(column?.type.toLowerCase(), table).toBe('text')
      expect(column, table).toMatchObject({ notnull: 0, dflt_value: null })
    }
  })

  it('guarda el detalle de gastos de una semana cerrada (migración 0060)', async () => {
    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(summary_expense_cache)').all() as { name: string }[]
    expect(cols.map(c => c.name)).toEqual([
      'shift_id',
      'store_id',
      'week_start_iso',
      'lines_json',
      'pulled_at',
    ])
  })

  it('guarda quedó, quién cerró y la plata del turno (migración 0057)', async () => {
    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(shifts)').all() as { name: string }[]
    const names = cols.map(c => c.name)
    for (const column of [
      'cash_left',
      'closed_by_user_id',
      'closed_by_name',
      'opened_locally',
      'sold_total',
      'cash_total',
      'card_wallet_total',
      'debt_total',
      'expense_total',
      'contribution_total',
      'wallet_cash_total',
      'money_snapshotted_at',
    ]) {
      expect(names, column).toContain(column)
    }
  })

  it('tiene el índice idx_debt_events_customer', async () => {
    const { db } = await createInMemoryDb()
    const indexes = db.all(
      sql`SELECT name FROM sqlite_master WHERE type='index' AND name='idx_debt_events_customer'`
    )
    expect(indexes.length).toBe(1)
  })

  it('agrega transferencias en una copia sin tocar gastos, deuda ni ingresos (migración 0063)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0062_shift_provider_expense')
    const current = journal.entries.find(entry => entry.tag === '0063_store_transfers')
    expect(previous?.when).toBe(1795126557193)
    expect(current?.when).toBeGreaterThan(1795126557193)

    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({
      locateFile: (file: string) => path.resolve(sqlJsDir, file),
    })
    const original = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    for (const entry of journal.entries) {
      if (entry.tag === '0063_store_transfers') break
      const sqlText = fs.readFileSync(path.join(folder, `${entry.tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) original.run(trimmed)
      }
    }
    original.run('PRAGMA foreign_keys = OFF')
    original.run(`INSERT INTO stores (id, name, created_at) VALUES ('store-1', 'Norte', '2026-01-01T00:00:00.000Z')`)
    original.run(`INSERT INTO users (id, name, created_at) VALUES ('user-1', 'Ana', '2026-01-01T00:00:00.000Z')`)
    original.run(`INSERT INTO shifts (
      id, store_id, user_id, shift_type, started_at, opening_cash, source
    ) VALUES ('shift-viejo', 'store-1', 'user-1', 'morning', '2026-10-01T12:00:00.000Z', 0, 'desktop')`)
    original.run(`INSERT INTO expenses (
      id, store_id, shift_id, amount, created_at, created_by
    ) VALUES ('exp-viejo', 'store-1', 'shift-viejo', 100, '2026-10-01T12:00:00.000Z', 'user-1')`)
    original.run(`INSERT INTO customers (
      id, store_id, name, created_at, created_by
    ) VALUES ('cust-viejo', 'store-1', 'Cliente', '2026-10-01T12:00:00.000Z', 'user-1')`)
    original.run(`INSERT INTO debt_events (
      id, customer_id, store_id, event_type, amount, created_at, created_by
    ) VALUES ('deuda-vieja', 'cust-viejo', 'store-1', 'created', 500, '2026-10-01T12:00:00.000Z', 'user-1')`)
    original.run(`INSERT INTO merchandise_intakes (
      id, store_id, shift_id, payment_kind, created_by, created_at
    ) VALUES ('ing-viejo', 'store-1', 'shift-viejo', 'none', 'user-1', '2026-10-01T12:00:00.000Z')`)

    const copy = new SQL.Database(original.export())
    const migrationSql = fs.readFileSync(path.join(folder, '0063_store_transfers.sql'), 'utf8')
    for (const statement of migrationSql.split('--> statement-breakpoint')) {
      const trimmed = statement.trim()
      if (trimmed) copy.run(trimmed)
    }

    const before = original.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='store_transfers'")
    expect(before.length).toBe(0)

    const table = copy.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='store_transfers'")
    expect(table.length).toBe(1)
    expect(copy.exec('SELECT COUNT(*) FROM store_transfers')[0]?.values[0]?.[0]).toBe(0)
    expect(copy.exec(`SELECT amount FROM expenses WHERE id = 'exp-viejo'`)[0]?.values[0]?.[0]).toBe(100)
    expect(copy.exec(`SELECT amount FROM debt_events WHERE id = 'deuda-vieja'`)[0]?.values[0]?.[0]).toBe(500)
    expect(copy.exec(`SELECT payment_kind FROM merchandise_intakes WHERE id = 'ing-viejo'`)[0]?.values[0]?.[0]).toBe('none')
    original.close()
    copy.close()
  })

  it('conserva el expenseId del pago aunque el gasto no esté (migración 0064)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0063_store_transfers')
    const current = journal.entries.find(entry => entry.tag === '0064_provider_debt_expense_id')
    expect(previous?.when).toBe(1795155911175)
    expect(current?.when).toBeGreaterThan(1795155911175)

    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({
      locateFile: (file: string) => path.resolve(sqlJsDir, file),
    })
    const original = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    for (const entry of journal.entries) {
      if (entry.tag === '0064_provider_debt_expense_id') break
      const sqlText = fs.readFileSync(path.join(folder, `${entry.tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) original.run(trimmed)
      }
    }
    original.run('PRAGMA foreign_keys = OFF')
    original.run(`INSERT INTO stores (id, name, created_at) VALUES ('store-1', 'Norte', '2026-01-01T00:00:00.000Z')`)
    original.run(`INSERT INTO users (id, name, created_at) VALUES ('user-1', 'Ana', '2026-01-01T00:00:00.000Z')`)
    original.run(`INSERT INTO shifts (
      id, store_id, user_id, shift_type, started_at, opening_cash, source
    ) VALUES ('shift-viejo', 'store-1', 'user-1', 'morning', '2026-10-01T12:00:00.000Z', 0, 'desktop')`)
    original.run(`INSERT INTO expenses (
      id, store_id, shift_id, amount, created_at, created_by
    ) VALUES ('exp-viejo', 'store-1', 'shift-viejo', 25000, '2026-10-01T12:00:00.000Z', 'user-1')`)
    original.run(`INSERT INTO provider_debt_events (
      id, store_id, provider, type, amount, expense_id, shift_id, created_at, created_by, notes
    ) VALUES (
      'pago-viejo', 'store-1', 'Oso', 'payment', 25000, 'exp-viejo', 'shift-viejo',
      '2026-10-01T12:00:00.000Z', 'user-1', 'deuda anterior'
    )`)

    const copy = new SQL.Database(original.export())
    const migrationSql = fs.readFileSync(path.join(folder, '0064_provider_debt_expense_id.sql'), 'utf8')
    for (const statement of migrationSql.split('--> statement-breakpoint')) {
      const trimmed = statement.trim()
      if (trimmed) copy.run(trimmed)
    }

    expect(copy.exec(`SELECT expense_id, notes FROM provider_debt_events WHERE id = 'pago-viejo'`)[0]?.values[0])
      .toEqual(['exp-viejo', 'deuda anterior'])
    const fks = copy.exec('PRAGMA foreign_key_list(provider_debt_events)')[0]?.values ?? []
    const tables = fks.map(row => String(row[2]))
    expect(tables).not.toContain('expenses')

    copy.run('PRAGMA foreign_keys = ON')
    copy.run(`INSERT INTO provider_debt_events (
      id, store_id, provider, type, amount, expense_id, shift_id, created_at, created_by
    ) VALUES (
      'pago-sin-gasto', 'store-1', 'Oso', 'payment', 10000, 'gasto-que-no-esta', 'shift-viejo',
      '2026-10-01T13:00:00.000Z', 'user-1'
    )`)
    expect(copy.exec(`SELECT expense_id FROM provider_debt_events WHERE id = 'pago-sin-gasto'`)[0]?.values[0]?.[0])
      .toBe('gasto-que-no-esta')
    original.close()
    copy.close()
  })

  it('agrega el sobre aparte nullable y no rellena los turnos viejos (migración 0065)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0064_provider_debt_expense_id')
    const current = journal.entries.find(entry => entry.tag === '0065_sobre_aparte')
    expect(previous?.when).toBe(1795717967361)
    expect(current?.when).toBeGreaterThan(1795717967361)

    const migrationSql = fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/0065_sobre_aparte.sql'),
      'utf8',
    )
    expect(migrationSql).toContain('ALTER TABLE `shifts` ADD `sobre_aparte_total` real;')
    expect(migrationSql).toContain('ALTER TABLE `summary_shift_cache` ADD `sobre_aparte_total` real;')
    expect(migrationSql.toLowerCase()).not.toContain('default')
    expect(migrationSql.toLowerCase()).not.toContain('not null')

    const { sqlite } = await createInMemoryDb()
    for (const table of ['shifts', 'summary_shift_cache']) {
      const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
        name: string
        type: string
        notnull: number
        dflt_value: string | null
      }[]
      const column = cols.find(col => col.name === 'sobre_aparte_total')
      expect(column?.type.toLowerCase(), table).toBe('real')
      expect(column, table).toMatchObject({ notnull: 0, dflt_value: null })
    }
  })

  it('agrega la PC y el local de la plata a los eventos de fiado, vacíos en los viejos (migración 0066)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0065_sobre_aparte')
    const current = journal.entries.find(entry => entry.tag === '0066_debt_event_device')
    expect(current?.when).toBeGreaterThan(previous!.when)

    const folder = path.resolve(__dirname, '../../../drizzle')
    const migrationSql = fs.readFileSync(path.join(folder, '0066_debt_event_device.sql'), 'utf8')
    expect(migrationSql.toLowerCase()).not.toContain('default')
    expect(migrationSql.toLowerCase()).not.toContain('not null')

    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(debt_events)').all() as {
      name: string
      type: string
      notnull: number
      dflt_value: string | null
    }[]
    for (const name of ['device_hint', 'cash_store_id']) {
      const column = cols.find(col => col.name === name)
      expect(column?.type.toLowerCase(), name).toBe('text')
      expect(column, name).toMatchObject({ notnull: 0, dflt_value: null })
    }

    // Un evento escrito antes de 0066 queda igual y con las columnas nuevas en null.
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({
      locateFile: (file: string) => path.resolve(sqlJsDir, file),
    })
    const original = new SQL.Database()
    for (const entry of journal.entries) {
      if (entry.tag === '0066_debt_event_device') break
      const text = fs.readFileSync(path.join(folder, `${entry.tag}.sql`), 'utf8')
      for (const statement of text.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) original.run(trimmed)
      }
    }
    original.run('PRAGMA foreign_keys = OFF')
    original.run(`INSERT INTO debt_events (
      id, customer_id, store_id, event_type, amount, notes, created_at, created_by
    ) VALUES (
      'cancel-viejo', 'cliente-1', 'store-1', 'cancelled', -5000,
      'Deuda cancelada por administrador.', '2026-11-25T15:00:00.000Z', 'user-1'
    )`)
    for (const statement of migrationSql.split('--> statement-breakpoint')) {
      const trimmed = statement.trim()
      if (trimmed) original.run(trimmed)
    }
    expect(original.exec(`SELECT amount, notes, device_hint, cash_store_id FROM debt_events WHERE id = 'cancel-viejo'`)[0]?.values[0])
      .toEqual([-5000, 'Deuda cancelada por administrador.', null, null])
    original.close()
  })

  it('agrega el nombre de quien hizo el movimiento, vacío en los viejos (migración 0067)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0066_debt_event_device')
    const current = journal.entries.find(entry => entry.tag === '0067_debt_event_author')
    expect(current?.when).toBeGreaterThan(previous!.when)

    const folder = path.resolve(__dirname, '../../../drizzle')
    const migrationSql = fs.readFileSync(path.join(folder, '0067_debt_event_author.sql'), 'utf8')
    expect(migrationSql).toContain('ALTER TABLE `debt_events` ADD `created_by_name` text;')
    expect(migrationSql.toLowerCase()).not.toContain('default')

    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({
      locateFile: (file: string) => path.resolve(sqlJsDir, file),
    })
    const original = new SQL.Database()
    for (const entry of journal.entries) {
      if (entry.tag === '0067_debt_event_author') break
      const text = fs.readFileSync(path.join(folder, `${entry.tag}.sql`), 'utf8')
      for (const statement of text.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) original.run(trimmed)
      }
    }
    original.run('PRAGMA foreign_keys = OFF')
    original.run(`INSERT INTO debt_events (
      id, customer_id, store_id, event_type, amount, created_at, created_by, device_hint
    ) VALUES (
      'cobro-0066', 'cliente-1', 'store-1', 'partial_payment', -2000,
      '2026-11-29T15:00:00.000Z', 'user-1', 'CAJA/win32/x64'
    )`)
    original.run(migrationSql.trim())
    expect(original.exec(`SELECT created_by, device_hint, created_by_name FROM debt_events WHERE id = 'cobro-0066'`)[0]?.values[0])
      .toEqual(['user-1', 'CAJA/win32/x64', null])
    original.close()
  })

  it('agrega la corrección de visitas sin tocar las viejas (migración 0068)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0067_debt_event_author')
    const current = journal.entries.find(entry => entry.tag === '0068_merch_visit_revision')
    expect(current?.when).toBeGreaterThan(previous!.when)

    const { sqlite } = await createInMemoryDb()
    const intakeCols = sqlite.prepare('PRAGMA table_info(merchandise_intakes)').all() as {
      name: string; type: string; notnull: number; dflt_value: string | null
    }[]
    for (const name of ['original_json', 'revised_at', 'revised_by', 'revised_by_name', 'revision_reason']) {
      const col = intakeCols.find(c => c.name === name)
      expect(col?.type.toLowerCase(), name).toBe('text')
      expect(col, name).toMatchObject({ notnull: 0, dflt_value: null })
    }
    const voided = intakeCols.find(col => col.name === 'voided')
    expect(voided?.type.toLowerCase()).toBe('integer')
    expect(voided).toMatchObject({ notnull: 1, dflt_value: '0' })
    const debtCols = sqlite.prepare('PRAGMA table_info(provider_debt_events)').all() as { name: string; notnull: number }[]
    expect(debtCols.find(col => col.name === 'corrects_intake_id')).toMatchObject({ notnull: 0 })

    const folder = path.resolve(__dirname, '../../../drizzle')
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.resolve(sqlJsDir, file) })
    const original = new SQL.Database()
    for (const entry of journal.entries) {
      if (entry.tag === '0068_merch_visit_revision') break
      const text = fs.readFileSync(path.join(folder, `${entry.tag}.sql`), 'utf8')
      for (const statement of text.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) original.run(trimmed)
      }
    }
    original.run('PRAGMA foreign_keys = OFF')
    original.run(`INSERT INTO merchandise_intakes (
      id, store_id, shift_id, payment_kind, paid_amount, debt_amount, created_by, created_at
    ) VALUES ('visita-vieja', 'store-1', 'shift-1', 'paid_now', 800000, 200000, 'user-1', '2026-11-20T12:00:00.000Z')`)
    const migrationSql = fs.readFileSync(path.join(folder, '0068_merch_visit_revision.sql'), 'utf8')
    for (const statement of migrationSql.split('--> statement-breakpoint')) {
      const trimmed = statement.trim()
      if (trimmed) original.run(trimmed)
    }
    expect(original.exec(`SELECT paid_amount, debt_amount, voided, revised_at, original_json FROM merchandise_intakes WHERE id = 'visita-vieja'`)[0]?.values[0])
      .toEqual([800000, 200000, 0, null, null])
    original.close()
  })

  it('agrega lo entregado de más en cero para las visitas viejas (migración 0069)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0068_merch_visit_revision')
    const current = journal.entries.find(entry => entry.tag === '0069_merch_visit_overpaid')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(merchandise_intakes)').all() as {
      name: string; type: string; notnull: number; dflt_value: string | null
    }[]
    const column = cols.find(col => col.name === 'overpaid_amount')
    expect(column?.type.toLowerCase()).toBe('integer')
    expect(column).toMatchObject({ notnull: 1, dflt_value: '0' })
  })

  it('marca las correcciones del pago de deuda anterior, en falso para las viejas (migración 0070)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0069_merch_visit_overpaid')
    const current = journal.entries.find(entry => entry.tag === '0070_debt_event_old_debt_fix')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(provider_debt_events)').all() as {
      name: string; type: string; notnull: number; dflt_value: string | null
    }[]
    const column = cols.find(col => col.name === 'corrects_old_debt')
    expect(column?.type.toLowerCase()).toBe('integer')
    expect(column).toMatchObject({ notnull: 1, dflt_value: '0' })
  })

  it('recuerda si una compra es «No se vende», en falso para las viejas (migración 0071)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0070_debt_event_old_debt_fix')
    const current = journal.entries.find(entry => entry.tag === '0071_purchase_price_not_for_sale')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(provider_purchase_prices)').all() as {
      name: string; type: string; notnull: number; dflt_value: string | null
    }[]
    const column = cols.find(col => col.name === 'not_for_sale')
    expect(column?.type.toLowerCase()).toBe('integer')
    expect(column).toMatchObject({ notnull: 1, dflt_value: '0' })
  })

  it('agrega la venta a cuenta de proveedor sin rellenar lo viejo (migración 0072)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0071_purchase_price_not_for_sale')
    const current = journal.entries.find(entry => entry.tag === '0072_provider_account_payment')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const { sqlite } = await createInMemoryDb()
    const columns: Array<[string, string, string]> = [
      ['sale_payments', 'provider_id', 'text'],
      ['provider_debt_events', 'sale_id', 'text'],
      ['shifts', 'provider_account_total', 'real'],
      ['summary_shift_cache', 'provider_account_total', 'real'],
    ]
    for (const [table, name, type] of columns) {
      const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as {
        name: string; type: string; notnull: number; dflt_value: string | null
      }[]
      const column = cols.find(col => col.name === name)
      expect(column?.type.toLowerCase(), `${table}.${name}`).toBe(type)
      expect(column, `${table}.${name}`).toMatchObject({ notnull: 0, dflt_value: null })
    }
  })

  it('crea las correcciones de turnos y deja vigentes los gastos viejos (migración 0073)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0072_provider_account_payment')
    const current = journal.entries.find(entry => entry.tag === '0073_shift_revisions')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const { sqlite } = await createInMemoryDb()
    const revisionCols = (sqlite.prepare('PRAGMA table_info(shift_revisions)').all() as { name: string; notnull: number }[])
    expect(revisionCols.map(col => col.name)).toEqual([
      'id', 'shift_id', 'store_id', 'kind', 'reason', 'before_text', 'after_text', 'ref_id',
      'created_by', 'created_by_name', 'created_at', 'synced_at', 'money_delta_json',
    ])
    expect(revisionCols.find(col => col.name === 'reason')?.notnull).toBe(1)
    const expenseCols = sqlite.prepare('PRAGMA table_info(expenses)').all() as { name: string; notnull: number; dflt_value: string | null }[]
    for (const name of ['voided_at', 'voided_by', 'voided_by_name', 'voided_reason']) {
      expect(expenseCols.find(col => col.name === name), name).toMatchObject({ notnull: 0, dflt_value: null })
    }
  })

  it('los descuentos ya cargados quedan con la fecha de su último cambio (migración 0077)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string }[] }
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.resolve(sqlJsDir, file) })
    const db = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    const runFile = (tag: string) => {
      const sqlText = fs.readFileSync(path.join(folder, `${tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) db.run(trimmed)
      }
    }
    for (const entry of journal.entries) {
      if (entry.tag === '0077_butcher_vale_discount') break
      runFile(entry.tag)
    }
    db.run('PRAGMA foreign_keys = OFF')
    db.run(`INSERT INTO stores (id, name, created_at, cash_discount_min_amount, cash_discount_percent, synced_at)
      VALUES ('camarones', 'Camarones', '2026-09-01', 60000, 10, '2026-12-09T16:00:00.000Z')`)
    db.run(`INSERT INTO stores (id, name, created_at, synced_at) VALUES ('sin-subir', 'Sin subir', '2026-09-01', NULL)`)
    for (const [id, createdAt] of [['a-viejo', '2026-09-02T10:00:00.000Z'], ['a-nuevo', '2026-12-09T15:00:00.000Z']]) {
      db.run(`INSERT INTO cash_discount_audits (id, store_id, actor_user_id, actor_name, created_at,
        previous_min_amount, previous_percent, next_min_amount, next_percent)
        VALUES ('${id}', 'camarones', 'u', 'Cajera', '${createdAt}', 40000, 10, 60000, 10)`)
    }

    runFile('0077_butcher_vale_discount')

    const rows = db.exec(`SELECT id, cash_discount_min_amount, discount_rules_updated_at, discount_rules_pending,
      butcher_vale_min_amount, butcher_vale_percent_above, butcher_vale_percent_below FROM stores ORDER BY id`)[0]!.values
    expect(rows).toEqual([
      ['camarones', 60000, '2026-12-09T15:00:00.000Z', 0, 0, 0, 0],
      ['sin-subir', 0, null, 1, 0, 0, 0],
    ])
    const audit = db.exec(`SELECT kind FROM cash_discount_audits WHERE id = 'a-nuevo'`)[0]!.values[0]![0]
    expect(audit).toBe('cash')
    db.close()
  })
  it('guarda el origen de cada línea, su ticket y los totales escaneados (migración 0078)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0077_butcher_vale_discount')
    const current = journal.entries.find(entry => entry.tag === '0078_sale_tickets')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const { sqlite } = await createInMemoryDb()
    const itemCols = sqlite.prepare('PRAGMA table_info(sale_items)').all() as { name: string; notnull: number }[]
    for (const name of ['scale_source', 'ticket_no']) {
      expect(itemCols.find(col => col.name === name), name).toMatchObject({ notnull: 0 })
    }
    const saleCols = sqlite.prepare('PRAGMA table_info(sales)').all() as { name: string; notnull: number }[]
    expect(saleCols.find(col => col.name === 'tickets_json')).toMatchObject({ notnull: 0 })
  })
  it('crea el control de talones, uno por turno (migración 0079)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0078_sale_tickets')
    const current = journal.entries.find(entry => entry.tag === '0079_talon_controls')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const { sqlite } = await createInMemoryDb()
    const cols = sqlite.prepare('PRAGMA table_info(talon_controls)').all() as { name: string; pk: number }[]
    expect(cols.map(col => col.name)).toEqual([
      'shift_id', 'store_id', 'status', 'entries_json', 'summary_json', 'started_by', 'started_by_name',
      'started_at', 'updated_at', 'synced_at',
    ])
    expect(cols.find(col => col.name === 'shift_id')?.pk).toBe(1)
  })
  it('guarda cuánto movió cada corrección y marca semanas de correcciones (migración 0080)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0079_talon_controls')
    const current = journal.entries.find(entry => entry.tag === '0080_revision_money_delta')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const { sqlite } = await createInMemoryDb()
    const revCols = sqlite.prepare('PRAGMA table_info(shift_revisions)').all() as { name: string; notnull: number }[]
    expect(revCols.find(col => col.name === 'money_delta_json')).toMatchObject({ notnull: 0 })
    const pullCols = sqlite.prepare('PRAGMA table_info(revision_week_pulls)').all() as { name: string; pk: number }[]
    expect(pullCols.map(col => col.name)).toEqual(['store_id', 'week_start_iso', 'pulled_at'])
  })
  it('guarda el último saldo de la nube y los borrados pendientes (migración 0081)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0080_revision_money_delta')
    const current = journal.entries.find(entry => entry.tag === '0081_debt_balance_snapshots')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const { sqlite } = await createInMemoryDb()
    const snapCols = sqlite.prepare('PRAGMA table_info(debt_balance_snapshots)').all() as { name: string; pk: number }[]
    expect(snapCols.map(col => col.name)).toEqual(['kind', 'entity_id', 'store_id', 'balance', 'confirmed_at'])
    expect(snapCols.filter(col => col.pk > 0).map(col => col.name)).toEqual(['kind', 'entity_id', 'store_id'])
    const delCols = sqlite.prepare('PRAGMA table_info(provider_debt_event_remote_deletes)').all() as { name: string; pk: number }[]
    expect(delCols.map(col => col.name)).toEqual(['event_id', 'created_at'])
  })
  it('los pagos de sueldo se pueden anular y los viejos quedan unidos a su gasto (migración 0083)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0082_cash_margin')
    const current = journal.entries.find(entry => entry.tag === '0083_salary_void')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.resolve(sqlJsDir, file) })
    const db = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    const runFile = (tag: string) => {
      const sqlText = fs.readFileSync(path.join(folder, `${tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) db.run(trimmed)
      }
    }
    for (const entry of journal.entries) {
      if (entry.tag === '0083_salary_void') break
      runFile(entry.tag)
    }
    db.run('PRAGMA foreign_keys = OFF')
    const paidAt = '2026-12-08T19:48:00.000Z'
    db.run(`INSERT INTO expenses (id, store_id, shift_id, concept, amount, created_at, created_by)
      VALUES ('gasto-otro', 's', 'turno', 'Hielo', 500, '${paidAt}', 'u'),
             ('gasto-sueldo', 's', 'turno', 'Salario: Mauri', 53170, '${paidAt}', 'u')`)
    db.run(`INSERT INTO salary_payments (id, employee_id, shift_id, amount, week_start, vales_deducted, net_paid,
      recorded_by, paid_at) VALUES ('pago', 'mauri', 'turno', 53170, '2026-12-07', 0, 53170, 'u', '${paidAt}')`)

    runFile('0083_salary_void')

    expect(db.exec(`SELECT expense_id, voided_at FROM salary_payments WHERE id = 'pago'`)[0]!.values[0])
      .toEqual(['gasto-sueldo', null])
    // Anulado el primero, se puede pagar de nuevo la misma semana.
    db.run(`UPDATE salary_payments SET voided_at = '2026-12-13T23:00:00.000Z' WHERE id = 'pago'`)
    db.run(`INSERT INTO salary_payments (id, employee_id, shift_id, amount, week_start, vales_deducted, net_paid,
      recorded_by, paid_at) VALUES ('pago-2', 'mauri', 'turno', 53170, '2026-12-07', 0, 53170, 'u', '${paidAt}')`)
    expect(() => db.run(`INSERT INTO salary_payments (id, employee_id, shift_id, amount, week_start, vales_deducted,
      net_paid, recorded_by, paid_at) VALUES ('pago-3', 'mauri', 'turno', 1, '2026-12-07', 0, 1, 'u', '${paidAt}')`))
      .toThrow()
    db.close()
  })

  it('el sebo viejo queda con 0 kg de huesos y la venta pasa a «Sebo y huesos» (migración 0085)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0084_sale_surcharge')
    const current = journal.entries.find(entry => entry.tag === '0085_cebo_bones')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.resolve(sqlJsDir, file) })
    const db = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    const runFile = (tag: string) => {
      const sqlText = fs.readFileSync(path.join(folder, `${tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) db.run(trimmed)
      }
    }
    for (const entry of journal.entries) {
      if (entry.tag === '0085_cebo_bones') break
      runFile(entry.tag)
    }
    db.run('PRAGMA foreign_keys = OFF')
    db.run(`INSERT INTO cebo_entries (id, store_id, shift_id, quantity_kg, created_by, created_at)
      VALUES ('sebo-viejo', 's', 'turno', 12.5, 'u', '2026-12-10T12:00:00.000Z')`)
    db.run(`INSERT INTO products (id, name, category, unit, active, created_at)
      VALUES ('00000000-0000-4000-8000-0000000005eb', 'Sebo', 'other', 'kg', 0, '2026-11-01T12:00:00.000Z')`)

    runFile('0085_cebo_bones')

    expect(db.exec(`SELECT quantity_kg, bones_kg FROM cebo_entries WHERE id = 'sebo-viejo'`)[0]!.values[0])
      .toEqual([12.5, 0])
    expect(db.exec(`SELECT name FROM products WHERE id = '00000000-0000-4000-8000-0000000005eb'`)[0]!.values[0])
      .toEqual(['Sebo y huesos'])
    const pulls = db.exec('PRAGMA table_info(cebo_week_pulls)')[0]!.values.map(row => row[1])
    expect(pulls).toEqual(['store_id', 'week_start_iso', 'pulled_at'])
    db.close()
  })

  it('la visita guarda la deuda antes y después; las viejas quedan sin dato (migración 0086)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0085_cebo_bones')
    const current = journal.entries.find(entry => entry.tag === '0086_merch_visit_debt')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.resolve(sqlJsDir, file) })
    const db = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    const runFile = (tag: string) => {
      const sqlText = fs.readFileSync(path.join(folder, `${tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) db.run(trimmed)
      }
    }
    for (const entry of journal.entries) {
      if (entry.tag === '0086_merch_visit_debt') break
      runFile(entry.tag)
    }
    db.run('PRAGMA foreign_keys = OFF')
    db.run(`INSERT INTO merchandise_intakes (id, store_id, shift_id, payment_kind, paid_amount, debt_amount,
      created_by, created_at) VALUES ('visita-vieja', 's', 'turno', 'paid_now', 1000, 0, 'u', '2026-12-17T12:00:00.000Z')`)

    runFile('0086_merch_visit_debt')

    expect(db.exec(`SELECT debt_before, debt_after, debt_confirmed FROM merchandise_intakes WHERE id = 'visita-vieja'`)[0]!.values[0])
      .toEqual([null, null, null])
    db.close()
  })
  it('los ingresos viejos quedan sin recargo y el local arranca en 0% (migración 0087)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0086_merch_visit_debt')
    const current = journal.entries.find(entry => entry.tag === '0087_digital_cash_surcharge')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.resolve(sqlJsDir, file) })
    const db = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    const runFile = (tag: string) => {
      const sqlText = fs.readFileSync(path.join(folder, `${tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) db.run(trimmed)
      }
    }
    for (const entry of journal.entries) {
      if (entry.tag === '0087_digital_cash_surcharge') break
      runFile(entry.tag)
    }
    db.run('PRAGMA foreign_keys = OFF')
    db.run(`INSERT INTO stores (id, name, created_at) VALUES ('s', 'Local', '2026-11-01T12:00:00.000Z')`)
    db.run(`INSERT INTO expenses (id, store_id, shift_id, amount, kind, inject_reason, created_at, created_by)
      VALUES ('sobre-viejo', 's', 'turno', 100000, 'inject', 'sobre_aparte', '2026-12-10T12:00:00.000Z', 'u')`)

    runFile('0087_digital_cash_surcharge')

    expect(db.exec(`SELECT amount, surcharge_percent, surcharge_amount FROM expenses WHERE id = 'sobre-viejo'`)[0]!.values[0])
      .toEqual([100000, null, null])
    expect(db.exec(`SELECT digital_cash_surcharge_percent FROM stores WHERE id = 's'`)[0]!.values[0])
      .toEqual([0])
    db.close()
  })
  it('los envíos de antes quedan sin producto y sin PLU (migración 0089)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0088_deposit_refund')
    const current = journal.entries.find(entry => entry.tag === '0089_transfer_product')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.resolve(sqlJsDir, file) })
    const db = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    const runFile = (tag: string) => {
      const sqlText = fs.readFileSync(path.join(folder, `${tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) db.run(trimmed)
      }
    }
    for (const entry of journal.entries) {
      if (entry.tag === '0089_transfer_product') break
      runFile(entry.tag)
    }
    db.run('PRAGMA foreign_keys = OFF')
    db.run(`INSERT INTO store_transfers (id, product_name, quantity, unit, from_store_id, to_store_id, occurred_at, status, created_at, created_by)
      VALUES ('envio-viejo', 'Vacío', 4, 'kg', 'norte', 'sur', '2026-12-10T03:00:00.000Z', 'pending', '2026-12-10T12:00:00.000Z', 'u')`)

    runFile('0089_transfer_product')

    expect(db.exec(`SELECT product_name, quantity, status, product_id, plu_number FROM store_transfers WHERE id = 'envio-viejo'`)[0]!.values[0])
      .toEqual(['Vacío', 4, 'pending', null, null])
    db.close()
  })

  it('las visitas y los recuerdos viejos quedan sin kilos por envase, con la misma plata (migración 0090)', async () => {
    const journal = JSON.parse(fs.readFileSync(
      path.resolve(__dirname, '../../../drizzle/meta/_journal.json'),
      'utf8',
    )) as { entries: { tag: string; when: number }[] }
    const previous = journal.entries.find(entry => entry.tag === '0089_transfer_product')
    const current = journal.entries.find(entry => entry.tag === '0090_pack_kg')
    expect(current?.when).toBeGreaterThan(previous!.when)
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.resolve(sqlJsDir, file) })
    const db = new SQL.Database()
    const folder = path.resolve(__dirname, '../../../drizzle')
    const runFile = (tag: string) => {
      const sqlText = fs.readFileSync(path.join(folder, `${tag}.sql`), 'utf8')
      for (const statement of sqlText.split('--> statement-breakpoint')) {
        const trimmed = statement.trim()
        if (trimmed) db.run(trimmed)
      }
    }
    for (const entry of journal.entries) {
      if (entry.tag === '0090_pack_kg') break
      runFile(entry.tag)
    }
    db.run('PRAGMA foreign_keys = OFF')
    db.run(`INSERT INTO merchandise_intake_lines
      (id, intake_id, rubro_id, rubro_name, template, sort_order, pack_label, count, net_kg, cost_unit, unit_cost, cost_total, pack_count, weigh_mode)
      VALUES ('pollo-viejo', 'visita', 'custom:pollo', 'Pollo', 'weight', 0, 'Cajón', 3, 55.6, 'pack', 51000, 153000, 3, 'total')`)
    db.run(`INSERT INTO provider_purchase_prices
      (provider_id, product_key, name, cost_unit, unit_cost, pack_contents, updated_at)
      VALUES ('guido', 'p:maple', 'Maple', 'pack', 9000.5, 12, '2026-12-10T12:00:00.000Z')`)

    runFile('0090_pack_kg')

    expect(db.exec(`SELECT pack_label, count, net_kg, unit_cost, cost_total, pack_count, weigh_mode, pack_kg
      FROM merchandise_intake_lines WHERE id = 'pollo-viejo'`)[0]!.values[0])
      .toEqual(['Cajón', 3, 55.6, 51000, 153000, 3, 'total', null])
    expect(db.exec(`SELECT cost_unit, unit_cost, pack_contents, pack_kg, pack_label
      FROM provider_purchase_prices WHERE provider_id = 'guido'`)[0]!.values[0])
      .toEqual(['pack', 9000.5, 12, null, null])
    db.run(`UPDATE merchandise_intake_lines SET pack_kg = 2.5`)
    expect(db.exec('SELECT pack_kg, typeof(pack_kg) FROM merchandise_intake_lines')[0]!.values[0]).toEqual([2.5, 'real'])
    db.close()
  })

  it('los conteos de antes no suben solos a la nube y conservan lo contado (migración 0091)', async () => {
    const folder = path.resolve(__dirname, '../../../drizzle')
    const journal = JSON.parse(fs.readFileSync(path.join(folder, 'meta/_journal.json'), 'utf8')) as { entries: { tag: string; when: number }[] }
    const index = journal.entries.findIndex(entry => entry.tag === '0091_stock_count_cloud')
    expect(journal.entries[index]!.when).toBeGreaterThan(journal.entries[index - 1]!.when)
    const initSqlJs = (await import('sql.js')).default
    const sqlJsDir = path.dirname(require.resolve('sql.js'))
    const SQL = await initSqlJs({ locateFile: (file: string) => path.resolve(sqlJsDir, file) })
    const db = new SQL.Database()
    const runFile = (tag: string) => {
      for (const statement of fs.readFileSync(path.join(folder, `${tag}.sql`), 'utf8').split('--> statement-breakpoint')) {
        if (statement.trim()) db.run(statement.trim())
      }
    }
    for (const entry of journal.entries.slice(0, index)) runFile(entry.tag)
    db.run('PRAGMA foreign_keys = OFF')
    db.run(`INSERT INTO stock_counts (id, store_id, count_date, recorded_by, created_at, status) VALUES ('viejo', 's', '2026-12-20', 'u', '2026-12-20T20:00:00.000Z', 'final')`)
    db.run(`INSERT INTO stock_count_items (id, stock_count_id, product_id, product_name, quantity_kg) VALUES ('r', 'viejo', 1, 'Asado', 12500)`)

    runFile('0091_stock_count_cloud')

    expect(db.exec(`SELECT status, synced_at, cloud_stamp FROM stock_counts`)[0]!.values[0]).toEqual(['final', 'before-cloud', null])
    expect(db.exec(`SELECT product_id, quantity_kg, catalog_product_id, counted_at FROM stock_count_items`)[0]!.values[0]).toEqual([1, 12500, null, null])
    db.close()
  })
})
