/**
 * Constantes de canales IPC.
 * Centralizar aquí previene typos y facilita auditoría.
 */
export const IPC = {
  // App info
  GET_APP_INFO: 'ipc:get-app-info',
  /** El usuario pidió cerrar la ventana (Alt+F4 o la X). */
  APP_QUIT_REQUESTED: 'ipc:app-quit-requested',
  CONFIRM_APP_QUIT: 'ipc:confirm-app-quit',
  /** Copia una imagen de la ventana al portapapeles. */
  COPY_SCREEN_IMAGE: 'ipc:copy-screen-image',
  GET_INIT_STATUS: 'ipc:get-init-status',

  // Hardware status
  GET_HARDWARE_STATUS: 'ipc:get-hardware-status',
  HARDWARE_STATUS_CHANGE: 'ipc:hardware-status-change',  // push main → renderer

  // Configuración de hardware
  GET_HARDWARE_CONFIG: 'ipc:get-hardware-config',
  SET_HARDWARE_CONFIG: 'ipc:set-hardware-config',
  KRETZ_DETECT_PORT: 'ipc:kretz-detect-port',

  // Turnos
  GET_ACTIVE_SHIFT: 'ipc:get-active-shift',
  GET_STORE_OPEN_SHIFT: 'ipc:get-store-open-shift',
  GET_USER_OPEN_SHIFT: 'ipc:get-user-open-shift',
  GET_CASH_HANDOVER: 'ipc:get-cash-handover',
  OPEN_SHIFT: 'ipc:open-shift',
  GET_SHIFT_SUMMARY: 'ipc:get-shift-summary',
  CLOSE_SHIFT: 'ipc:close-shift',
  FORCE_CLOSE_OPEN_SHIFT: 'ipc:force-close-open-shift',
  /** Cierra un turno abierto ajeno escribiendo solo quedó / se retiró. Cajera del local o admin. */
  CLOSE_OTHER_SHIFT: 'ipc:close-other-shift',
  /** Corrige quedó / se retiró de un turno ya cerrado. Solo admin. No toca el turno siguiente. */
  CORRECT_SHIFT_CLOSE: 'ipc:correct-shift-close',
  LIST_SHIFT_REVISIONS: 'ipc:list-shift-revisions',
  VOID_CLOSED_SHIFT_SALE: 'ipc:void-closed-shift-sale',
  ADD_CLOSED_SHIFT_SALE: 'ipc:add-closed-shift-sale',
  TALON_CONTROL_GET: 'ipc:talon-control-get',
  TALON_CONTROL_SAVE: 'ipc:talon-control-save',
  TALON_CONTROL_FINISH: 'ipc:talon-control-finish',
  TALON_CONTROL_SHIFTS: 'ipc:talon-control-shifts',
  ADD_CLOSED_SHIFT_EXPENSE: 'ipc:add-closed-shift-expense',
  VOID_CLOSED_SHIFT_EXPENSE: 'ipc:void-closed-shift-expense',
  /** Corrige el importe de un ingreso de un turno cerrado (anula el original y crea el corregido). */
  CORRECT_CLOSED_SHIFT_INJECT: 'ipc:correct-closed-shift-inject',
  /** Ingresos del turno abierto, para corregirlos o anularlos. */
  LIST_SHIFT_INJECTS: 'ipc:list-shift-injects',
  VOID_SHIFT_INJECT: 'ipc:void-shift-inject',
  CORRECT_SHIFT_INJECT: 'ipc:correct-shift-inject',
  /** Entrega parcial: un jefe retira plata de la caja durante el turno. */
  ADD_PARTIAL_DELIVERY: 'ipc:add-partial-delivery',
  LIST_PARTIAL_DELIVERIES: 'ipc:list-partial-deliveries',
  VOID_PARTIAL_DELIVERY: 'ipc:void-partial-delivery',
  SHIFT_INACTIVITY_WARNING: 'ipc:shift-inactivity-warning',   // push main → renderer
  /** Sesión offline revalidada con Firebase (push main → renderer). */
  OFFLINE_SESSION_UPGRADED: 'ipc:offline-session-upgraded',
  /** Cuenta deshabilitada o hash inválido al volver internet (push main → renderer). */
  OFFLINE_SESSION_REVOKED: 'ipc:offline-session-revoked',
  DISMISS_INACTIVITY_WARNING: 'ipc:dismiss-inactivity-warning',

  // Productos (catálogo local)
  GET_PRODUCTS: 'ipc:get-products',
  GET_PIECE_WEIGHTS: 'ipc:get-piece-weights',
  SET_PIECE_WEIGHTS: 'ipc:set-piece-weights',

  // Catálogo admin — CRUD de productos y precios (solo admins)
  GET_ALL_PRODUCTS: 'ipc:get-all-products',
  CREATE_PRODUCT: 'ipc:create-product',
  UPDATE_PRODUCT: 'ipc:update-product',
  SET_PRODUCT_PRICE: 'ipc:set-product-price',
  SET_PRODUCT_PRICES: 'ipc:set-product-prices',
  APPLY_PLU_MOVES: 'ipc:apply-plu-moves',
  SET_PRODUCT_AVAILABILITY: 'ipc:set-product-availability',
  GET_STORES: 'ipc:get-stores',
  GET_PRODUCT_PRICE_HISTORY: 'ipc:get-product-price-history',
  LIST_CATALOG_REVISIONS: 'ipc:list-catalog-revisions',
  RESTORE_CATALOG_REVISION: 'ipc:restore-catalog-revision',

  // ABM de cajeras (solo admins)
  LIST_CASHIERS: 'ipc:list-cashiers',
  CREATE_CASHIER: 'ipc:create-cashier',
  UPDATE_CASHIER: 'ipc:update-cashier',
  TOGGLE_CASHIER: 'ipc:toggle-cashier',
  DELETE_CASHIER: 'ipc:delete-cashier',

  // Ventas (POS)
  CREATE_SALE: 'ipc:create-sale',
  GET_SHIFT_SALES: 'ipc:get-shift-sales',
  CANCEL_SALE: 'ipc:cancel-sale',

  // Herramientas de desarrollo (solo APP_ENV=dev)
  DEV_GENERATE_SALES: 'ipc:dev-generate-sales',
  DEV_SEED_SHIFT_SAMPLE: 'ipc:dev-seed-shift-sample',
  DEV_SEED_CASH_STATUS_SAMPLE: 'ipc:dev-seed-cash-status-sample',
  DEV_SEED_WEEK_ORDERS: 'ipc:dev-seed-week-orders',
  // Prueba de la balanza Systel (solo APP_ENV=dev)
  SYSTEL_LIST_PORTS: 'ipc:systel-list-ports',
  SYSTEL_READ_SIGNATURE: 'ipc:systel-read-signature',
  SYSTEL_READ_CONFIG: 'ipc:systel-read-config',
  SYSTEL_READ_PLU: 'ipc:systel-read-plu',
  SYSTEL_TEST_PLU: 'ipc:systel-test-plu',

  // Gastos del turno
  REGISTER_EXPENSE: 'ipc:register-expense',
  REGISTER_CASH_INJECT: 'ipc:register-cash-inject',
  UPDATE_EXPENSE: 'ipc:update-expense',
  DELETE_EXPENSE: 'ipc:delete-expense',
  GET_SHIFT_EXPENSES: 'ipc:get-shift-expenses',
  GET_EXPENSE_CATEGORIES: 'ipc:get-expense-categories',

  // Descuento por pago en efectivo
  GET_CASH_DISCOUNT_RULE: 'ipc:get-cash-discount-rule',
  SET_CASH_DISCOUNT_RULE: 'ipc:set-cash-discount-rule',
  GET_CASH_MARGIN: 'ipc:get-cash-margin',
  SET_CASH_MARGIN: 'ipc:set-cash-margin',

  // Cebo del turno
  LIST_SHIFT_CEBO: 'ipc:list-shift-cebo',
  REGISTER_CEBO: 'ipc:register-cebo',
  UPDATE_CEBO: 'ipc:update-cebo',

  // Ingreso de mercadería (puente)
  LIST_SHIFT_MERCH: 'ipc:list-shift-merch',
  LIST_MERCH_WEEK: 'ipc:list-merch-week',
  REGISTER_MERCH_INTAKE: 'ipc:register-merch-intake',
  UPDATE_MERCH_INTAKE: 'ipc:update-merch-intake',
  GET_MERCH_VISIT_DRAFT: 'ipc:get-merch-visit-draft',
  SAVE_MERCH_VISIT_DRAFT: 'ipc:save-merch-visit-draft',
  DISCARD_MERCH_VISIT_DRAFT: 'ipc:discard-merch-visit-draft',
  CONFIRM_MERCH_VISIT: 'ipc:confirm-merch-visit',
  CORRECT_MERCH_VISIT: 'ipc:correct-merch-visit',
  SET_MEDIA_RES_DELIVERY_PAID: 'ipc:set-media-res-delivery-paid',
  GET_PROVIDER_PURCHASE_PRICES: 'ipc:get-provider-purchase-prices',
  LIST_MERCH_RUBROS: 'ipc:list-merch-rubros',
  CREATE_MERCH_RUBRO: 'ipc:create-merch-rubro',
  UPDATE_MERCH_RUBRO: 'ipc:update-merch-rubro',
  ARCHIVE_MERCH_RUBRO: 'ipc:archive-merch-rubro',
  UNARCHIVE_MERCH_RUBRO: 'ipc:unarchive-merch-rubro',

  // Transferencias entre locales. No son compras, gastos ni deuda.
  CREATE_STORE_TRANSFER: 'ipc:create-store-transfer',
  CONFIRM_STORE_TRANSFER: 'ipc:confirm-store-transfer',
  CANCEL_STORE_TRANSFER: 'ipc:cancel-store-transfer',
  LIST_STORE_TRANSFERS: 'ipc:list-store-transfers',
  GET_PENDING_STORE_TRANSFERS: 'ipc:get-pending-store-transfers',

  // Clientes de fiados (Fase 6 — creados durante el flujo de deuda)
  CREATE_CUSTOMER: 'ipc:create-customer',
  GET_CUSTOMERS: 'ipc:get-customers',
  UPDATE_CUSTOMER: 'ipc:update-customer',

  // Deudas / cuenta corriente (Fase 6)
  CREATE_DEBT: 'ipc:create-debt',
  /** Alta de cliente fiado con saldo inicial, sin venta. No reemplaza CREATE_DEBT. */
  CREATE_CUSTOMER_WITH_INITIAL_DEBT: 'ipc:create-customer-with-initial-debt',
  GET_DEBTS: 'ipc:get-debts',
  GET_CUSTOMER_BALANCE: 'ipc:get-customer-balance',
  ADD_DEBT_PAYMENT: 'ipc:add-debt-payment',
  CANCEL_DEBT: 'ipc:cancel-debt',
  /** Anular un cobro de fiado del turno abierto (con motivo). */
  VOID_DEBT_PAYMENT: 'ipc:void-debt-payment',

  // Clientes especiales (Fase 6 addendum — gestionados por admins, informativos)
  LIST_SPECIAL_CUSTOMERS: 'ipc:list-special-customers',
  CREATE_SPECIAL_CUSTOMER: 'ipc:create-special-customer',
  UPDATE_SPECIAL_CUSTOMER: 'ipc:update-special-customer',
  DELETE_SPECIAL_CUSTOMER: 'ipc:delete-special-customer',
  GET_SPECIAL_CUSTOMER_PRICES: 'ipc:get-special-customer-prices',
  SET_SPECIAL_CUSTOMER_PRICE: 'ipc:set-special-customer-price',
  DELETE_SPECIAL_CUSTOMER_PRICE: 'ipc:delete-special-customer-price',

  // Pedidos (Fase 7)
  CREATE_ORDER: 'ipc:create-order',
  LIST_ORDERS: 'ipc:list-orders',
  UPDATE_ORDER_STATUS: 'ipc:update-order-status',
  UPDATE_ORDER: 'ipc:update-order',
  DELETE_ORDER: 'ipc:delete-order',
  HARD_DELETE_ORDER: 'ipc:hard-delete-order',
  REFUND_ORDER_DEPOSIT: 'ipc:refund-order-deposit',
  CHARGE_ORDER: 'ipc:charge-order',

  // Gastos del turno — deuda a proveedores
  GET_PROVIDER_DEBT: 'ipc:get-provider-debt',
  /** Proveedores a los que algún local les debe. Cajera y admin. Sin leer la nube. */
  LIST_OWED_PROVIDERS: 'ipc:list-owed-providers',
  GET_PROVIDER_NAMES: 'ipc:get-provider-names',

  // Proveedores (entidades globales sincronizadas — Fase S1)
  LIST_PROVIDERS: 'ipc:list-providers',
  CREATE_PROVIDER: 'ipc:create-provider',
  UPDATE_PROVIDER: 'ipc:update-provider',
  SET_PROVIDER_INTAKE_KIND: 'ipc:set-provider-intake-kind',
  ARCHIVE_PROVIDER: 'ipc:archive-provider',
  UNARCHIVE_PROVIDER: 'ipc:unarchive-provider',
  DELETE_PROVIDER: 'ipc:delete-provider',
  GET_PROVIDERS_WITH_DEBT: 'ipc:get-providers-with-debt',
  GET_PROVIDER_DEBT_HISTORY: 'ipc:get-provider-debt-history',
  SETTLE_PROVIDER_DEBT: 'ipc:settle-provider-debt',
  RECORD_PROVIDER_LEDGER: 'ipc:record-provider-ledger',
  ADJUST_PROVIDER_DEBT: 'ipc:adjust-provider-debt',
  GET_STORE_LAST_SEEN: 'ipc:get-store-last-seen',
  COMPENSATE_PROVIDER_STORES: 'ipc:compensate-provider-stores',
  PAY_PROVIDER_FROM_SHIFT: 'ipc:pay-provider-from-shift',

  // Empleados / carniceros (Bloque D)
  LIST_EMPLOYEES: 'ipc:list-employees',
  CREATE_EMPLOYEE: 'ipc:create-employee',
  UPDATE_EMPLOYEE: 'ipc:update-employee',
  ARCHIVE_EMPLOYEE: 'ipc:archive-employee',
  UNARCHIVE_EMPLOYEE: 'ipc:unarchive-employee',
  GRANT_BUTCHER_ACCESS: 'ipc:grant-butcher-access',
  LIST_BUTCHER_LOGIN_EMAILS: 'ipc:list-butcher-login-emails',
  REVOKE_BUTCHER_ACCESS: 'ipc:revoke-butcher-access',

  // Asistencia (Bloque D)
  RECORD_ATTENDANCE: 'ipc:record-attendance',
  UPDATE_ATTENDANCE: 'ipc:update-attendance',
  LIST_ATTENDANCE: 'ipc:list-attendance',

  // Vales / adelantos (Bloque D)
  REGISTER_VALE: 'ipc:register-vale',
  LIST_VALES: 'ipc:list-vales',
  GET_WEEKLY_VALE_SUMMARY: 'ipc:get-weekly-vale-summary',
  CANCEL_VALE: 'ipc:cancel-vale',

  // Pago de salario semanal (Bloque D)
  PAY_WEEKLY_SALARY: 'ipc:pay-weekly-salary',
  LIST_SALARY_PAYMENTS: 'ipc:list-salary-payments',
  GET_REMOTE_SALARY_WEEK: 'ipc:get-remote-salary-week',
  VOID_SALARY_PAYMENT: 'ipc:void-salary-payment',

  // Conteo de stock (Bloque E)
  CREATE_STOCK_COUNT: 'ipc:create-stock-count',
  LIST_STOCK_COUNTS: 'ipc:list-stock-counts',
  GET_STOCK_COUNT_DETAIL: 'ipc:get-stock-count-detail',
  GET_DRAFT_STOCK_COUNT: 'ipc:get-draft-stock-count',
  DISCARD_STOCK_COUNT_DRAFT: 'ipc:discard-stock-count-draft',
  SYNC_STOCK_COUNTS: 'ipc:sync-stock-counts',

  // Historial completo (Fase 7 — solo admin)
  GET_HISTORY_SHIFTS: 'ipc:get-history-shifts',
  GET_HISTORY_SHIFT_DETAIL: 'ipc:get-history-shift-detail',
  /** Plata y medias reses de un local en un rango. Solo admin. */
  GET_ADMIN_SUMMARY: 'ipc:get-admin-summary',
  /** Gastos de los turnos que están en pantalla. Solo admin. */
  GET_SUMMARY_EXPENSES: 'ipc:get-summary-expenses',
  /** Deuda de fiado de un local, leída de la caché del login. Solo admin. */
  GET_ADMIN_FIADO_NOW: 'ipc:get-admin-fiado-now',
  /** Fiado nuevo y cobros de un local en un rango. Solo admin. */
  GET_PERIOD_FIADO: 'ipc:get-period-fiado',
  /** Nombres de clientes que ya están en la PC. Solo admin. */
  /** Una página del historial de un cliente. Solo admin. */
  GET_CUSTOMER_DEBT_HISTORY: 'ipc:get-customer-debt-history',
  GET_REMOTE_EMPLOYEE_VALES: 'ipc:get-remote-employee-vales',

  // Gestión de locales (multi-local)
  SELECT_STORE: 'ipc:select-store',
  CREATE_STORE: 'ipc:create-store',
  UPDATE_STORE: 'ipc:update-store',
  DELETE_STORE: 'ipc:delete-store',
  ARCHIVE_STORE: 'ipc:archive-store',
  UNARCHIVE_STORE: 'ipc:unarchive-store',

  // Auth / licencias
  ACTIVATE_INSTALLATION: 'ipc:activate-installation',
  LOGIN: 'ipc:login',
  LOGIN_CASHIER: 'ipc:login-cashier',
  LOGIN_ADMIN: 'ipc:login-admin',
  LOGOUT: 'ipc:logout',
  SEND_PASSWORD_RESET: 'ipc:send-password-reset',
  CHANGE_PASSWORD: 'ipc:change-password',

  /** Re-sincroniza stores/empleados/catálogo desde Firestore sin cerrar sesión. */
  REFRESH_REMOTE_DATA: 'ipc:refresh-remote-data',


  // Gestión de PLUs (balanza KRETZ)
  KRETZ_TEST_LINK: 'ipc:kretz-test-link',
  KRETZ_SEND_PLU: 'ipc:kretz-send-plu',
  KRETZ_DELETE_PLU: 'ipc:kretz-delete-plu',
  KRETZ_READ_PLU: 'ipc:kretz-read-plu',
  KRETZ_READ_PLU_COUNT: 'ipc:kretz-read-plu-count',

  // Carga masiva del catálogo a la balanza (cajera o admin; balanza conectada)
  KRETZ_SYNC_CATALOG: 'ipc:kretz-sync-catalog',
  KRETZ_SYNC_PROGRESS: 'ipc:kretz-sync-progress',  // push main → renderer (también la Systel)
  // Qué balanza está enchufada, y carga de la Systel (mismo permiso que la Kretz)
  SCALE_DETECT: 'ipc:scale-detect',
  SYSTEL_SYNC_CATALOG: 'ipc:systel-sync-catalog',

  /** Hay o no internet en la PC (lo que dice Windows). */
  GET_CONNECTION_STATE: 'ipc:get-connection-state',
  /** Cambió la conexión de la PC (push main → renderer, `{ online }`). */
  CONNECTION_CHANGED: 'ipc:connection-changed',

  /** Sync de fiados / clientes especiales listo en SQLite (push main → renderer). */
  DEBT_SYNC_UPDATED: 'ipc:debt-sync-updated',
  SPECIAL_CUSTOMER_SYNC_UPDATED: 'ipc:special-customer-sync-updated',
  /** Merge de catálogo remoto aplicado en SQLite (push main → renderer). BLOQUE I-A. */
  CATALOG_SYNC_UPDATED: 'ipc:catalog-sync-updated',
  /** Pedido remoto aplicado en SQLite (Listo del celu, etc.). Push main → renderer. */
  ORDER_SYNC_UPDATED: 'ipc:order-sync-updated',
  /** Auditoría de ficha / visibilidad / retiro global. BLOQUE I-B. */
  LIST_CATALOG_AUDIT: 'ipc:list-catalog-audit',
  UI_SETTINGS_CHANGED: 'ipc:ui-settings-changed',

  // Preferencias de UI (zoom, etc.) — persisten entre sesiones
  GET_UI_SETTINGS: 'ipc:get-ui-settings',
  SET_UI_SETTINGS: 'ipc:set-ui-settings',
  APPLY_USER_ZOOM: 'ipc:apply-user-zoom',
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
