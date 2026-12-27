import { sql } from 'drizzle-orm'
import { sqliteTable, text, real, integer, index, primaryKey, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core'

// ---------------------------------------------------------------------------
// Locales
// ---------------------------------------------------------------------------
export const stores = sqliteTable('stores', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  address: text('address'),
  createdAt: text('created_at').notNull(),
  archivedAt: text('archived_at'),
  /** Hora de inicio del turno mañana, formato "HH:MM". Nullable = sin autodetección. */
  morningStart: text('morning_start'),
  /** Hora de fin del turno mañana, formato "HH:MM". */
  morningEnd: text('morning_end'),
  /** Hora de inicio del turno tarde, formato "HH:MM". */
  afternoonStart: text('afternoon_start'),
  /** Hora de fin del turno tarde, formato "HH:MM". */
  afternoonEnd: text('afternoon_end'),
  /**
   * Horarios por grupos de días (JSON de StoreHoursBlock[]).
   * Si es null, los campos de mañana/tarde valen los 7 días (locales viejos).
   */
  hoursSchedule: text('hours_schedule'),
  /** Mínimo del total de ítems (pesos) para descuento por efectivo. 0 = sin mínimo. */
  cashDiscountMinAmount: integer('cash_discount_min_amount').notNull().default(0),
  /** Porcentaje entero 0–100. 0 = descuento apagado. */
  cashDiscountPercent: integer('cash_discount_percent').notNull().default(0),
  /** JSON de CashDiscountBlock[]: min+% por grupos de días y turno. Null = solo la regla general. */
  cashDiscountSchedule: text('cash_discount_schedule'),
  /** Vales en mercadería de carniceros: desde este total (pesos) va el % «si llega». */
  butcherValeMinAmount: integer('butcher_vale_min_amount').notNull().default(0),
  /** % entero 0–100 si el vale llega al monto. 0 = sin descuento. */
  butcherValePercentAbove: integer('butcher_vale_percent_above').notNull().default(0),
  /** % entero 0–100 si el vale no llega al monto. 0 = sin descuento. */
  butcherValePercentBelow: integer('butcher_vale_percent_below').notNull().default(0),
  /** Recargo del «Efectivo por digital», % entero 0–100. Viaja con los descuentos. 0 = sin recargo. */
  digitalCashSurchargePercent: integer('digital_cash_surcharge_percent').notNull().default(0),
  /**
   * Cuándo se cambiaron por última vez los descuentos (efectivo y vales). Entre PCs
   * gana el más nuevo; así una PC atrasada no pisa el dato verdadero.
   */
  discountRulesUpdatedAt: text('discount_rules_updated_at'),
  /** true = los descuentos de esta PC todavía no se subieron. */
  discountRulesPending: integer('discount_rules_pending', { mode: 'boolean' }).notNull().default(false),
  /**
   * Margen de la caja en pesos: hasta ahí un faltante o sobrante «dio bien».
   * Es de todos los locales: se guarda igual en cada uno. Null = el de fábrica.
   */
  cashMargin: integer('cash_margin'),
  /** Último cambio del margen. Entre PCs gana el más nuevo. */
  cashMarginUpdatedAt: text('cash_margin_updated_at'),
  /** Nombre del jefe que lo cambió. */
  cashMarginUpdatedBy: text('cash_margin_updated_by'),
  /** true = el margen de esta PC todavía no se subió. */
  cashMarginPending: integer('cash_margin_pending', { mode: 'boolean' }).notNull().default(false),
  /** null = pendiente de push a Firestore; ISO string = ya sincronizado. */
  syncedAt: text('synced_at'),
})

// ---------------------------------------------------------------------------
// Usuarios (caché local de perfil de cajeras — sin credenciales).
//
// La identidad y la contraseña viven en Firebase Auth; esta tabla es solo un
// caché para que los FK de shifts/sales/product_prices resuelvan localmente
// sin depender de internet. `id` = `firebaseUid` para las cajeras nuevas
// (se upsertea automáticamente al loguearse por primera vez en un local).
// Los admins NO tienen fila acá — se autentican via Firebase Auth y su rol
// se resuelve en Firestore (licenses/{key}/users/{uid}), nunca en SQLite.
// ---------------------------------------------------------------------------
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  storeId: text('store_id').references(() => stores.id),
  name: text('name').notNull(),
  firebaseUid: text('firebase_uid').unique(),
  role: text('role', { enum: ['cashier'] }).notNull().default('cashier'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
})

// ---------------------------------------------------------------------------
// Dispositivos de admin (solo auditoría)
// ---------------------------------------------------------------------------
export const adminDevices = sqliteTable('admin_devices', {
  uid: text('uid').primaryKey(),
  /** Columna histórica DB; el namespace de negocio en config es `tenant_id` (A2). */
  licenseKey: text('license_key').notNull(),
  deviceHint: text('device_hint'),
  firstSeen: text('first_seen').notNull(),
  lastSeen: text('last_seen').notNull(),
})

// ---------------------------------------------------------------------------
// Catálogo de productos (global — agnóstico al local)
// ---------------------------------------------------------------------------
export const products = sqliteTable('products', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category', { enum: ['beef_cut', 'poultry', 'pork', 'other', 'bags'] }).notNull(),
  unit: text('unit', { enum: ['kg', 'unit'] }).notNull(),
  /**
   * Número de PLU en la balanza KRETZ (1–999). Único por local.
   * Rangos acordados:
   *   1–99   → Cortes vacunos
   *   100–149 → Pollo y aves
   *   150–199 → Cerdo
   *   200–249 → Embutidos y chacinados
   *   250–299 → Productos especiales (huevos, carbón, leña, etc.)
   *   300+    → Reservado / uso libre
   */
  pluNumber: integer('plu_number').unique(),
  /**
   * Corte suelto de esta oferta. Null = el producto es su propia mercadería.
   * El destino tiene que tener este campo en null: no hay cadenas.
   */
  baseProductId: text('base_product_id').references((): AnySQLiteColumn => products.id),
  barcode: text('barcode'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  /** Última edición de ficha (nombre/PLU/categoría/unidad). Null = usar createdAt. */
  updatedAt: text('updated_at'),
  /**
   * Compra por bulto (maple = cajón de N maples). Null = se compra en la unidad del catálogo.
   */
  purchasePackLabel: text('purchase_pack_label'),
  purchasePackContents: integer('purchase_pack_contents'),
})

/** Kilos de referencia por unidad pedida (morcilla, chorizo). No es el peso del ticket. */
export const productPieceWeights = sqliteTable('product_piece_weights', {
  productId: text('product_id')
    .primaryKey()
    .references(() => products.id, { onDelete: 'cascade' }),
  kgPerUnit: real('kg_per_unit').notNull(),
  updatedAt: text('updated_at').notNull(),
})

// ---------------------------------------------------------------------------
// Disponibilidad de productos por local
// Resuelve el caso de productos que solo existen en un local (carbón, leña)
// ---------------------------------------------------------------------------
export const storeProducts = sqliteTable(
  'store_products',
  {
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    available: integer('available', { mode: 'boolean' }).notNull().default(true),
  },
  table => [primaryKey({ columns: [table.storeId, table.productId] })]
)

// ---------------------------------------------------------------------------
// Precios por local con historial (valid_from / valid_to)
// ---------------------------------------------------------------------------
export const productPrices = sqliteTable(
  'product_prices',
  {
    id: text('id').primaryKey(),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    price: real('price').notNull(),
    validFrom: text('valid_from').notNull(),
    validTo: text('valid_to'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    syncedAt: text('synced_at'),
  },
  table => [index('idx_prices_product').on(table.productId, table.storeId, table.validFrom)]
)

// ---------------------------------------------------------------------------
// Auditoría de catálogo (alta / ficha / visibilidad / retiro global / restaurar versión).
// Los precios siguen en product_prices.createdBy — no se duplican acá.
// store_id es null en create / update_identity / retire_global.
// restore_revision lleva el local restaurado.
// ---------------------------------------------------------------------------
export const catalogAuditEvents = sqliteTable(
  'catalog_audit_events',
  {
    id: text('id').primaryKey(),
    productId: text('product_id').notNull(),
    storeId: text('store_id'),
    action: text('action', {
      enum: ['create', 'update_identity', 'hide_store', 'show_store', 'retire_global', 'restore_revision'],
    }).notNull(),
    actorUserId: text('actor_user_id').notNull(),
    summary: text('summary').notNull(),
    createdAt: text('created_at').notNull(),
  },
  table => [
    index('idx_catalog_audit_product').on(table.productId, table.createdAt),
    index('idx_catalog_audit_store').on(table.storeId, table.createdAt),
  ],
)

// ---------------------------------------------------------------------------
// Clientes especiales
// ---------------------------------------------------------------------------
export const customers = sqliteTable('customers', {
  id: text('id').primaryKey(),
  storeId: text('store_id')
    .notNull()
    .references(() => stores.id),
  name: text('name').notNull(),
  dni: text('dni'),
  phone: text('phone'),
  type: text('type', { enum: ['restaurant', 'wholesale', 'other'] }),
  notes: text('notes'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  syncedAt: text('synced_at'),
})

// ---------------------------------------------------------------------------
// Precios especiales por cliente
// ---------------------------------------------------------------------------
export const customerPrices = sqliteTable('customer_prices', {
  id: text('id').primaryKey(),
  customerId: text('customer_id')
    .notNull()
    .references(() => customers.id),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  storeId: text('store_id')
    .notNull()
    .references(() => stores.id),
  price: real('price').notNull(),
  validFrom: text('valid_from').notNull(),
  validTo: text('valid_to'),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  syncedAt: text('synced_at'),
})

// ---------------------------------------------------------------------------
// Clientes especiales (entidad admin — separada de customers/fiados)
// ---------------------------------------------------------------------------
export const specialCustomers = sqliteTable('special_customers', {
  id: text('id').primaryKey(),
  storeId: text('store_id')
    .references(() => stores.id),          // nullable: null = todos los locales
  name: text('name').notNull(),
  notes: text('notes'),
  createdAt: text('created_at').notNull(),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  updatedAt: text('updated_at'),
  updatedBy: text('updated_by').references(() => users.id),
  syncedAt: text('synced_at'),
})

export const specialCustomerPrices = sqliteTable(
  'special_customer_prices',
  {
    id: text('id').primaryKey(),
    specialCustomerId: text('special_customer_id')
      .notNull()
      .references(() => specialCustomers.id),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    price: real('price').notNull(),
    notes: text('notes'),
    updatedAt: text('updated_at').notNull(),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => users.id),
    syncedAt: text('synced_at'),
  },
  table => [index('idx_sc_prices_customer').on(table.specialCustomerId)]
)

// ---------------------------------------------------------------------------
// Jornadas / turnos
// ---------------------------------------------------------------------------
export const shifts = sqliteTable(
  'shifts',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    shiftType: text('shift_type', { enum: ['morning', 'evening'] }).notNull(),
    startedAt: text('started_at').notNull(),
    closedAt: text('closed_at'),
    openingCash: real('opening_cash').notNull(),
    closingCash: real('closing_cash'),
    safeAmount: real('safe_amount'),
    deliveredAmount: real('delivered_amount'),
    deliveredTo: text('delivered_to'),
    notes: text('notes'),
    syncedAt: text('synced_at'),
    /**
     * Origen del turno.
     * 'desktop' → creado desde la PC (valor por defecto).
     * 'mobile'  → importado desde la PWA móvil (no afecta la lógica de turno activo).
     */
    source: text('source', { enum: ['desktop', 'mobile'] }).notNull().default('desktop'),
    /** true si al abrir se contó el desglose (incluye todas en 0 con confirmación). */
    openingCounted: integer('opening_counted', { mode: 'boolean' }).notNull().default(false),
    /** true si al cerrar se contó el desglose (incluye todas en 0 con confirmación). */
    closingCounted: integer('closing_counted', { mode: 'boolean' }).notNull().default(false),
    /** Turno previo del local cuyo cierre se usó de precarga. Null si no había. */
    handoverFromShiftId: text('handover_from_shift_id'),
    handoverFromCashierName: text('handover_from_cashier_name'),
    handoverFromClosedAt: text('handover_from_closed_at'),
    /**
     * «Quedó» en la registradora. Null = no se escribió. 0 es un dato.
     * No vive dentro de closingCash: ese campo es el total (quedó + se retiró)
     * y solo se llena cuando los dos montos fueron escritos.
     */
    cashLeft: real('cash_left'),
    /** Quién cerró el turno (puede no ser quien lo abrió). */
    closedByUserId: text('closed_by_user_id'),
    closedByName: text('closed_by_name'),
    /**
     * true si este SQLite abrió el turno (OPEN_SHIFT).
     * Una ficha bajada de Firestore queda en false: no tiene las ventas.
     */
    openedLocally: integer('opened_locally', { mode: 'boolean' }).notNull().default(false),
    /** Totales calculados por la PC que tiene las ventas, al adoptar o cerrar. Null = todavía no. */
    soldTotal: real('sold_total'),
    cashTotal: real('cash_total'),
    cardWalletTotal: real('card_wallet_total'),
    debtTotal: real('debt_total'),
    expenseTotal: real('expense_total'),
    contributionTotal: real('contribution_total'),
    /** Efectivo por digital: no es venta ni gasto ni aporte. */
    walletCashTotal: real('wallet_cash_total'),
    /**
     * Débito, billetera y crédito. Null = la ficha solo tiene el total.
     * No se rellenan para que sumen cardWalletTotal.
     */
    debitTotal: real('debit_total'),
    walletTotal: real('wallet_total'),
    creditTotal: real('credit_total'),
    moneySnapshottedAt: text('money_snapshotted_at'),
    /** 24 montos por hora civil. Null = sin dato. */
    soldHoursJson: text('sold_hours_json'),
    /**
     * Gastos a proveedores de este turno: el gasto del ingreso (expenseId)
     * más el pago posterior de deuda. Null = la ficha no lo tiene. 0 es un dato.
     */
    providerExpenseTotal: real('provider_expense_total'),
    /**
     * Sobre aparte de este turno. No entra en la caja.
     * Null = la ficha no lo tiene. 0 es un dato.
     */
    sobreAparteTotal: real('sobre_aparte_total'),
    /**
     * Ventas cobradas «a cuenta de proveedor»: bajaron la deuda con un proveedor.
     * No es efectivo ni tarjeta. Null = la ficha no lo tiene. 0 es un dato.
     */
    providerAccountTotal: real('provider_account_total'),
    /** Ventas con algún producto fuera de la lista. Null = la ficha no lo tiene. 0 es un dato. */
    priceChangedSales: integer('price_changed_sales'),
    /**
     * Margen de la caja vigente al cerrar (pesos). Así cambiar el margen no
     * cambia los turnos viejos. Null = cerrado antes: se usa el de hoy.
     */
    cashMargin: integer('cash_margin'),
  },
  table => [index('idx_shifts_store').on(table.storeId, table.startedAt)]
)

// ---------------------------------------------------------------------------
// Ventas
// ---------------------------------------------------------------------------
export const sales = sqliteTable(
  'sales',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    shiftId: text('shift_id')
      .notNull()
      .references(() => shifts.id),
    customerId: text('customer_id').references(() => customers.id),
    total: real('total').notNull(),
    isDebt: integer('is_debt', { mode: 'boolean' }).notNull().default(false),
    status: text('status', { enum: ['in_progress', 'confirmed', 'discarded', 'cancelled'] }).notNull(),
    manualEntry: integer('manual_entry', { mode: 'boolean' }).notNull().default(false),
    manualApprovedBy: text('manual_approved_by').references(() => users.id),
    manualApprovedAt: text('manual_approved_at'),
    notes: text('notes'),
    /** Descuento por pago en efectivo (pesos). 0 si no aplicó. */
    discountAmount: integer('discount_amount').notNull().default(0),
    /** % aplicado al persistir. 0 si no aplicó. */
    discountPercent: integer('discount_percent').notNull().default(0),
    /** True solo si el tilde de descuento excepcional estuvo activo en el cobro. */
    discountException: integer('discount_exception', { mode: 'boolean' }).notNull().default(false),
    /** Recargo de esta venta (pesos), ya sumado en `total`. 0 si no hubo. Nunca junto con descuento. */
    surchargeAmount: integer('surcharge_amount').notNull().default(0),
    /** % de recargo elegido en el cobro. 0 si no hubo. */
    surchargePercent: integer('surcharge_percent').notNull().default(0),
    /**
     * Totales de ticket escaneados al cobrar (JSON de `SaleTicketRecord[]`).
     * Null = no se escaneó ningún total, o venta de antes del 0078.
     */
    ticketsJson: text('tickets_json'),
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    syncedAt: text('synced_at'),
  },
  table => [
    index('idx_sales_shift').on(table.shiftId),
    index('idx_sales_store').on(table.storeId, table.createdAt),
  ]
)

// ---------------------------------------------------------------------------
// Ítems de cada venta
// ---------------------------------------------------------------------------
export const saleItems = sqliteTable(
  'sale_items',
  {
    id: text('id').primaryKey(),
    saleId: text('sale_id')
      .notNull()
      .references(() => sales.id),
    productId: text('product_id')
      .notNull()
      .references(() => products.id),
    quantity: real('quantity').notNull(),
    unitPrice: real('unit_price').notNull(),
    subtotal: real('subtotal').notNull(),
    notes: text('notes'),
    /** Precio de lista del local al cobrar. Null = sin lista, o venta de antes de guardarlo. */
    listPrice: real('list_price'),
    /** 'changed' = cobrado distinto a la lista; 'no_list' = sin precio de lista. Null = a lista (o venta vieja). */
    priceFlag: text('price_flag', { enum: ['changed', 'no_list'] }),
    /** De dónde salió el precio: 'typed' (escrito), 'order' (pedido), 'ticket' (balanza). */
    priceOrigin: text('price_origin', { enum: ['typed', 'order', 'ticket'] }),
    /**
     * De dónde vino la línea: 'kretz', 'systel', 'typed' (escrita), 'bag_button'
     * («Añadir bolsas», nunca en un ticket) u 'order'. Null = venta de antes del 0078.
     */
    scaleSource: text('scale_source', { enum: ['kretz', 'systel', 'typed', 'bag_button', 'order'] }),
    /** Número de ticket dentro de la venta (1, 2…). Null = no quedó en ningún ticket. */
    ticketNo: integer('ticket_no'),
    syncedAt: text('synced_at'),
  },
  table => [index('idx_sale_items_sale').on(table.saleId)]
)

// ---------------------------------------------------------------------------
// Pagos por venta (soporta cobros combinados)
// ---------------------------------------------------------------------------
export const salePayments = sqliteTable(
  'sale_payments',
  {
    id: text('id').primaryKey(),
    saleId: text('sale_id')
      .notNull()
      .references(() => sales.id),
    paymentMethod: text('payment_method', {
      // `unknown` = «Sin saber el medio»: solo en una venta olvidada de un turno cerrado.
      enum: ['cash', 'debit', 'wallet', 'credit', 'provider', 'unknown'],
    }).notNull(),
    amount: real('amount').notNull(),
    installments: integer('installments'),
    /** Solo en `provider`: el proveedor cuya deuda bajó con esta venta. */
    providerId: text('provider_id'),
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    syncedAt: text('synced_at'),
  },
  table => [index('idx_sale_payments_sale').on(table.saleId)]
)

// ---------------------------------------------------------------------------
// Eventos de deuda (modelo de ledger por cliente — NUNCA sobreescritura)
// amount positivo = deuda generada, negativo = pago aplicado
// ---------------------------------------------------------------------------
export const debtEvents = sqliteTable(
  'debt_events',
  {
    id: text('id').primaryKey(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id),
    // Obligatorio solo en evento 'created' desde una venta. NULL en pagos genéricos.
    saleId: text('sale_id').references(() => sales.id),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    eventType: text('event_type', {
      enum: ['created', 'partial_payment', 'paid', 'cancelled', 'reopened'],
    }).notNull(),
    amount: real('amount').notNull(),
    // Fecha acordada de pago — solo se usa en eventos 'created'. UTC ISO 8601.
    dueDate: text('due_date'),
    notes: text('notes'),
    /** Medio de cobro — solo en eventos de pago (partial_payment / paid). */
    paymentMethod: text('payment_method', {
      enum: ['cash', 'debit', 'wallet', 'credit'],
    }),
    /** Turno en el que se cobró. Null si el admin cobra sin caja abierta. */
    shiftId: text('shift_id').references(() => shifts.id),
    /**
     * PC que escribió el evento (`hostname/plataforma/arquitectura`).
     * Null en eventos anteriores a 0066 y en los que vienen del celu.
     */
    deviceHint: text('device_hint'),
    /**
     * Local de la caja donde entró la plata de un cobro. Sin FK, como
     * `expense_id`. Null si no hubo turno o si el evento es anterior a 0066:
     * ahí la plata cuenta en `storeId`.
     */
    cashStoreId: text('cash_store_id'),
    /**
     * Solo en un evento 'reopened': el cobro que anula. La anulación devuelve
     * la deuda (monto positivo) y el cobro original queda como estaba.
     */
    voidsEventId: text('voids_event_id'),
    createdAt: text('created_at').notNull(),
    /**
     * Nombre de quien hizo el movimiento, guardado en el momento. Otra PC no
     * puede leer el perfil de esa cajera. Null en los anteriores a 0067.
     */
    createdByName: text('created_by_name'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    syncedAt: text('synced_at'),
  },
  table => [
    index('idx_debt_events_customer').on(table.customerId, table.createdAt),
    index('idx_debt_events_sale').on(table.saleId, table.createdAt),
    index('idx_debt_events_shift').on(table.shiftId),
  ]
)

// ---------------------------------------------------------------------------
// Proveedores (caché local sincronizable con Firestore)
//
// id = lower(hex(nameKey)) — determinístico: mismo nombre → mismo id en todas las PCs.
// Garantiza dedup offline sin coordinación entre locales.
// ---------------------------------------------------------------------------
export const providers = sqliteTable('providers', {
  id: text('id').primaryKey(), // hex(lower(trim(name))) — ver providerIdFromName()
  /** Nombre de pantalla (editable sin romper la identidad). */
  name: text('name').notNull(),
  /** lower(trim(name)) — clave de dedup case-insensitive. Inmutable tras la creación. */
  nameKey: text('name_key').notNull(),
  phone: text('phone'),
  notes: text('notes'),
  /**
   * Qué mercadería trae este proveedor. null = todavía no se preguntó.
   * `catalog` | `media_res` | `chicken` | `insumos`.
   * En UI: Productos / Media res / Pollo / Insumos.
   */
  intakeKind: text('intake_kind'),
  /** Último concepto de una visita solo de insumos. Editable en la próxima. */
  supplyConcept: text('supply_concept'),
  archivedAt: text('archived_at'),
  createdAt: text('created_at').notNull(),
  /** Nullable para backfill de proveedores migrados de gastos previos. */
  createdBy: text('created_by').references(() => users.id),
  updatedAt: text('updated_at'),
  updatedBy: text('updated_by').references(() => users.id),
  /** null = pendiente de push a Firestore; ISO string = ya sincronizado. */
  syncedAt: text('synced_at'),
})

// ---------------------------------------------------------------------------
// Gastos
// ---------------------------------------------------------------------------
export const expenses = sqliteTable(
  'expenses',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    shiftId: text('shift_id')
      .notNull()
      .references(() => shifts.id),
    /** Concepto libre del gasto. Requerido cuando no hay proveedor asignado. */
    concept: text('concept'),
    /** Proveedor asociado a este gasto (FK a entidad proveedor sincronizable). */
    providerId: text('provider_id').references(() => providers.id),
    amount: real('amount').notNull(),
    notes: text('notes'),
    /**
     * `expense` = salida de caja (gasto). `inject` = aporte de efectivo (entra a caja).
     * Filas anteriores a la migración 0033 quedan como `expense` por el DEFAULT.
     */
    kind: text('kind', { enum: ['expense', 'inject'] }).notNull().default('expense'),
    /**
     * Motivo del ingreso (solo kind=inject).
     * `aporte` = plata de admin; `wallet_cash` = efectivo por acreditación digital afuera.
     * `sobre_aparte` = efectivo que no entra en la caja.
     * Filas anteriores a 0039: aporte.
     */
    injectReason: text('inject_reason', { enum: ['aporte', 'wallet_cash', 'sobre_aparte'] }).default('aporte'),
    /**
     * Solo `sobre_aparte`: % y pesos enteros de recargo que se queda el local.
     * `amount` sigue siendo el efectivo que va al sobre; lo acreditado = amount − recargo.
     * Null = ingreso de antes del recargo (se lee como sin recargo).
     */
    surchargePercent: integer('surcharge_percent'),
    surchargeAmount: integer('surcharge_amount'),
    /**
     * Anulado al corregir un turno cerrado. El gasto queda a la vista, tachado,
     * y no suma. Null = vigente.
     */
    voidedAt: text('voided_at'),
    voidedBy: text('voided_by'),
    voidedByName: text('voided_by_name'),
    voidedReason: text('voided_reason'),
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    syncedAt: text('synced_at'),
  },
  table => [
    index('idx_expenses_shift').on(table.shiftId),
    index('idx_expenses_provider').on(table.providerId),
  ]
)

// ---------------------------------------------------------------------------
// Billetes del relevo (cierre / apertura / snapshot de lo esperado)
// ---------------------------------------------------------------------------
export const billDenominations = sqliteTable(
  'bill_denominations',
  {
    id: text('id').primaryKey(),
    shiftId: text('shift_id')
      .notNull()
      .references(() => shifts.id),
    denomination: integer('denomination').notNull(),
    quantity: integer('quantity').notNull(),
    subtotal: real('subtotal').notNull(),
    /**
     * `closing` = lo que dejó este turno.
     * `opening` = lo que encontró al abrir.
     * `expected` = snapshot inmutable de lo que dejó el anterior (auditoría).
     * Filas anteriores a 0042: closing.
     */
    kind: text('kind', { enum: ['closing', 'opening', 'expected'] }).notNull().default('closing'),
  },
  table => [index('idx_bill_denoms_shift_kind').on(table.shiftId, table.kind)],
)

// ---------------------------------------------------------------------------
// Ingreso de mercadería por producto (Fase 8 — no usar en v1.0).
// El puente operativo es `merchandise_intakes`.
// ---------------------------------------------------------------------------
export const stockEntries = sqliteTable('stock_entries', {
  id: text('id').primaryKey(),
  storeId: text('store_id')
    .notNull()
    .references(() => stores.id),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  grossWeight: real('gross_weight'),
  trimWeight: real('trim_weight'),
  netWeight: real('net_weight').notNull(),
  supplier: text('supplier'),
  entryDate: text('entry_date').notNull(),
  notes: text('notes'),
  createdBy: text('created_by')
    .notNull()
    .references(() => users.id),
  syncedAt: text('synced_at'),
})

// ---------------------------------------------------------------------------
// Pedidos
// ---------------------------------------------------------------------------
export const orders = sqliteTable(
  'orders',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    customerName: text('customer_name').notNull(),
    phone: text('phone'),
    items: text('items').notNull(),
    pickupDate: text('pickup_date').notNull(),
    /** Slot horario opcional: 'morning' | 'afternoon' | 'specific' */
    timeSlot: text('time_slot', { enum: ['morning', 'afternoon', 'specific'] }),
    /** Hora específica (HH:MM) solo cuando timeSlot='specific' */
    pickupTime: text('pickup_time'),
    /** Pedido marcado como prioritario/importante */
    priority: integer('priority', { mode: 'boolean' }).notNull().default(false),
    status: text('status', { enum: ['pending', 'ready', 'delivered', 'cancelled'] }).notNull(),
    notes: text('notes'),
    depositAmount: real('deposit_amount').notNull().default(0),
    /** Legado: medio de pago único. Usar depositPayments para multi-método. */
    depositMethod: text('deposit_method', { enum: ['cash', 'debit', 'wallet', 'credit'] }),
    /** JSON: Array<{method: 'cash'|'debit'|'wallet'|'credit', amount: number}> */
    depositPayments: text('deposit_payments'),
    depositShiftId: text('deposit_shift_id').references(() => shifts.id),
    /**
     * Seña devuelta en el mismo turno en que entró: queda anulada. `depositShiftId`
     * pasa a null (así no la suma ningún total, tampoco el celu) y el turno queda acá.
     */
    depositRefundedAt: text('deposit_refunded_at'),
    depositRefundedByName: text('deposit_refunded_by_name'),
    depositRefundedShiftId: text('deposit_refunded_shift_id'),
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    updatedAt: text('updated_at'),
    updatedBy: text('updated_by').references(() => users.id),
    /** ISO timestamp de cuando se marcó como listo */
    readyAt: text('ready_at'),
    /** userId o firebaseUid del carnicero que marcó listo */
    readyBy: text('ready_by'),
    /** Nombre denormalizado (el carnicero puede no tener fila en users) */
    readyByName: text('ready_by_name'),
    /** JSON: Array<{productId,name,unit,pluNumber?,estimatedQty}> */
    budgetItems: text('budget_items'),
    syncedAt: text('synced_at'),
  },
  table => [
    index('idx_orders_store_pickup').on(table.storeId, table.pickupDate),
    index('idx_orders_shift').on(table.depositShiftId),
  ]
)

// ---------------------------------------------------------------------------
// Deuda a proveedores (ledger de eventos)
// ---------------------------------------------------------------------------
export const providerDebtEvents = sqliteTable(
  'provider_debt_events',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    /** FK a la entidad proveedor (sincronizable). Nullable para eventos migrados. */
    providerId: text('provider_id').references(() => providers.id),
    /** Nombre del proveedor denormalizado (para queries simples sin join). */
    provider: text('provider').notNull(),
    /** 'debt' = nueva deuda generada al pagar menos de lo facturado; 'payment' = pago de deuda anterior */
    type: text('type', { enum: ['debt', 'payment'] }).notNull(),
    amount: real('amount').notNull(),
    /**
     * Gasto del mismo acto. Sin FK, igual que en la visita: en otra PC
     * el gasto puede no estar, y el id igual une el pago con esa visita.
     * Null en un pago que no salió de una visita (ajuste, compensación).
     */
    expenseId: text('expense_id'),
    /** null cuando el pago lo registra un admin fuera de turno (SETTLE_PROVIDER_DEBT). */
    shiftId: text('shift_id').references(() => shifts.id),
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    /**
     * Nota visible en el historial (ej. ajuste de admin).
     * En Firestore se sincroniza como `description` para coincidir con móvil.
     */
    notes: text('notes'),
    /**
     * Visita que corrige este evento. Null en todos los demás. Proveedores no
     * lo muestra aparte: queda dentro de la visita corregida.
     */
    correctsIntakeId: text('corrects_intake_id'),
    /**
     * Con `correctsIntakeId`: la corrección es del pago de deuda anterior de esa
     * visita, no de la mercadería. Proveedores la muestra como renglón propio.
     */
    correctsOldDebt: integer('corrects_old_debt', { mode: 'boolean' }).notNull().default(false),
    /** Venta cobrada a cuenta de este proveedor. Sin FK: la venta puede no estar en otra PC. */
    saleId: text('sale_id'),
    /** null = pendiente de push a Firestore; ISO string = ya sincronizado. */
    syncedAt: text('synced_at'),
  },
  table => [
    index('idx_provider_debt_store_provider').on(table.storeId, table.provider),
    index('idx_provider_debt_provider_id').on(table.providerId, table.storeId),
  ]
)

/**
 * Movimientos de proveedor borrados en esta PC que todavía hay que marcar
 * borrados en la nube. Se reintenta en cada subida hasta que sale; mientras
 * tanto, esta PC no vuelve a bajar ese movimiento.
 */
export const providerDebtEventRemoteDeletes = sqliteTable('provider_debt_event_remote_deletes', {
  eventId: text('event_id').primaryKey(),
  createdAt: text('created_at').notNull(),
})

/**
 * Último saldo confirmado por la nube, por proveedor o cliente y local.
 * Sin internet, el saldo es este más lo que esta PC todavía no subió.
 */
export const debtBalanceSnapshots = sqliteTable(
  'debt_balance_snapshots',
  {
    kind: text('kind', { enum: ['provider', 'customer'] }).notNull(),
    entityId: text('entity_id').notNull(),
    storeId: text('store_id').notNull(),
    balance: real('balance').notNull(),
    confirmedAt: text('confirmed_at').notNull(),
  },
  table => [
    primaryKey({ columns: [table.kind, table.entityId, table.storeId] }),
  ],
)

// ---------------------------------------------------------------------------
// Empleados / carniceros (sin cuenta Firebase — solo nombre)
// ---------------------------------------------------------------------------
export const employees = sqliteTable('employees', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  /** Sueldo semanal en pesos enteros. */
  weeklyWage: integer('weekly_wage').notNull().default(0),
  /**
   * 'butcher' = carnicero (alta en Personal).
   * 'cashier' = ficha de sueldo/vales de una cajera (cuenta Firebase aparte).
   */
  kind: text('kind', { enum: ['butcher', 'cashier'] }).notNull().default('butcher'),
  /** Local habitual (null = aparece en ambos). Solo filtra listas operativas. */
  homeStoreId: text('home_store_id'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
  /** Firebase UID de la cuenta de acceso celular (solo carniceros con acceso). null = sin cuenta. */
  firebaseUid: text('firebase_uid'),
  /** null = pendiente de push a Firestore (maestro compartido entre PCs). */
  syncedAt: text('synced_at'),
})

// ---------------------------------------------------------------------------
// Asistencia (un registro por empleado por fecha)
// ---------------------------------------------------------------------------
export const attendance = sqliteTable(
  'attendance',
  {
    id: text('id').primaryKey(),
    employeeId: text('employee_id')
      .notNull()
      .references(() => employees.id),
    /** YYYY-MM-DD */
    date: text('date').notNull(),
    status: text('status', {
      enum: ['present', 'absent', 'late', 'early_departure'],
    }).notNull(),
    note: text('note'),
    recordedBy: text('recorded_by')
      .notNull()
      .references(() => users.id),
    /** Local donde se marcó. null = registros anteriores a 0034. */
    storeId: text('store_id'),
    createdAt: text('created_at').notNull(),
    /** null = pendiente de push a Firestore. */
    syncedAt: text('synced_at'),
  },
  table => [
    uniqueIndex('idx_attendance_employee_date').on(table.employeeId, table.date),
    index('idx_attendance_date').on(table.date),
  ],
)

// ---------------------------------------------------------------------------
// Vales / adelantos de salario (salida de efectivo durante el turno)
// ---------------------------------------------------------------------------
export const employeeVales = sqliteTable(
  'employee_vales',
  {
    id: text('id').primaryKey(),
    employeeId: text('employee_id')
      .notNull()
      .references(() => employees.id),
    shiftId: text('shift_id').references(() => shifts.id),
    amount: integer('amount').notNull(),
    description: text('description'),
    /**
     * Items del vale en formato JSON (ValeItem[]). null = adelanto en efectivo sin productos.
     */
    items: text('items'),
    /** Vale en mercadería de carnicero con descuento: % aplicado y pesos descontados. */
    discountPercent: integer('discount_percent'),
    discountAmount: integer('discount_amount'),
    paidAt: text('paid_at').notNull(),
    recordedBy: text('recorded_by')
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull(),
    syncedAt: text('synced_at'),
    cancelledAt: text('cancelled_at'),
    cancelledBy: text('cancelled_by').references(() => users.id),
  },
  table => [index('idx_employee_vales_employee').on(table.employeeId, table.paidAt)],
)

// ---------------------------------------------------------------------------
// Pagos de salario semanal
// ---------------------------------------------------------------------------
export const salaryPayments = sqliteTable(
  'salary_payments',
  {
    id: text('id').primaryKey(),
    employeeId: text('employee_id')
      .notNull()
      .references(() => employees.id),
    shiftId: text('shift_id').references(() => shifts.id),
    amount: integer('amount').notNull(),
    /** YYYY-MM-DD — lunes de esa semana. */
    weekStart: text('week_start').notNull(),
    valesDeducted: integer('vales_deducted').notNull().default(0),
    netPaid: integer('net_paid').notNull(),
    /** Nota opcional (ej. “le pagué menos porque llegó tarde”). */
    notes: text('notes'),
    /** JSON: vales descontados al momento del pago. No se reescribe si después anulan uno. */
    valesSnapshot: text('vales_snapshot'),
    recordedBy: text('recorded_by')
      .notNull()
      .references(() => users.id),
    paidAt: text('paid_at').notNull(),
    syncedAt: text('synced_at'),
    /** Gasto «Salario: …» que sacó la plata de la caja (null si el neto fue 0). */
    expenseId: text('expense_id'),
    /** Anulado: el pago queda a la vista, tachado, y la semana vuelve a pendiente. */
    voidedAt: text('voided_at'),
    voidedBy: text('voided_by'),
    voidedByName: text('voided_by_name'),
    voidReason: text('void_reason'),
  },
  table => [
    // Un solo pago vigente por empleado y semana; los anulados no cuentan.
    uniqueIndex('idx_salary_payments_employee_week').on(table.employeeId, table.weekStart).where(sql`voided_at IS NULL`),
  ],
)

// ---------------------------------------------------------------------------
// Conteo dominical de stock (snapshot por local y fecha)
// ---------------------------------------------------------------------------
export const stockCounts = sqliteTable(
  'stock_counts',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    /** YYYY-MM-DD */
    countDate: text('count_date').notNull(),
    recordedBy: text('recorded_by')
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull(),
    /** draft = en curso; final = confirmado (sigue editable). */
    status: text('status', { enum: ['draft', 'final'] }).notNull().default('final'),
    updatedAt: text('updated_at'),
    /** Snapshot de ítems al primer finalize (para mostrar ediciones posteriores). */
    originalItems: text('original_items'),
    lastEditedBy: text('last_edited_by'),
    lastEditedAt: text('last_edited_at'),
    /** null = pendiente de subir. 'before-cloud' = de antes de subirse a la nube; no viaja salvo que se corrija. */
    syncedAt: text('synced_at'),
    /** Hora del servidor de la copia bajada; marca desde dónde leer la próxima vez. */
    cloudStamp: text('cloud_stamp'),
  },
  table => [
    index('idx_stock_counts_store_date').on(table.storeId, table.countDate),
    uniqueIndex('idx_stock_counts_one_draft').on(table.storeId).where(sql`${table.status} = 'draft'`),
  ],
)

export const stockCountItems = sqliteTable(
  'stock_count_items',
  {
    id: text('id').primaryKey(),
    stockCountId: text('stock_count_id')
      .notNull()
      .references(() => stockCounts.id),
    /** Número interno del producto: no cambia aunque cambie el PLU. Null en los conteos viejos. */
    catalogProductId: text('catalog_product_id'),
    /** PLU del producto al momento del conteo. */
    productId: integer('product_id').notNull(),
    productName: text('product_name').notNull(),
    /** Cantidad en gramos (null si el producto no se cuenta por kg). 0 = se contó y no queda. */
    quantityKg: integer('quantity_kg'),
    quantityUnits: integer('quantity_units'),
    notes: text('notes'),
    /** Cuándo se contó este renglón (ISO). Interno: para saber qué se vendió después. */
    countedAt: text('counted_at'),
  },
  table => [index('idx_stock_count_items_count').on(table.stockCountId)],
)

// ---------------------------------------------------------------------------
// Auditoría de la regla de descuento por efectivo (por local).
// No se replica como colección infinita en Firestore: el doc de stores
// lleva las últimas N entradas embebidas.
// ---------------------------------------------------------------------------
export const cashDiscountAudits = sqliteTable(
  'cash_discount_audits',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    actorUserId: text('actor_user_id').notNull(),
    actorName: text('actor_name').notNull(),
    createdAt: text('created_at').notNull(),
    previousMinAmount: integer('previous_min_amount').notNull(),
    previousPercent: integer('previous_percent').notNull(),
    nextMinAmount: integer('next_min_amount').notNull(),
    nextPercent: integer('next_percent').notNull(),
    /**
     * 'cash' = descuento en efectivo; 'butcher_vale' = vales de carniceros (percent = «si llega»);
     * 'digital_surcharge' = recargo del «Efectivo por digital» (solo percent).
     */
    kind: text('kind', { enum: ['cash', 'butcher_vale', 'digital_surcharge'] }).notNull().default('cash'),
    /** Solo 'butcher_vale': % «si no llega». */
    previousPercentBelow: integer('previous_percent_below'),
    nextPercentBelow: integer('next_percent_below'),
  },
  table => [index('idx_cash_discount_audits_store').on(table.storeId, table.createdAt)],
)

// ---------------------------------------------------------------------------
// Cebo del turno (kg + nota). En pantalla se dice sebo.
// sale_id apunta a la venta si hubo cobro. Sin FK: el id puede llegar por
// sync antes que la fila de sales. Sin importe, sale_id queda null y no mueve caja.
// ---------------------------------------------------------------------------
export const ceboEntries = sqliteTable(
  'cebo_entries',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    shiftId: text('shift_id')
      .notNull()
      .references(() => shifts.id),
    /** Kilos de sebo. Puede ser 0 si la entrega fue solo de huesos. */
    quantityKg: real('quantity_kg').notNull(),
    bonesKg: real('bones_kg').notNull().default(0),
    notes: text('notes'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedBy: text('updated_by').references(() => users.id),
    updatedAt: text('updated_at'),
    syncedAt: text('synced_at'),
    saleId: text('sale_id'),
  },
  table => [
    index('idx_cebo_shift').on(table.shiftId, table.createdAt),
    index('idx_cebo_store_created').on(table.storeId, table.createdAt),
  ],
)

/** Semanas de sebo ya bajadas de la nube para el Resumen (como `merch_week_pulls`). */
export const ceboWeekPulls = sqliteTable(
  'cebo_week_pulls',
  {
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    weekStartIso: text('week_start_iso').notNull(),
    pulledAt: text('pulled_at').notNull(),
  },
  table => [
    primaryKey({ columns: [table.storeId, table.weekStartIso] }),
  ],
)

// ---------------------------------------------------------------------------
// Libro de ingreso de mercadería (puente; no es stock por corte).
// Encabezado = una entrega. Líneas = hechos agregables (rubro + kg/u + fecha).
// Rubros de toda la licencia, editables por el admin.
// ---------------------------------------------------------------------------
export const merchandiseIntakeRubros = sqliteTable(
  'merchandise_intake_rubros',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    template: text('template', {
      enum: ['pieces_weight', 'packs', 'weight', 'count'],
    }).notNull(),
    packContents: integer('pack_contents'),
    packTareKg: real('pack_tare_kg'),
    packLabel: text('pack_label'),
    sortOrder: integer('sort_order').notNull(),
    archivedAt: text('archived_at'),
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by'),
    updatedAt: text('updated_at'),
    updatedBy: text('updated_by'),
    syncedAt: text('synced_at'),
  },
  table => [index('idx_merch_rubro_sort').on(table.sortOrder, table.name)],
)

export const merchandiseIntakes = sqliteTable(
  'merchandise_intakes',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    shiftId: text('shift_id')
      .notNull()
      .references(() => shifts.id),
    notes: text('notes'),
    paymentKind: text('payment_kind', { enum: ['none', 'paid_now', 'on_account'] }).notNull(),
    paidAmount: integer('paid_amount').notNull().default(0),
    debtAmount: integer('debt_amount').notNull().default(0),
    /**
     * Entregado de más al corregir la visita: queda a favor con ese proveedor.
     * Sale de la caja junto con lo pagado. 0 si nunca pasó.
     */
    overpaidAmount: integer('overpaid_amount').notNull().default(0),
    providerId: text('provider_id').references(() => providers.id),
    providerName: text('provider_name'),
    /** Gasto del mismo acto; sin FK para no bloquear ediciones en Gastos. */
    expenseId: text('expense_id'),
    /** `draft` = visita en curso (no sync). `confirmed` = hecho cerrado. */
    status: text('status', { enum: ['draft', 'confirmed'] }).notNull().default('confirmed'),
    /** JSON del formulario en curso (renglones incompletos). Null si está confirmado. */
    draftJson: text('draft_json'),
    createdBy: text('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull(),
    updatedBy: text('updated_by').references(() => users.id),
    updatedAt: text('updated_at'),
    syncedAt: text('synced_at'),
    /** Reintento de la misma confirmación. Null en visitas anteriores. */
    clientRequestId: text('client_request_id'),
    /** cash mueve la caja. digital baja la deuda y no mueve la caja. */
    paymentChannel: text('payment_channel', { enum: ['cash', 'digital'] }).notNull().default('cash'),
    /**
     * Cómo era la visita al confirmarla, antes de la primera corrección (JSON:
     * renglones, pagado, deuda y total). Null si nunca se corrigió.
     */
    originalJson: text('original_json'),
    /** Última corrección o anulación. Null si nunca se corrigió. */
    revisedAt: text('revised_at'),
    revisedBy: text('revised_by'),
    /** Nombre guardado en el momento: otra PC no puede leer el perfil de esa cajera. */
    revisedByName: text('revised_by_name'),
    revisionReason: text('revision_reason'),
    /** Anulada: sin renglones y en $0. Se sigue mostrando, marcada. */
    voided: integer('voided', { mode: 'boolean' }).notNull().default(false),
    /**
     * Deuda con el proveedor en el local de la visita, justo antes y justo
     * después de cargarla (negativo = a favor). Foto del momento: no se
     * recalcula con lo que pase después, salvo la corrección de esta visita.
     * Null en visitas anteriores a guardarla.
     */
    debtBefore: integer('debt_before'),
    debtAfter: integer('debt_after'),
    /** false: el saldo no estaba confirmado por la nube (sin internet). */
    debtConfirmed: integer('debt_confirmed', { mode: 'boolean' }),
  },
  table => [
    index('idx_merch_intake_shift').on(table.shiftId, table.createdAt),
    index('idx_merch_intake_store_created').on(table.storeId, table.createdAt),
    uniqueIndex('idx_merch_intake_client_request').on(table.clientRequestId),
  ],
)

export const merchandiseIntakeLines = sqliteTable(
  'merchandise_intake_lines',
  {
    id: text('id').primaryKey(),
    intakeId: text('intake_id')
      .notNull()
      .references(() => merchandiseIntakes.id, { onDelete: 'cascade' }),
    rubroId: text('rubro_id').notNull(),
    rubroName: text('rubro_name').notNull(),
    template: text('template', {
      enum: ['pieces_weight', 'packs', 'weight', 'count'],
    }).notNull(),
    sortOrder: integer('sort_order').notNull(),
    packLabel: text('pack_label'),
    count: integer('count').notNull(),
    packContents: integer('pack_contents'),
    packTareKg: real('pack_tare_kg'),
    hasIce: integer('has_ice', { mode: 'boolean' }).notNull().default(false),
    grossKg: real('gross_kg'),
    netKg: real('net_kg'),
    unitCount: integer('unit_count'),
    kgPerUnit: real('kg_per_unit'),
    weightsJson: text('weights_json'),
    productId: text('product_id'),
    nameKey: text('name_key'),
    costUnit: text('cost_unit'),
    unitCost: real('unit_cost').notNull().default(0),
    costTotal: integer('cost_total').notNull().default(0),
    packCount: integer('pack_count'),
    /** Kilos que trae cada envase según la boleta (bolsa de 5 kg). Null si no se anotó. */
    packKg: real('pack_kg'),
    /** null = histórico: un kilo por cajón, no un peso total. */
    weighMode: text('weigh_mode'),
    /** null en filas viejas: se cobra si hay importe. */
    moneyRole: text('money_role'),
    notForSale: integer('not_for_sale', { mode: 'boolean' }).notNull().default(false),
  },
  table => [
    index('idx_merch_line_intake').on(table.intakeId, table.sortOrder),
    index('idx_merch_line_rubro').on(table.rubroId),
  ],
)

/**
 * Marca de que esta PC ya bajó los ingresos de un local en esa semana.
 * Semana actual se vuelve a pedir igual. Semana cerrada con marca no va a la red.
 */
export const merchWeekPulls = sqliteTable(
  'merch_week_pulls',
  {
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    weekStartIso: text('week_start_iso').notNull(),
    pulledAt: text('pulled_at').notNull(),
  },
  table => [
    primaryKey({ columns: [table.storeId, table.weekStartIso] }),
  ],
)

/**
 * Turnos de resumen ya bajados, por local y semana.
 * La semana en curso no se marca: al entrar se vuelve a pedir.
 */
/**
 * Semanas cuyas correcciones ya se bajaron de la nube para el Resumen.
 * Vale solo si se bajó cuando ya no se podía corregir ningún turno de esa semana.
 */
export const revisionWeekPulls = sqliteTable(
  'revision_week_pulls',
  {
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    weekStartIso: text('week_start_iso').notNull(),
    pulledAt: text('pulled_at').notNull(),
  },
  table => [
    primaryKey({ columns: [table.storeId, table.weekStartIso] }),
  ],
)

export const summaryWeekPulls = sqliteTable(
  'summary_week_pulls',
  {
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    weekStartIso: text('week_start_iso').notNull(),
    pulledAt: text('pulled_at').notNull(),
  },
  table => [
    primaryKey({ columns: [table.storeId, table.weekStartIso] }),
  ],
)

/** Copia local de la ficha que el resumen mostró. No es el turno operativo. */
export const summaryShiftCache = sqliteTable(
  'summary_shift_cache',
  {
    id: text('id').primaryKey(),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id),
    cashierName: text('cashier_name').notNull(),
    shiftType: text('shift_type', { enum: ['morning', 'evening'] }).notNull(),
    startedAt: text('started_at').notNull(),
    closedAt: text('closed_at'),
    openingCash: real('opening_cash').notNull(),
    cashLeft: real('cash_left'),
    deliveredAmount: real('delivered_amount'),
    soldTotal: real('sold_total'),
    cashTotal: real('cash_total'),
    cardWalletTotal: real('card_wallet_total'),
    debtTotal: real('debt_total'),
    expenseTotal: real('expense_total'),
    contributionTotal: real('contribution_total'),
    walletCashTotal: real('wallet_cash_total'),
    debitTotal: real('debit_total'),
    walletTotal: real('wallet_total'),
    creditTotal: real('credit_total'),
    moneySnapshottedAt: text('money_snapshotted_at'),
    /** 24 montos por hora civil. Null = sin dato. */
    soldHoursJson: text('sold_hours_json'),
    /** Copia del número de la ficha. Null = esa semana no lo traía. */
    providerExpenseTotal: real('provider_expense_total'),
    /** Copia del sobre. Null = la ficha no lo tenía. 0 es un dato. */
    sobreAparteTotal: real('sobre_aparte_total'),
    /**
     * Ventas cobradas «a cuenta de proveedor»: bajaron la deuda con un proveedor.
     * No es efectivo ni tarjeta. Null = la ficha no lo tiene. 0 es un dato.
     */
    providerAccountTotal: real('provider_account_total'),
    /** Copia de ventas con precio fuera de la lista. Null = la ficha no lo tenía. */
    priceChangedSales: integer('price_changed_sales'),
  },
  table => [
    index('idx_summary_shift_cache_store').on(table.storeId, table.startedAt),
  ],
)

/** Último costo de compra por proveedor + producto (no es el precio de venta). */
export const providerPurchasePrices = sqliteTable(
  'provider_purchase_prices',
  {
    providerId: text('provider_id')
      .notNull()
      .references(() => providers.id),
    productKey: text('product_key').notNull(),
    name: text('name').notNull(),
    costUnit: text('cost_unit', { enum: ['kg', 'unit', 'pack'] }).notNull(),
    unitCost: real('unit_cost').notNull(),
    /** 1 cajón = N. No entra en la cuenta. Null si no hay equivalencia. */
    packContents: integer('pack_contents'),
    /** 1 bolsa = N kg, en lo que se vende por kilo. Null si no se anotó. */
    packKg: real('pack_kg'),
    /** Nombre del envase (bolsa, caja, cajón). Null en lo viejo. */
    packLabel: text('pack_label'),
    /** each | total. Null si no se pesa. */
    weighMode: text('weigh_mode'),
    /** Insumo que se compra y no se vende (pan rallado): la próxima visita lo ofrece así. */
    notForSale: integer('not_for_sale', { mode: 'boolean' }).notNull().default(false),
    updatedAt: text('updated_at').notNull(),
    syncedAt: text('synced_at'),
  },
  table => [
    primaryKey({ columns: [table.providerId, table.productKey] }),
    index('idx_purchase_price_provider').on(table.providerId),
  ],
)

/**
 * Gastos ya leídos para un turno de una semana cerrada.
 * La semana en curso no se guarda: cada vez que se pide, se vuelve a leer.
 */
export const summaryExpenseCache = sqliteTable('summary_expense_cache', {
  shiftId: text('shift_id').primaryKey(),
  storeId: text('store_id')
    .notNull()
    .references(() => stores.id),
  weekStartIso: text('week_start_iso').notNull(),
  linesJson: text('lines_json').notNull(),
  pulledAt: text('pulled_at').notNull(),
})

/**
 * Movimiento de mercadería entre locales. No es compra, gasto ni deuda.
 * created_by no referencia users: un admin no tiene fila en esa tabla.
 */
/**
 * Control de talones de un turno (parte 3 de docs/CONTROL_DE_TALONES.md).
 * Uno por turno: volver a abrirlo es seguir o corregir el mismo.
 * `entries_json` es el borrador (cada talón escaneado, con lo que respondió la
 * cajera); se guarda en el momento, así cerrar la ventana es pausar.
 * `summary_json` es lo que va al turno en la nube al tocar «Terminar».
 * Sin FK al turno: en la PC de un jefe el turno puede no estar en SQLite.
 */
export const talonControls = sqliteTable('talon_controls', {
  shiftId: text('shift_id').primaryKey(),
  storeId: text('store_id'),
  status: text('status', { enum: ['draft', 'done'] }).notNull().default('draft'),
  entriesJson: text('entries_json').notNull().default('[]'),
  summaryJson: text('summary_json'),
  startedBy: text('started_by').notNull(),
  startedByName: text('started_by_name'),
  startedAt: text('started_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  /** Null = el resumen todavía no subió a la nube. */
  syncedAt: text('synced_at'),
})

/**
 * Correcciones de un turno cerrado (B3). La ficha sellada no se reescribe:
 * cada corrección queda acá con motivo, quién, cuándo, y cómo estaba y cómo quedó.
 * Sin FK al turno: una corrección hecha en otra PC puede llegar antes que el turno.
 */
export const shiftRevisions = sqliteTable(
  'shift_revisions',
  {
    id: text('id').primaryKey(),
    shiftId: text('shift_id').notNull(),
    storeId: text('store_id').notNull(),
    kind: text('kind', { enum: ['close', 'void_sale', 'add_sale', 'add_expense', 'void_expense', 'visit', 'sale_method'] }).notNull(),
    reason: text('reason').notNull(),
    /** Cómo estaba, en un texto corto. Null si no aplica (un gasto agregado). */
    beforeText: text('before_text'),
    /** Cómo quedó, en un texto corto. */
    afterText: text('after_text'),
    /** Venta, gasto o visita que se corrigió. */
    refId: text('ref_id'),
    createdBy: text('created_by').notNull(),
    createdByName: text('created_by_name'),
    createdAt: text('created_at').notNull(),
    /**
     * Cuánto movió en la plata del turno (JSON de `ShiftMoneyDelta`). El Resumen
     * lo suma encima de la ficha sellada. Null = corrección vieja sin calcular.
     */
    moneyDeltaJson: text('money_delta_json'),
    syncedAt: text('synced_at'),
  },
  table => [index('idx_shift_revisions_shift').on(table.shiftId, table.createdAt)],
)

/**
 * Entrega parcial: plata que un jefe retira de la caja durante el turno,
 * antes del cierre. Baja el efectivo en caja; al cerrar se suma a lo entregado.
 */
export const shiftCashDeliveries = sqliteTable(
  'shift_cash_deliveries',
  {
    id: text('id').primaryKey(),
    shiftId: text('shift_id').notNull(),
    storeId: text('store_id').notNull(),
    amount: real('amount').notNull(),
    /** A quién se le entregó o por qué. Opcional. */
    notes: text('notes'),
    createdBy: text('created_by').notNull(),
    createdByName: text('created_by_name'),
    createdAt: text('created_at').notNull(),
    voidedAt: text('voided_at'),
    voidedByName: text('voided_by_name'),
    voidedReason: text('voided_reason'),
  },
  table => [index('idx_shift_cash_deliveries_shift').on(table.shiftId, table.createdAt)],
)

export const storeTransfers = sqliteTable(
  'store_transfers',
  {
    id: text('id').primaryKey(),
    productName: text('product_name').notNull(),
    /** Producto elegido del catálogo. null en los envíos de antes, que solo tienen el nombre. */
    productId: text('product_id'),
    /** PLU del producto el día del envío: los números se pueden mover después. */
    pluNumber: integer('plu_number'),
    quantity: real('quantity').notNull(),
    unit: text('unit', { enum: ['kg', 'u', 'cajon'] }).notNull(),
    fromStoreId: text('from_store_id')
      .notNull()
      .references(() => stores.id),
    toStoreId: text('to_store_id')
      .notNull()
      .references(() => stores.id),
    occurredAt: text('occurred_at').notNull(),
    notes: text('notes'),
    estimatedValue: integer('estimated_value'),
    status: text('status', { enum: ['pending', 'confirmed', 'cancelled'] }).notNull(),
    receivedQuantity: real('received_quantity'),
    hasDifference: integer('has_difference', { mode: 'boolean' }).notNull().default(false),
    confirmedAt: text('confirmed_at'),
    confirmedBy: text('confirmed_by'),
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by').notNull(),
    updatedAt: text('updated_at'),
    updatedBy: text('updated_by'),
    syncedAt: text('synced_at'),
  },
  table => [
    index('idx_store_transfers_status_occurred').on(table.status, table.occurredAt),
    index('idx_store_transfers_from_occurred').on(table.fromStoreId, table.occurredAt),
    index('idx_store_transfers_to_occurred').on(table.toStoreId, table.occurredAt),
  ],
)
