/**
 * API tipada expuesta al renderer via window.hw (preload).
 * El renderer NUNCA accede a hardware, Firebase ni red directamente.
 * Todo pasa por este contrato.
 */

import type { BillLine, ButcherValeDiscountRule, ShiftCashStatus,CashDiscountBlock, CashHandoverAudit, ChickenVisit, CustomerHistoryPage, MediaResVisit, MerchIntakeLineSnapshot, MerchIntakePaymentKind, MerchIntakeTemplate, MerchIntakeUnit, MerchVisitFormLine, MerchVisitLineDraft, MerchVisitRevision, MerchWeekBook, ShiftRevisionView, PeriodFiadoAccount, SalePriceFlag, SalePriceOrigin, SaleLineSource, SaleTicketRecord, ScreenSize, TalonControlSummary, TalonEntry, ProviderIntakeKind, StoreHoursBlock, SummaryExpenseInput, SummaryFiadoSlice, SummaryPurchaseIntake, SummaryShiftCard } from '@carniceria/shared'

export type { BillLine, CashDiscountBlock, CashHandoverAudit, MerchIntakeLineSnapshot, MerchIntakePaymentKind, MerchIntakeTemplate, MerchIntakeUnit, MerchVisitFormLine, MerchVisitLineDraft, MerchWeekBook, ProviderIntakeKind }

export type AppEnv = 'dev' | 'production'

export interface HardwareStatus {
  scale: 'connected' | 'disconnected' | 'error'
}

export interface IpcResponse<T = void> {
  ok: true
  data: T
}

export interface IpcError {
  ok: false
  error: string
  code?: string
}

export type IpcResult<T = void> = IpcResponse<T> | IpcError

// ---------------------------------------------------------------------------
// Prueba de la balanza Systel (solo modo dev)
// ---------------------------------------------------------------------------

/** Igual que IpcResult, pero siempre trae el registro de lo que se habló con la balanza. */
export type SystelToolResult<T> =
  | { ok: true; data: T; log: string[] }
  | { ok: false; error: string; log: string[] }

export interface SystelConnection {
  port: string
  /** Dirección de la balanza. En el local respondió como 20. */
  address: number
}

export interface SystelPortsInfo {
  ports: { path: string; label: string }[]
  /** Archivo donde queda el registro completo. */
  logFile: string
}

export interface SystelSignatureInfo {
  protocol: string
  priceDecimals: number
  maxPlus: number
  capacityGrams: number
}

export interface SystelConfigInfo {
  raw: string
  weighedFormat: string | null
  unitFormat: string | null
}

export interface SystelPluFieldsInfo {
  pluNumber: number
  management: string
  name: string
  price1: number
  price2: number
  pluCode: number
  sector: number
  expiryDays: number
  saleType: string
  tareGrams: number
  eanType: number
  eanFormat: string
}

export interface SystelTestPluPayload extends SystelConnection {
  sector: number
  plu: { pluNumber: number; name: string; price: number; pluCode: number; saleType: 'weighed' | 'unit' }
}

export interface SystelPluTestInfo {
  sent: Omit<SystelPluFieldsInfo, 'management'>
  read: SystelPluFieldsInfo | null
  differences: string[]
}

// ---------------------------------------------------------------------------
// App info
// ---------------------------------------------------------------------------
export interface AppInfo {
  version: string
  env: AppEnv
}

// ---------------------------------------------------------------------------
// UI settings — preferencias de la aplicación, persisten entre sesiones
// ---------------------------------------------------------------------------
export type ColorScheme = 'light' | 'dark'

export interface UiSettings {
  zoomFactor: number
  /** Tamaño de la usuaria (Chico, Normal…). En la pantalla de ingreso no hay. */
  screenSize?: ScreenSize
  /** «Muy grande» no entra en este monitor: no se ofrece. */
  smallMonitor?: true
  colorScheme: ColorScheme
}

/** Lo que se puede cambiar. El zoom no: sale del tamaño. */
export type UiSettingsPatch = Partial<Pick<UiSettings, 'screenSize' | 'colorScheme'>>

// ---------------------------------------------------------------------------
// Init status — resultado del arranque del proceso main
// ---------------------------------------------------------------------------

export interface InitStatus {
  businessName: string
  defaultStoreId: string
  licenseKey: string
  licenseValid: boolean
  licenseReason?: 'inactive' | 'expired' | 'offline_timeout' | 'not_found' | 'error'
  licenseMessage?: string
  needsActivation: boolean
}

// ---------------------------------------------------------------------------
// Auth / licensing
// ---------------------------------------------------------------------------
export interface ActivateInstallationPayload {
  licenseKey: string
  activationCode: string
}

export interface LoginPayload {
  email: string
  password: string
}

export interface CashierLoginPayload {
  email: string
  password: string
  storeId: string
}

export interface AdminLoginPayload {
  email: string
  password: string
}

export interface SendPasswordResetPayload {
  /** Si se omite, se usa el email de la sesión Firebase actual. */
  email?: string
}

export interface ChangePasswordPayload {
  currentPassword: string
  newPassword: string
}

export interface SessionInfo {
  role: 'cashier' | 'admin'
  userId: string
  storeId?: string
  expiresAt: string
  /** Nombre de Firestore. Para filtrar vales (cajera = solo su ficha). */
  displayName?: string
  /** true cuando el login se validó contra el hash local (sin Firebase). */
  offlineSession?: boolean
}

// ---------------------------------------------------------------------------
// Turnos
// ---------------------------------------------------------------------------
export type ShiftType = 'morning' | 'evening'

export interface ShiftInfo {
  id: string
  storeId: string
  userId: string
  shiftType: ShiftType
  startedAt: string
  openingCash: number
  /** true solo cuando OPEN_SHIFT retomó un turno ya existente (no creó uno nuevo). */
  resumed?: boolean
}

export interface CashHandoverSnapshot {
  fromShiftId: string
  fromUserId: string
  fromCashierName: string
  fromClosedAt: string
  bills: BillLine[]
  counted: boolean
  /**
   * «Quedó» escrito en el cierre. Null si ese campo no se escribió.
   */
  cashLeft: number | null
}

export interface OpenShiftPayload {
  shiftType: ShiftType
  openingCash: number
  /** Desglose que encontró al abrir. Solo si se contó y suma lo mismo que openingCash. */
  openingBillDenominations?: BillLine[]
  handoverFromShiftId?: string
  handoverFromCashierName?: string
  handoverFromClosedAt?: string
  handoverExpectedBills?: BillLine[]
}

// ---------------------------------------------------------------------------
// Cierre de turno
// ---------------------------------------------------------------------------
export interface ShiftSummary {
  shiftId: string
  shiftType: ShiftType
  startedAt: string
  openingCash: number
  salesCount: number
  totalRevenue: number
  /** Total cobrado en efectivo durante el turno */
  totalCashSales: number
  /** Total cobrado con débito durante el turno */
  totalDebitSales: number
  /** Total cobrado con billetera virtual durante el turno */
  totalWalletSales: number
  /** Total cobrado con crédito durante el turno */
  totalCreditSales: number
  /** Ventas confirmadas que incluyeron efectivo. Una mezcla cuenta acá y en digital. */
  cashSaleCount: number
  /** Ventas confirmadas que incluyeron algún medio digital. */
  digitalSaleCount: number
  debitSaleCount: number
  walletSaleCount: number
  creditSaleCount: number
  /** Total gastado en efectivo durante el turno (no incluye aportes) */
  totalExpenses: number
  /** Ingresos de efectivo a caja durante el turno. El sobre no entra. */
  totalCashInjects: number
  /** Sobre aparte. No entra en la caja ni en el conteo. 0 si no hubo. */
  sobreAparteTotal?: number
  /** Entregas parciales a los dueños durante el turno (sin anuladas). Ya están restadas de cashInHand. */
  partialDeliveredTotal?: number
  /** Entregas parciales del turno, anuladas incluidas. */
  partialDeliveries?: PartialDeliveryRow[]
  /** Ventas cobradas a cuenta de proveedor. No entran en la caja. 0 si no hubo. */
  totalProviderAccountSales?: number
  /**
   * Efectivo estimado en caja = apertura + ventas en efectivo + señas en efectivo
   * + cobranzas de fiado en efectivo + aportes − gastos en efectivo.
   * No incluye el efectivo declarado al cerrar.
   */
  cashInHand: number
  /** Cantidad de fiados registrados en este turno */
  debtsCount: number
  /** Monto total de fiados del turno */
  totalDebts: number
  /** Cobranzas de fiado en efectivo asociadas a este turno */
  totalCashDebtPayments: number
  /** Señas cobradas en efectivo en este turno */
  totalCashDeposits: number
  /** Señas cobradas con débito en este turno */
  totalDebitDeposits: number
  /** Señas cobradas con billetera virtual en este turno */
  totalWalletDeposits: number
  /** Señas cobradas con crédito en este turno */
  totalCreditDeposits: number
  /** Total de señas digitales (debit + wallet + credit) */
  totalDigitalDeposits: number
  /** Cantidad de pedidos con seña en este turno */
  depositsCount: number
}

/** Un ingreso de efectivo del turno (aporte o «Efectivo por digital»). */
export interface ShiftInjectRow {
  id: string
  amount: number
  injectReason: 'aporte' | 'wallet_cash' | 'sobre_aparte'
  /** Solo Efectivo por digital: recargo que se quedó el local. Null = sin recargo. */
  surchargePercent?: number | null
  surchargeAmount?: number | null
  notes: string | null
  createdAt: string
  /** Quién lo cargó. */
  createdByName?: string | null
  voidedAt: string | null
  voidedByName: string | null
  voidedReason: string | null
}

/** Entrega parcial: plata que un jefe retira de la caja antes del cierre. */
export interface PartialDeliveryRow {
  id: string
  amount: number
  /** A quién se le entregó o aclaración. Opcional. */
  notes: string | null
  /** Quién la registró. */
  createdByName: string | null
  createdAt: string
  voidedAt: string | null
  voidedByName: string | null
  voidedReason: string | null
}

export interface AddPartialDeliveryPayload {
  amount: number
  notes?: string
}

export interface VoidPartialDeliveryPayload {
  id: string
  reason: string
}

export interface CloseShiftPayload {
  /** Efectivo en caja al cerrar. Opcional en cierre automático por inactividad. */
  closingCash?: number
  /** Quedó en la caja. 0 es un dato. Si se omite y hay closingCash, se deriva. */
  cashLeft?: number
  safeAmount?: number
  deliveredAmount?: number
  deliveredTo?: string
  notes?: string
  /**
   * Desglose de lo que queda en la registradora.
   * En producción el cierre puede omitirlo: se guarda solo si el total coincide con cierre − entrega.
   */
  billDenominations?: BillLine[]
  /** Cierre legado sin monto declarado: en producción, obligatorio si el desglose está vacío. */
  confirmEmptyRegister?: boolean
}

/** Cierre de un turno que no es el de esta sesión. Los montos se omiten si no se escribieron. */
export interface CloseOtherShiftPayload {
  shiftId: string
  /** Quedó en la caja. Omitir = no se escribió. 0 es un dato. */
  cashLeft?: number
  /** Se retiró. Omitir = no se escribió. 0 es un dato. */
  withdrawn?: number
}

/** Corrección posterior de quedó / se retiró. Cada campo omitido no se toca. */
export interface CorrectShiftClosePayload {
  shiftId: string
  /** Quedó en la caja. Omitir = dejar el valor guardado. 0 es un dato. */
  cashLeft?: number
  /** Se retiró. Omitir = dejar el valor guardado. 0 es un dato. */
  withdrawn?: number
  /** Por qué se corrige. Obligatorio. */
  reason: string
}

// ---------------------------------------------------------------------------
// Gastos del turno
// ---------------------------------------------------------------------------
export interface ExpenseRow {
  id: string
  /** Concepto libre del gasto (cuando no hay proveedor). */
  concept?: string
  /** Nombre de pantalla del proveedor asociado. */
  provider?: string
  /** ID del proveedor (para consultar deuda). */
  providerId?: string
  /**
   * Toda la plata que salió de la caja en este gasto.
   * Ya incluye `paysOldDebt`. La porción de la visita es `amount - paysOldDebt`.
   */
  amount: number
  /** Deuda nueva de esta visita. No salió de caja. Undefined si no hubo. */
  newDebtAmount?: number
  /**
   * Deuda anterior (o exceso) imputada en el ledger. Ya está incluida en `amount`.
   */
  paysOldDebt?: number
  notes?: string
  createdAt: string
  createdBy: string
  /** Anulado: se ve tachado, pero no cuenta ni suma. */
  voidedAt?: string
  voidedByName?: string
  /**
   * Visita confirmada vinculada a este gasto.
   * Al editar, su deuda y lo ya pagado de la mercadería no se renegocian:
   * lo entregado de más paga deuda anterior.
   */
  visit?: {
    intakeId: string
    paidAmount: number
    debtAmount: number
    /** Entregado de más al corregir: queda a favor con el proveedor. */
    overpaidAmount: number
    /** Anulada: sin mercadería y en $0. */
    voided: boolean
  }
}

// ---------------------------------------------------------------------------
// Ítems de venta — se arman en la PC escaneando los códigos de barras del
// ticket físico (o por entrada manual de emergencia). Cada código = 1 ítem.
// La balanza NO envía pedidos a la PC (ver PLAN.md → Modelo de flujo de datos).
// ---------------------------------------------------------------------------

/** Un ítem agregado a la venta en curso al escanear un código o ingresarlo a mano. */
export interface SaleItemDraft {
  /** Número de PLU del producto en la balanza. */
  pluNumber: number
  /** ID del producto en la DB (null si el PLU no está mapeado). */
  productId: string | null
  /** Nombre del producto para mostrar en UI. */
  productName: string
  /** Unidad del producto según el catálogo. */
  unit: 'kg' | 'unit'
  /**
   * Para productos por kg: peso en kg (calculado como total / precio_por_kg del catálogo).
   * Para productos por unidad: cantidad (calculada como total / precio_por_unidad).
   * Si el PLU no está en el catálogo o no tiene precio, valor = 1.
   */
  weightKg: number
  /** Precio por kg o por unidad según el catálogo. */
  unitPrice: number
  /** Precio total cobrado al cliente (siempre igual al total del código de barras). */
  subtotal: number
  /** true si el ítem se ingresó manualmente (PLU + precio), no por escaneo. */
  manualEntry: boolean
  /**
   * true si el precio total del código de barras no coincide con lo esperado según
   * el catálogo (solo detectable en productos por unidad, donde la cantidad debe ser entera).
   * Indica que el precio en la balanza difiere del precio registrado en la app.
   */
  priceDiscrepancy?: boolean
  /** La cajera escribió el precio de esta venta (producto sin precio de lista). */
  typedPrice?: boolean
  /** De qué balanza vino, o si se escribió o es del botón de bolsas. Sin dato = pedido o viejo. */
  scaleSource?: SaleLineSource
}

// ---------------------------------------------------------------------------
// Productos (catálogo local)
// ---------------------------------------------------------------------------
export type ProductCategory = 'beef_cut' | 'poultry' | 'pork' | 'other' | 'bags'

export interface PieceWeightRow {
  productId: string
  kgPerUnit: number
}

export interface ProductRow {
  id: string
  name: string
  category: ProductCategory
  unit: 'kg' | 'unit'
  pluNumber: number
  /** Corte suelto de esta oferta. Null o ausente = mercadería propia. */
  baseProductId?: string | null
  price: number | null
  purchasePackLabel?: string | null
  purchasePackContents?: number | null
}

// ---------------------------------------------------------------------------
// Catálogo admin — gestión de productos y precios
// ---------------------------------------------------------------------------

/** Producto completo para el panel admin (incluye productos sin PLU y estado activo). */
export interface AdminProductRow {
  id: string
  name: string
  category: ProductCategory
  unit: 'kg' | 'unit'
  pluNumber: number | null
  /** Corte suelto de esta oferta. Null o ausente = mercadería propia. */
  baseProductId?: string | null
  active: boolean
  /** Precio vigente en el local seleccionado. null si no hay precio cargado. */
  price: number | null
  /** Disponibilidad en el local seleccionado (de store_products). */
  available: boolean
  purchasePackLabel?: string | null
  purchasePackContents?: number | null
}

export interface CatalogRevisionRow {
  id: string
  archivedAt: string
  updatedAt: string | null
  productCount: number
}

export type CatalogAuditAction =
  | 'create'
  | 'update_identity'
  | 'hide_store'
  | 'show_store'
  | 'retire_global'
  | 'restore_revision'

export interface CatalogAuditRow {
  id: string
  productId: string
  storeId: string | null
  action: CatalogAuditAction
  actorUserId: string
  actorName: string
  summary: string
  createdAt: string
}

export interface StoreRow {
  id: string
  name: string
  address?: string | null
  archivedAt?: string | null
  /** Hora de inicio del turno mañana, formato "HH:MM". Null = sin autodetección. */
  morningStart?: string | null
  /** Hora de fin del turno mañana, formato "HH:MM". */
  morningEnd?: string | null
  /** Hora de inicio del turno tarde, formato "HH:MM". */
  afternoonStart?: string | null
  /** Hora de fin del turno tarde, formato "HH:MM". */
  afternoonEnd?: string | null
  /** Horarios por grupos de días. Null = los 4 campos valen los 7 días. */
  hoursSchedule?: StoreHoursBlock[] | null
  /** Mínimo del total de ítems para descuento efectivo. 0 = sin mínimo. */
  cashDiscountMinAmount?: number
  /** 0 = apagado; 1–100 = %. */
  cashDiscountPercent?: number
  /** Excepciones por días y turno. Vacío = solo la regla general. */
  cashDiscountSchedule?: CashDiscountBlock[]
}

export interface CreateProductPayload {
  name: string
  category: ProductCategory
  unit: 'kg' | 'unit'
  pluNumber: number | null
  purchasePackLabel?: string | null
  purchasePackContents?: number | null
}

export interface UpdateProductPayload {
  id: string
  name?: string
  category?: ProductCategory
  unit?: 'kg' | 'unit'
  pluNumber?: number | null
  active?: boolean
  purchasePackLabel?: string | null
  purchasePackContents?: number | null
}

export interface SetProductPricePayload {
  productId: string
  storeId: string
  /**
   * Nuevo precio en pesos (entero).
   * 0 = precio abierto: se carga en la balanza y ahí se puede escribir el importe.
   * null = sin precio: cierra el vigente y ese PLU no se carga en la balanza.
   */
  price: number | null
}

export interface SetProductPricesPayload {
  storeId: string
  items: Array<{ productId: string; price: number | null }>
}

/** Mapa de números: cada producto que cambia de PLU, con su número final. */
export interface ApplyPluMovesPayload {
  moves: Array<{ productId: string; pluNumber: number }>
}

export interface SetProductAvailabilityPayload {
  productId: string
  storeId: string
  available: boolean
}

// ---------------------------------------------------------------------------
// Ventas (POS)
// ---------------------------------------------------------------------------
export interface SaleItemPayload {
  productId: string
  quantity: number
  unitPrice: number
  subtotal: number
  /** De dónde salió el precio: escrito por la cajera, del pedido o del ticket. */
  priceOrigin?: SalePriceOrigin
  /** De qué balanza vino, o si se escribió o es del botón de bolsas. */
  scaleSource?: SaleLineSource
  /** Ticket de la venta en el que quedó (1, 2…). Sin dato = en ninguno. */
  ticketNo?: number
}

export interface SalePaymentPayload {
  paymentMethod: SalePaymentMethod
  amount: number
  /** Solo crédito: cantidad de cuotas. 1 = contado. Null/undefined para otros métodos. */
  installments?: number
  /** Solo `provider`: el proveedor cuya deuda baja con esta venta. */
  providerId?: string
}

/** Control de talones de un turno, como quedó guardado en esta PC. */
export interface TalonControlState {
  shiftId: string
  status: 'draft' | 'done'
  entries: TalonEntry[]
  /** El último resumen terminado. Puede haber talones nuevos después (reabierto). */
  summary: TalonControlSummary | null
  startedByName: string | null
  updatedAt: string
}

/** Un turno que se puede elegir para controlar. */
export interface TalonShiftOption {
  shiftId: string
  shiftType: 'morning' | 'evening'
  startedAt: string
  closedAt: string | null
  cashierName: string | null
  controlStatus: 'none' | 'draft' | 'done'
  talonCount: number
}

/** Forma de pago de una venta olvidada en un turno cerrado. `unknown` = «Sin saber el medio». */
export type ClosedSaleMethod = 'cash' | 'debit' | 'wallet' | 'credit' | 'unknown'

/** Cómo se cobró una venta. `provider` = a cuenta de proveedor: baja lo que se le debe. */
export type SalePaymentMethod = 'cash' | 'debit' | 'wallet' | 'credit' | 'provider' | 'unknown'

export interface CreateSalePayload {
  items: SaleItemPayload[]
  payments: SalePaymentPayload[]
  customerId?: string
  isDebt?: boolean
  /** Venta ingresada manualmente (sin pedido de balanza). Requiere aprobación admin en producción. */
  manualEntry?: boolean
  notes?: string
  /** Si se pasa, marca el pedido como entregado al confirmar la venta */
  orderId?: string
  /**
   * Seña pagada al anotar el pedido. Los pagos cubren itemTotal − depositCredit
   * (si es 0, payments puede estar vacío). sale.total guarda el valor entero.
   */
  depositCredit?: number
  /**
   * Porcentaje de descuento efectivo solo de esta venta (0–100).
   * No modifica la regla del local. Si se omite, se usa la regla vigente.
   */
  discountPercent?: number
  /**
   * Tilde de descuento excepcional de esta venta.
   * Aplica el porcentaje aunque no se cumplan mínimo y efectivo.
   */
  discountException?: boolean
  /** Recargo de esta venta en % (1–100). Nunca junto con descuento. */
  surchargePercent?: number
  /** Totales de ticket escaneados al cobrar. */
  tickets?: SaleTicketRecord[]
}

export interface SaleResult {
  saleId: string
  total: number
}

// ---------------------------------------------------------------------------
// Listado de ventas del turno (vista en vivo tipo cuaderno)
// ---------------------------------------------------------------------------
export interface ShiftSaleItem {
  productName: string
  quantity: number
  unit: 'kg' | 'unit'
  unitPrice: number
  subtotal: number
  /** Precio de lista al cobrar. Null = sin lista, o venta de antes de guardarlo. */
  listPrice?: number | null
  /** Cobrado fuera de la lista. Null = a lista, o venta vieja sin el dato. */
  priceFlag?: SalePriceFlag | null
  priceOrigin?: SalePriceOrigin | null
  /** De qué balanza vino. Null = venta de antes de guardarlo. */
  scaleSource?: SaleLineSource | null
  /** Ticket de la venta en el que quedó. Null = en ninguno. */
  ticketNo?: number | null
}

export interface ShiftSaleRow {
  id: string
  createdAt: string
  total: number
  /** Estado de la venta: 'confirmed' | 'cancelled' */
  status: 'confirmed' | 'cancelled'
  /** Parte del total cobrada en efectivo (0 si fue 100% digital). */
  cashAmount: number
  /** Parte del total cobrada con medios digitales (débito/wallet/crédito). */
  digitalAmount: number
  /** Medios de pago usados en la venta (para el badge). */
  paymentMethods: Array<SalePaymentMethod>
  /** Monto de cada medio. Una venta fiado sin cobro queda vacía. */
  payments: Array<{ method: SalePaymentMethod; amount: number }>
  /** La venta quedó como fiado, aunque haya un pago parcial. */
  isDebt: boolean
  /** Cliente del fiado. Null en una venta común. */
  customerName: string | null
  /** Hubo un cobro de Fiados después del ticket. La seña del mismo ticket no cuenta. */
  hasLaterCollection?: boolean
  /** La deuda de este fiado ya se canceló desde Fiados: anularlo no cambia la cuenta del cliente. */
  debtCancelledInFiados?: boolean
  manualEntry: boolean
  /** True solo si el tilde de excepción estuvo activo. El descuento de la regla no lo marca. */
  discountException?: boolean
  discountPercent?: number
  /** Pesos descontados. 0 si la venta se cobró al precio de lista. */
  discountAmount: number
  /** Pesos de recargo, ya sumados en `total`. 0 si no hubo. */
  surchargeAmount?: number
  surchargePercent?: number
  /** Notas que escribió la cajera al cobrar. */
  notes?: string | null
  items: ShiftSaleItem[]
  /** Totales de ticket escaneados al cobrar. Vacío si no se escaneó ninguno. */
  tickets?: SaleTicketRecord[]
}

/** Payload dev-only para generar ventas ficticias de prueba. */
/** Cuántos movimientos cargó el turno de ejemplo, por pestaña de «Consultar turno». */
export interface DevShiftSampleCounts {
  sales: number
  expenses: number
  injects: number
  sobre: number
  debts: number
  deposits: number
  vales: number
  partials: number
}

export interface DevGenerateSalesPayload {
  count: number
}

// ---------------------------------------------------------------------------
// Gestión de PLUs (balanza KRETZ)
// ---------------------------------------------------------------------------

export type PluType = 'pesable' | 'normal'

export interface PluRow {
  number: string
  name: string
  code: string
  price: string
  type: PluType
}

export interface SendPluPayload {
  pluNumber: string
  department?: string
  family?: string
  name: string
  description?: string
  articleCode?: string
  pesable: boolean
  /** Precio raw REPORT NX/iTegra (pesos × 10). Ej: $21.000/kg → 210000 */
  priceCents: number
  priceDigits?: 6 | 7
}

export interface ReadPluPayload {
  pluNumber: string
  priceDigits?: 6 | 7
}

export interface DeletePluPayload {
  pluNumber: string
}

// ---------------------------------------------------------------------------
// Historial de precios (auditoría)
// ---------------------------------------------------------------------------

export interface PriceHistoryRow {
  id: string
  price: number
  validFrom: string
  validTo: string | null
  createdBy: string
}

export interface GetPriceHistoryPayload {
  productId: string
  storeId: string
}

// ---------------------------------------------------------------------------
// ABM de cajeras
// ---------------------------------------------------------------------------

export interface CashierRow {
  uid: string
  displayName: string
  email: string
  authorizedStores: string[]
  active: boolean
}

export interface CreateCashierPayload {
  displayName: string
  email: string
  /** Locales autorizados (al menos uno). */
  authorizedStores: string[]
}

export interface UpdateCashierPayload {
  uid: string
  authorizedStores: string[]
  displayName?: string
}

export interface ToggleCashierPayload {
  uid: string
  active: boolean
}

export interface DeleteCashierPayload {
  uid: string
}

// ---------------------------------------------------------------------------
// Clientes especiales y deudas (Fase 6)
// ---------------------------------------------------------------------------

export interface CustomerRow {
  id: string
  storeId: string
  name: string
  dni: string | null
  phone: string | null
  type: 'restaurant' | 'wholesale' | 'other' | null
  notes: string | null
  active: boolean
  createdAt: string
}

export interface CreateCustomerPayload {
  name: string
  dni?: string
  phone?: string
  type?: 'restaurant' | 'wholesale' | 'other'
  notes?: string
}

export interface UpdateCustomerPayload {
  id: string
  name?: string
  dni?: string
  phone?: string
  type?: 'restaurant' | 'wholesale' | 'other'
  notes?: string
  active?: boolean
}

export interface GetCustomersPayload {
  search?: string
  activeOnly?: boolean
}

export interface DebtEventRow {
  id: string
  customerId: string
  customerName: string
  saleId: string | null
  storeId: string
  eventType: 'created' | 'partial_payment' | 'paid' | 'cancelled' | 'reopened'
  amount: number
  dueDate: string | null
  notes: string | null
  /** Medio de cobro — solo en pagos. Null en alta/cancelación. */
  paymentMethod: 'cash' | 'debit' | 'wallet' | 'credit' | null
  createdAt: string
  createdBy: string
  /** Quién lo hizo. Null si esta PC no lo sabe (evento viejo de otra cajera). */
  createdByName: string | null
  /** PC que escribió el evento. Null en los viejos y en los del celu. No se muestra. */
  deviceHint: string | null
}

export interface CustomerDebtSummary {
  customerId: string
  customerName: string
  customerDni: string | null
  customerPhone: string | null
  /** Local de esta cuenta. Una fila por cliente y local. */
  storeId: string
  storeName: string
  /**
   * Saldo del corte más la cola.
   * Mayor a 0: el cliente debe. Menor a 0: saldo a favor. Cero no se lista.
   */
  balance: number
  /** Saldo ya plegado en el corte. Cero si no hay corte. */
  openingBalance: number
  lastEventAt: string
  events: DebtEventRow[]
  /** La nube confirmó el saldo. False: sin internet, puede no ser el real. */
  confirmed: boolean
}

/** Alta de cliente fiado con saldo inicial. No asocia una venta ni un cliente existente. */
export interface CreateCustomerWithInitialDebtPayload {
  name: string
  dni?: string
  phone?: string
  /** Pesos enteros. 0 u omitido: solo crea el cliente. */
  initialDebt?: number
  /** Admin: local que está viendo. Si se omite, queda el de la sesión. La cajera no elige. */
  storeId?: string
}

export interface CreateCustomerWithInitialDebtResult {
  customer: CustomerRow
  debtEvent: DebtEventRow | null
}

export interface CreateDebtPayload {
  saleId: string
  customerId?: string
  newCustomer?: { name: string; phone?: string }
  /** Monto que el cliente pagó al momento del fiado. La deuda = total − seña − initialPayment. */
  initialPayment?: number
  /** Pedido cobrado con este fiado: su seña se resta de la deuda. */
  orderId?: string
  dueDate?: string
  notes?: string
}

export interface AddDebtPaymentPayload {
  customerId: string
  amount: number
  paymentMethod: 'cash' | 'debit' | 'wallet' | 'credit'
  notes?: string
  /** Admin: local destino, o 'all' para imputar en los locales con saldo. */
  storeId?: string
}

export interface CancelDebtPayload {
  customerId: string
  saleId?: string
  /** Por qué se cancela. Obligatorio, de 3 a 500 caracteres. */
  reason: string
  /** Admin: local a cancelar, o 'all' para saldar todos los locales. */
  storeId?: string
}

// ---------------------------------------------------------------------------
// Clientes especiales (Fase 6 addendum)
// ---------------------------------------------------------------------------

export interface SpecialCustomerRow {
  id: string
  storeId: string | null   // null = visible en todos los locales
  name: string
  notes: string | null
  createdAt: string
  updatedAt: string | null
}

export interface SpecialCustomerPriceRow {
  id: string
  specialCustomerId: string
  productId: string
  productName: string
  originalPrice: number | null
  specialPrice: number
  notes: string | null
  updatedAt: string
  updatedBy: string
}

export interface CreateSpecialCustomerPayload {
  name: string
  notes?: string
  storeId?: string | null  // null | omitido = todos los locales
}

export interface UpdateSpecialCustomerPayload {
  id: string
  name?: string
  notes?: string
  storeId?: string | null  // null = todos los locales; omitir para no cambiar
}

export interface SetSpecialCustomerPricePayload {
  specialCustomerId: string
  productId: string
  price: number
  notes?: string
}

// ---------------------------------------------------------------------------
// Pedidos (Fase 7)
// ---------------------------------------------------------------------------

export type OrderStatus = 'pending' | 'ready' | 'delivered' | 'cancelled'
export type DepositMethod = 'cash' | 'debit' | 'wallet' | 'credit'
export type OrderTimeSlot = 'morning' | 'afternoon' | 'specific'

export interface DepositPayment {
  method: DepositMethod
  amount: number
}

/** Línea del carrito de presupuesto (se guarda en orders.budgetItems como JSON) */
export interface BudgetCartLine {
  productId: string
  name: string
  /** 'kg' para productos a granel; 'unit' para unidades enteras */
  unit: 'kg' | 'unit'
  pluNumber: number | null
  /** Cantidad estimada al crear el pedido (kg o unidades de catálogo) */
  estimatedQty: number
  /** Precio unitario en ARS al momento de crear el pedido (referencia) */
  unitPrice: number
  /**
   * Piezas que pidió el cliente cuando el producto se cobra por kg
   * (ej. 3 morcillas). Null/omitido = pidió kilos.
   */
  requestedUnits?: number | null
}

export interface OrderRow {
  id: string
  storeId: string
  customerName: string
  phone: string | null
  items: string
  pickupDate: string
  timeSlot: OrderTimeSlot | null
  pickupTime: string | null
  priority: boolean
  status: OrderStatus
  notes: string | null
  depositAmount: number
  /** Desglose de medios de pago de la seña. Reemplaza depositMethod para nuevos pedidos. */
  depositPayments: DepositPayment[] | null
  /** Legado: medio único (puede existir en pedidos pre-migración) */
  depositMethod: DepositMethod | null
  /** Turno en el que entró la seña. */
  depositShiftId?: string | null
  createdAt: string
  createdBy: string
  updatedAt: string | null
  updatedBy: string | null
  /** ISO timestamp de cuando se marcó como listo (auditoría) */
  readyAt: string | null
  /** ID del usuario/carnicero que marcó listo */
  readyBy: string | null
  /** Nombre denormalizado del que marcó listo */
  readyByName: string | null
  /** Carrito de presupuesto con productos y cantidades estimadas */
  budgetItems: BudgetCartLine[] | null
}

export interface CreateOrderPayload {
  customerName: string
  phone?: string
  items: string
  pickupDate: string
  timeSlot?: OrderTimeSlot
  pickupTime?: string
  priority?: boolean
  notes?: string
  depositAmount?: number
  depositPayments?: DepositPayment[]
  /** Solo admin: sobreescribe el local de sesión para asignar el pedido a ese local */
  storeId?: string
  /** Carrito de presupuesto con productos y cantidades estimadas */
  budgetItems?: BudgetCartLine[]
}

export interface UpdateOrderStatusPayload {
  id: string
  status: OrderStatus
  /** Nombre del que marca Listo (solo cuando status='ready' desde el celu) */
  readyByName?: string
}

export interface UpdateOrderPayload {
  id: string
  customerName?: string
  phone?: string
  items?: string
  pickupDate?: string
  timeSlot?: OrderTimeSlot | null
  pickupTime?: string | null
  priority?: boolean
  notes?: string | null
  depositAmount?: number
  depositPayments?: DepositPayment[] | null
  /** Carrito de presupuesto con productos y cantidades estimadas */
  budgetItems?: BudgetCartLine[] | null
}

export interface ChargeOrderPayload {
  orderId: string
  remaining: number
  payments: SalePaymentPayload[]
  notes?: string
}

export interface ListOrdersPayload {
  status?: OrderStatus
  fromDate?: string
  toDate?: string
  /** Admin: 'all' = todos los locales; storeId específico = ese local */
  storeIdFilter?: string
}

// ---------------------------------------------------------------------------
// Deuda a proveedores
// ---------------------------------------------------------------------------

export interface ProviderDebtRow {
  provider: string
  /** ID del proveedor (para consultas y vinculación). */
  providerId: string
  /** Saldo pendiente. >0 = le debemos al proveedor; <0 = saldo a favor del negocio. */
  balance: number
  lastEventAt: string
  /** Nombre del cajero/admin que realizó el último pago (si la deuda está saldada) */
  lastPaymentBy?: string
  /** Nombre del local desde el que se registró el pago (solo si fue cross-local) */
  lastPaymentStoreName?: string
  /** ISO timestamp del último pago */
  lastPaymentAt?: string
  /** Nota del último movimiento (p. ej. ajuste de admin), visible también para cajeras. */
  lastEventNotes?: string | null
  /**
   * La nube confirmó el saldo. False: sin internet, es el último saldo que
   * confirmó más lo que esta PC no subió. No se puede saldar ni ajustar con él.
   */
  confirmed: boolean
  /** Cuándo la nube confirmó la base de un saldo sin confirmar. Null si se desconoce. */
  lastConfirmedAt?: string | null
}

export interface RegisterExpensePayload {
  /** Concepto libre (obligatorio cuando no hay proveedor). */
  concept?: string
  /** ID del proveedor elegido del autocomplete. */
  providerId?: string
  /** Nombre de proveedor nuevo (se crea implícitamente). */
  provider?: string
  /** Porción de la visita o del concepto. La caja persiste amount + paysOldDebt. */
  amount: number
  notes?: string
  /** Monto que NO se pagó ahora y queda como deuda para la próxima visita */
  newDebtAmount?: number
  /**
   * Exceso sobre la visita que también salió de caja. El ledger suma este número.
   */
  paysOldDebt?: number
  /**
   * Local al que se imputa la deuda con el proveedor.
   * Si se omite, se usa el local de la sesión activa.
   * Permite pagar deuda de otro local desde la caja actual.
   */
  debtStoreId?: string
  /**
   * Parte de paysOldDebt que va a debtStoreId (otro local).
   * El resto se imputa al local de la sesión.
   */
  crossStorePayment?: number
}

/** Payload para actualizar un gasto existente del turno activo. */
export interface UpdateExpensePayload extends RegisterExpensePayload {
  id: string
}

// ---------------------------------------------------------------------------
// Proveedores (entidades globales sincronizadas — Fase S1)
// ---------------------------------------------------------------------------

export interface ProviderRow {
  id: string
  name: string
  phone?: string
  notes?: string
  archivedAt?: string
  /** null = todavía no se eligió qué trae. UI: Productos / Media res / Pollo. */
  intakeKind: ProviderIntakeKind | null
  /** Último texto de “Qué se pagó” cuando la visita fue solo insumos. */
  supplyConcept?: string | null
}

/** Un proveedor al que algún local le debe. `debt` suma lo que deben los locales. */
export interface OwedProviderRow {
  id: string
  name: string
  debt: number
  /** Lo que le debe el local de la sesión. 0 si no le debe. */
  ownDebt: number
  /** Lo que le deben los otros locales, solo los que deben. */
  others: Array<{ storeId: string; storeName: string; debt: number }>
  /** Todos los saldos de la fila están confirmados por la nube. */
  confirmed: boolean
}

export interface ProviderWithDebtRow {
  id: string
  name: string
  /** Deuda total combinada entre todos los locales. */
  total: number
  /** Desglose por local. */
  perStore: Array<{ storeId: string; storeName: string; balance: number }>
  /** Todos los saldos de la fila están confirmados por la nube. */
  confirmed: boolean
  archivedAt?: string
  phone?: string
  notes?: string
}

/** Un evento individual del ledger de deuda de un proveedor. */
export interface ProviderDebtEventRow {
  id: string
  /** 'debt' = deuda nueva generada; 'payment' = pago de deuda anterior. */
  type: 'debt' | 'payment'
  amount: number
  storeId: string
  storeName: string
  createdAt: string
  /** Nombre del usuario que registró el evento; fallback al userId si no se encuentra en SQLite. */
  createdByName: string
  expenseId: string | null
  /** Nota visible (ajuste de admin, compensación, etc.). */
  notes?: string | null
  /** Visita de mercadería de este movimiento, si el gasto es un ingreso. */
  intakeId?: string | null
  intakeCreatedAt?: string | null
  /** cargo = visita. abono = pago. debt = deuda anotada. debt-moved = la deuda quedó en otro local. */
  role?: 'cargo' | 'abono' | 'debt' | 'debt-moved'
  /** Desempata movimientos del mismo instante. */
  sequence?: number
  /** Productos de la visita, en el cargo. */
  concept?: string | null
  /** Local donde quedó la deuda, cuando la mercadería entró en otro. */
  remainderStoreId?: string | null
  remainderStoreName?: string | null
  /** En el cargo de una visita corregida o anulada. */
  revision?: MerchVisitRevisionInfo | null
}

/** Última corrección de una visita. Es la misma forma que usa el libro semanal. */
export type MerchVisitRevisionInfo = MerchVisitRevision

/** Saldo ya plegado de un local, más los movimientos que siguen abiertos. */
export interface ProviderAccountHistory {
  openings: Array<{
    storeId: string
    storeName: string
    balance: number
    hasCheckpoint: boolean
    /** Instante del corte. La fecha visible es la del primer movimiento, o esta si no hay. */
    checkpointAt?: string | null
  }>
  events: ProviderDebtEventRow[]
  /**
   * La nube contestó. False: son los movimientos que guardó esta PC y el
   * saldo de cada local es el último confirmado (`unconfirmedBalances`).
   */
  confirmed: boolean
  /** Sin confirmar: saldo por local según el último dato de la nube. */
  unconfirmedBalances?: Array<{ storeId: string; balance: number }>
}

export interface SettleProviderDebtPayload {
  providerId: string
  /** Monto total a saldar (entero positivo, en pesos). */
  amount: number
  /**
   * Local desde el que se registra el pago. Si no se provee, usa session.storeId.
   * Permite al admin saldar la deuda de un local específico cuando filtra el historial
   * por local (evita compensaciones cruzadas entre locales).
   */
  storeId?: string
}

// ---------------------------------------------------------------------------
// Empleados / carniceros (Bloque D)
// ---------------------------------------------------------------------------

export interface EmployeeRow {
  id: string
  name: string
  weeklyWage: number
  active: boolean
  createdAt: string
  kind: 'butcher' | 'cashier'
  /** null = aparece en las listas de todos los locales. */
  homeStoreId: string | null
  /** Firebase UID de la cuenta de acceso celular. null = sin cuenta. Solo carniceros. */
  firebaseUid?: string | null
  /** No está en SQLite. Lo completa Empleados al leer el perfil Firestore. */
  loginEmail?: string | null
}

export interface CreateEmployeePayload {
  name: string
  weeklyWage: number
  kind?: 'butcher' | 'cashier'
  homeStoreId?: string | null
}

export interface UpdateEmployeePayload {
  id: string
  name?: string
  weeklyWage?: number
  homeStoreId?: string | null
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'early_departure'

export interface AttendanceRow {
  id: string
  employeeId: string
  employeeName: string
  date: string
  status: AttendanceStatus
  note: string | null
  recordedBy: string
  createdAt: string
  /** Local donde se marcó. null en filas viejas. */
  storeId: string | null
}

export interface RecordAttendancePayload {
  employeeId: string
  date: string
  status: AttendanceStatus
  note?: string | null
  storeId?: string | null
}

export interface UpdateAttendancePayload {
  id: string
  status?: AttendanceStatus
  note?: string | null
}

export interface ListAttendancePayload {
  startDate: string
  endDate: string
  employeeId?: string
}

/** Un cambio de descuentos: quién, cuándo, antes y después. */
export interface DiscountAuditView {
  id: string
  createdAt: string
  actorName: string
  previousMinAmount: number
  previousPercent: number
  nextMinAmount: number
  nextPercent: number
  /**
   * 'cash' = efectivo; 'butcher_vale' = vales de carniceros (percent = «si llega»);
   * 'digital_surcharge' = recargo del «Efectivo por digital» (solo percent).
   */
  kind: 'cash' | 'butcher_vale' | 'digital_surcharge'
  previousPercentBelow: number | null
  nextPercentBelow: number | null
}

/** Descuentos del local: efectivo y vales en mercadería de carniceros. */
export interface DiscountRulesView {
  minAmount: number
  percent: number
  schedule: CashDiscountBlock[]
  butcherVale: ButcherValeDiscountRule
  /** Recargo del «Efectivo por digital», % entero. 0 = sin recargo. */
  digitalCashSurchargePercent: number
  audits: DiscountAuditView[]
}

export interface EmployeeValeRow {
  id: string
  employeeId: string
  shiftId: string | null
  amount: number
  description: string | null
  /** Ítems registrados (solo vales con productos). null = adelanto en efectivo. */
  items: ValeItem[] | null
  /** Vale en mercadería de carnicero: % de descuento aplicado. null = sin descuento. */
  discountPercent: number | null
  /** Pesos descontados de la mercadería. `amount` ya los tiene restados. */
  discountAmount: number | null
  paidAt: string
  recordedBy: string
  createdAt: string
  cancelledAt: string | null
  cancelledBy: string | null
}

/** Ítem individual dentro de un vale con productos. */
export interface ValeItem {
  productId: string
  productName: string
  unit: 'kg' | 'unit'
  /** Para kg: decimal. Para unidades: entero. */
  quantity: number
  unitPrice: number
  subtotal: number
}

export interface RegisterValePayload {
  employeeId: string
  amount: number
  description?: string | null
  /** Items del vale. Si se provee, el amount debe coincidir con la suma de subtotales. */
  items?: ValeItem[] | null
}

export interface ListValesPayload {
  employeeId: string
  weekStart?: string
  weekEnd?: string
}

export interface WeeklyValeSummary {
  employeeId: string
  weekStart: string
  weekEnd: string
  totalVales: number
  weeklyWage: number
  netToPay: number
}

export interface GetWeeklyValeSummaryPayload {
  employeeId: string
  weekStart: string
}

export interface SalaryValeSnapshotItem {
  id: string
  amount: number
  description: string | null
  paidAt: string
}

export interface SalaryPaymentRow {
  id: string
  employeeId: string
  shiftId: string | null
  amount: number
  weekStart: string
  valesDeducted: number
  netPaid: number
  recordedBy: string
  /** Quién lo registró. Null si no se sabe (pago viejo de una PC que no la conoce). */
  recordedByName?: string | null
  paidAt: string
  notes: string | null
  valesSnapshot: SalaryValeSnapshotItem[] | null
  /** Anulado: no cuenta como pago y la semana vuelve a pendiente. */
  voidedAt?: string | null
  voidedByName?: string | null
  voidReason?: string | null
}

export interface PayWeeklySalaryPayload {
  employeeId: string
  weekStart: string
  amount: number
  valesDeducted: number
  notes?: string | null
  valesSnapshot?: SalaryValeSnapshotItem[] | null
}

export interface ListSalaryPaymentsPayload {
  weekStart: string
}

export interface GetRemoteSalaryWeekPayload {
  weekStart: string
}

export interface RemoteSalaryWeek {
  payments: SalaryPaymentRow[]
  vales: RemoteEmployeeValeRow[]
}

// ---------------------------------------------------------------------------
// Conteo de stock (Bloque E)
// ---------------------------------------------------------------------------

export type StockCountStatus = 'draft' | 'final'

export interface StockCountItemSnapshot {
  productId: number
  productName: string
  quantityKg: number | null
  quantityUnits: number | null
  notes: string | null
}

export interface StockCountItemRow {
  id: string
  stockCountId: string
  /** Número interno del producto. Null en los conteos viejos. */
  catalogProductId: string | null
  /** PLU */
  productId: number
  productName: string
  /** Gramos (null si no aplica). 0 = no queda. */
  quantityKg: number | null
  quantityUnits: number | null
  notes: string | null
  countedAt: string | null
}

export interface StockCountRow {
  id: string
  storeId: string
  storeName: string
  countDate: string
  recordedBy: string
  recordedByName: string
  itemCount: number
  createdAt: string
  status: StockCountStatus
  updatedAt: string | null
  lastEditedBy: string | null
  lastEditedByName: string | null
  lastEditedAt: string | null
  originalItems: StockCountItemSnapshot[] | null
}

export interface StockCountDetail extends StockCountRow {
  items: StockCountItemRow[]
}

export interface CreateStockCountItemPayload {
  catalogProductId?: string | null
  /** PLU */
  productId: number
  productName: string
  quantityKg?: number | null
  quantityUnits?: number | null
  notes?: string | null
}

export interface CreateStockCountPayload {
  /** Si hay un conteo en curso, se pasa su id para actualizarlo. */
  id?: string
  countDate: string
  storeId?: string
  items: CreateStockCountItemPayload[]
  /** draft = en curso; final = confirmado (sigue editable). Default final. */
  status?: StockCountStatus
}

export interface ListStockCountsPayload {
  storeId?: string
  startDate?: string
  endDate?: string
}

export interface GetStockCountDetailPayload {
  stockCountId: string
}

export interface GetDraftStockCountPayload {
  storeId?: string
  /** Si no hay borrador, reanuda el conteo de esta fecha (YYYY-MM-DD). */
  countDate?: string
}

// ---------------------------------------------------------------------------
// Historial completo (Fase 7 — solo admin)
// ---------------------------------------------------------------------------

/** Margen de la caja: hasta ahí un faltante o sobrante «dio bien». */
export interface CashMarginView {
  margin: number
  /** Null = nunca se cambió (es el de fábrica). */
  updatedAt: string | null
  updatedBy: string | null
}

/** Turno abierto del local, de quien sea. */
export interface StoreOpenShift {
  userId: string
  shiftId: string
  userName: string
  shiftType: ShiftType
  startedAt: string
}

export interface HistoryShiftRow {
  id: string
  shiftType: ShiftType
  startedAt: string
  /** Null si el turno sigue abierto. */
  closedAt: string | null
  cashierName: string
  /** Quién lo cerró, si no fue la cajera del turno. */
  closedByOther?: string | null
  /** Local del turno. La lista lo muestra cuando el filtro es todos. */
  storeId?: string | null
  /** Null: la ficha no guarda la cantidad. Se cuenta al abrir el turno. */
  salesCount: number | null
  /** Null si el turno está abierto o la ficha no está sellada. */
  totalRevenue: number | null
  totalCashSales: number | null
  totalExpenses: number | null
  cashInHand: number | null
  totalDeposits: number | null
  /** True si los montos salen de la ficha sellada, no de las ventas. */
  totalsSealed: boolean
  /** Origen del turno. Ausente en filas viejas = desktop. */
  source?: 'desktop' | 'mobile'
  /** Resumen del control de talones terminado. Null o ausente: sin controlar. */
  talonSummary?: TalonControlSummary | null
  /** Datos del cierre, para el estado de la caja. */
  cashLeft?: number | null
  closingCash?: number | null
  deliveredAmount?: number | null
  /** Margen guardado al cerrar. Null = cerrado antes de que existiera. */
  cashMargin?: number | null
  moneySnapshottedAt?: string | null
  /** ¿Dio bien? Con las correcciones de esta PC. Null = no se puede saber. */
  cashStatus?: ShiftCashStatus | null
  /** true si el turno tiene correcciones posteriores al cierre. */
  cashCorrected?: boolean
  /** Cómo dio la caja al cerrar, antes de las correcciones. */
  originalCashStatus?: ShiftCashStatus | null
}

export interface RemoteEmployeeValeRow {
  id: string
  employeeId: string
  employeeName: string
  storeId: string | null
  shiftId: string | null
  amount: number
  description: string | null
  items: Array<{
    productName: string
    quantity: number
    unitPrice: number
    subtotal: number
  }>
  paidAt: string
  createdAt: string
  cancelledAt: string | null
}

export interface GetRemoteEmployeeValesPayload {
  /** 'all' o omitido = todos; storeId = filtrar por local. */
  storeIdFilter?: string
}

export interface HistorySaleItem {
  productName: string
  quantity: number
  unit: 'kg' | 'unit'
  unitPrice: number
  subtotal: number
  /** Precio de lista al cobrar. Null = sin lista, o venta de antes de guardarlo. */
  listPrice?: number | null
  /** Cobrado fuera de la lista. Null = a lista, o venta vieja sin el dato. */
  priceFlag?: SalePriceFlag | null
  priceOrigin?: SalePriceOrigin | null
  scaleSource?: SaleLineSource | null
  ticketNo?: number | null
}

export interface HistorySaleRow {
  id: string
  createdAt: string
  total: number
  status: 'confirmed' | 'cancelled'
  cashAmount: number
  digitalAmount: number
  paymentMethods: Array<SalePaymentMethod>
  /** Monto cobrado por medio. Vacío en turnos viejos que solo traían la lista de medios. */
  payments?: Array<{ method: SalePaymentMethod; amount: number }>
  /** Pesos descontados sobre el precio de lista. 0 si no hubo descuento. */
  discountAmount?: number
  manualEntry: boolean
  isDebt: boolean
  customerName: string | null
  /** True solo si el tilde de excepción estuvo activo. El descuento de la regla no lo marca. */
  discountException?: boolean
  discountPercent?: number
  /** Pesos de recargo, ya sumados en `total`. 0 si no hubo. */
  surchargeAmount?: number
  surchargePercent?: number
  /** Notas que escribió la cajera al cobrar. */
  notes?: string | null
  items: HistorySaleItem[]
  /** Totales de ticket escaneados al cobrar. Vacío si no se escaneó ninguno. */
  tickets?: SaleTicketRecord[]
}

export interface HistoryExpenseRow {
  id: string
  createdAt: string
  concept?: string
  provider?: string
  amount: number
  notes: string | null
  createdBy: string
  kind?: 'expense' | 'inject'
  injectReason?: 'aporte' | 'wallet_cash' | 'sobre_aparte'
  /** Solo Efectivo por digital con recargo. Ausente = sin recargo. */
  surchargePercent?: number
  surchargeAmount?: number
  /** Nombres de los renglones cuando el gasto salió de una visita. El concepto guardado solo conserva los tres primeros. */
  lineNames?: string[]
  visitLines?: Array<{
    name: string
    quantityLabel: string
    unitPrice: number
    subtotal: number
  }>
  intakeId?: string
  intakeCreatedAt?: string
  /** Anulado al corregir el turno. No suma. Ausente o null = vigente. */
  voidedAt?: string | null
  voidedByName?: string | null
  voidedReason?: string | null
}

export interface HistoryDebtRow {
  id: string
  createdAt: string
  customerName: string
  amount: number
  eventType: 'created' | 'partial_payment' | 'paid' | 'cancelled' | 'reopened'
  notes: string | null
  /** Medio de pago de un cobro. Null en fiados creados y en datos viejos. */
  paymentMethod?: DebtPaymentMethod | null
  /** Venta que creó el fiado. Sirve para no contar fiados de ventas anuladas. */
  saleId?: string | null
  /** En un 'reopened': el cobro que anula. */
  voidsEventId?: string | null
  /** Quién hizo el movimiento. */
  createdByName?: string | null
}

export type DebtPaymentMethod = 'cash' | 'debit' | 'wallet' | 'credit'

export interface MerchandiseIntakeLineDraft {
  rubroId: string
  weightsKg?: number[]
  kg?: number
  count?: number
  packContents?: number
  packTareKg?: number
  hasIce?: boolean
}

export interface MerchRubroRow {
  id: string
  name: string
  template: MerchIntakeTemplate
  packContents: number | null
  packTareKg: number | null
  packLabel: string | null
  sortOrder: number
  archivedAt: string | null
}

export interface MerchWeekBookResult extends MerchWeekBook {
  warning: string | null
}

export interface MerchandiseIntakeRow {
  id: string
  lines: MerchIntakeLineSnapshot[]
  notes: string | null
  paymentKind: MerchIntakePaymentKind
  paidAmount: number
  debtAmount: number
  /** Entregado de más al corregir: queda a favor con el proveedor. */
  overpaidAmount: number
  /** Deuda anterior pagada en esta visita, con correcciones. */
  oldDebtPaid: number
  /** Ese pago se repartió entre los dos locales: no se puede corregir desde la visita. */
  oldDebtSplit: boolean
  providerName: string | null
  expenseId: string | null
  createdById: string
  createdByName: string
  createdAt: string
  updatedByName: string | null
  updatedAt: string | null
  canEdit: boolean
  providerId: string | null
  paymentChannel: 'cash' | 'digital'
  /** Se puede corregir o anular: su turno es el que está abierto. */
  canCorrect: boolean
  /** Última corrección o anulación. Null si nunca se corrigió. */
  revision: MerchVisitRevisionInfo | null
}

export interface HistoryValeRow {
  id: string
  employeeName: string
  amount: number
  description: string | null
  items: ValeItem[] | null
  cancelledAt: string | null
  createdAt: string
  /** Quién lo cargó. Falta si el detalle vino de la nube. */
  recordedByName?: string | null
}

export interface HistoryOrderRow {
  id: string
  customerName: string
  phone: string | null
  items: string
  depositAmount: number
  depositPayments: DepositPayment[] | null
  depositMethod: DepositMethod | null
  createdAt: string
  /** Estado del pedido; los cancelados siguen visibles para auditoría. */
  status?: 'pending' | 'ready' | 'delivered' | 'cancelled'
  /** Seña devuelta en el mismo turno: se ve tachada, no cuenta ni suma. */
  refundedAt?: string | null
  refundedByName?: string | null
}

export interface HistoryShiftDetail {
  shift: {
    id: string
    shiftType: ShiftType
    startedAt: string
    closedAt: string | null
    cashierName: string
    /** Quién lo cerró, si no fue la cajera del turno. */
    closedByOther?: string | null
    openingCash: number
    closingCash: number | null
    /** Null si «quedó» no se escribió. 0 es un dato. Ausente en detalles viejos en caché. */
    cashLeft?: number | null
    deliveredAmount: number | null
    deliveredTo: string | null
    /**
     * Sobre aparte sellado. Null = la ficha no lo tiene.
     * 0 es un dato. Ausente en detalles viejos en caché.
     */
    sobreAparteTotal?: number | null
    /** Ventas a cuenta de proveedor selladas. Null = la ficha no lo tiene. */
    providerAccountTotal?: number | null
    /**
     * Entregas parciales del turno (anuladas incluidas). Ya están sumadas en
     * deliveredAmount y closingCash. Ausente en detalles viejos en caché.
     */
    partialDeliveries?: PartialDeliveryRow[]
    notes: string | null
    source?: 'desktop' | 'mobile'
    /** Margen guardado al cerrar. Null = cerrado antes: se usa el de hoy. */
    cashMargin?: number | null
    /** true si el turno se abrió en esta PC: solo así se corrige acá. */
    openedHere?: boolean
  }
  cashHandover?: CashHandoverAudit | null
  /** Resumen del control de talones terminado. Null o ausente: sin controlar. */
  talonSummary?: TalonControlSummary | null
  sales: HistorySaleRow[]
  expenses: HistoryExpenseRow[]
  debts: HistoryDebtRow[]
  deposits: HistoryOrderRow[]
  vales: HistoryValeRow[]
  /** Media res y delantero que entraron sin mover la caja. */
  unpaidArrivals?: Array<{
    intakeId: string
    createdAt: string
    providerName: string | null
    lines: Array<{ name: string; quantityLabel: string }>
  }>
  summary: {
    salesCount: number
    totalRevenue: number
    totalCashSales: number
    totalDebitSales: number
    totalWalletSales: number
    totalCreditSales: number
    totalExpenses: number
    totalCashInjects: number
    cashDeposits: number
    digitalDeposits: number
    cashInHand: number
    debtsCount: number
    totalDebts: number
  }
}

export interface AdminSummaryResult {
  shifts: SummaryShiftCard[]
  visits: MediaResVisit[]
  delantero?: MediaResVisit[]
  chicken: ChickenVisit[]
  purchases?: SummaryPurchaseIntake[]
  expenses: SummaryExpenseInput[]
  warning: string | null
  fiado: SummaryFiadoSlice
  /** Sebo y huesos entregados en el período, en kilos, con cada entrega. */
  cebo?: {
    seboKg: number
    bonesKg: number
    entries: Array<{
      id: string
      createdAt: string
      seboKg: number
      bonesKg: number
      notes: string | null
      createdByName: string | null
      amount: number | null
      paymentMethod: 'cash' | 'debit' | 'wallet' | 'credit' | null
    }>
  }
}

export interface GetHistoryShiftsPayload {
  fromDate?: string
  toDate?: string
  limit?: number
  offset?: number
  /** Admin: 'all' = todos los locales; storeId específico = ese local */
  storeIdFilter?: string
}

// ---------------------------------------------------------------------------
// Carga masiva del catálogo a la balanza (KRETZ_SYNC_CATALOG)
// ---------------------------------------------------------------------------

/** Evento de progreso emitido por cada PLU durante la carga masiva. */
export interface KretzSyncProgress {
  /** Índice 1-based del ítem en proceso. */
  current: number
  /** Total de ítems a enviar (productos con PLU y precio). */
  total: number
  pluNumber: number
  name: string
  /** `differs` (solo Systel): la balanza lo aceptó pero al releerlo hay campos distintos. */
  status: 'sending' | 'ok' | 'differs' | 'error'
  error?: string
}

/** Producto omitido de la carga y su motivo. */
export interface KretzSyncSkipped {
  pluNumber: number | null
  name: string
  /**
   * `price_too_high`: más que lo que entra en la balanza ($99.999 Kretz, $999.999 Systel).
   * `bad_name` y `bad_plu`: solo Systel (nombre sin letras usables, PLU fuera de rango).
   * `sum_code`: solo Kretz. El PLU es el código del total del ticket (999).
   */
  reason: 'no_price' | 'price_too_high' | 'bad_name' | 'bad_plu' | 'sum_code'
}

/** Producto que falló al enviarse a la balanza. */
export interface KretzSyncFailure {
  pluNumber: number
  name: string
  error: string
}

/** Resumen final de la carga masiva. */
export interface KretzSyncResult {
  /** Ítems que se intentaron enviar (con PLU y precio válido). */
  total: number
  succeeded: number
  failed: KretzSyncFailure[]
  skipped: KretzSyncSkipped[]
}

/** Productos que en la Systel quedan con el mismo nombre (18 letras). */
export interface ScaleNameCollision {
  /** Cómo se ve el nombre en la balanza. */
  systelName: string
  products: { pluNumber: number; name: string }[]
}

/** Qué balanza está enchufada (SCALE_DETECT). */
export type ScaleDetectResult =
  | { brand: 'kretz' }
  | {
      brand: 'systel'
      port: string
      /** Productos que se van a mandar (con PLU y precio válido). */
      toSend: number
      collisions: ScaleNameCollision[]
    }

/** PLU que la Systel guardó distinto de lo enviado. */
export interface SystelSyncDiffers {
  pluNumber: number
  name: string
  /** Campos distintos, con los nombres internos (`name`, `price1`…). */
  fields: string[]
}

/** Resumen de la carga de una Systel. */
export interface SystelSyncResult extends KretzSyncResult {
  differs: SystelSyncDiffers[]
  /** Productos que no llegaron a mandarse porque la balanza dejó de contestar. */
  notSent: number
  /** Por qué se cortó la carga antes de terminar. `null` = terminó. */
  stoppedEarly: string | null
}

// ---------------------------------------------------------------------------
// Hardware — configuración de periféricos
// ---------------------------------------------------------------------------
export interface HardwareConfig {
  /** Puerto serial de la balanza KRETZ, ej. "COM3" */
  kretzPort?: string
}

export type SetHardwareConfigPayload = HardwareConfig

export interface StoreTransferRow {
  id: string
  productName: string
  /** Producto del catálogo. Null en los envíos de antes. */
  productId: string | null
  /** PLU del día del envío. */
  pluNumber: number | null
  quantity: number
  unit: 'kg' | 'u' | 'cajon'
  fromStoreId: string
  toStoreId: string
  occurredAt: string
  notes: string | null
  estimatedValue: number | null
  status: 'pending' | 'confirmed' | 'cancelled'
  receivedQuantity: number | null
  hasDifference: boolean
  confirmedAt: string | null
  confirmedBy: string | null
  /** Solo en la lista de la semana. Null si esta PC no conoce a esa persona. */
  confirmedByName?: string | null
  createdAt: string
  createdBy: string
  createdByName?: string | null
}

// ---------------------------------------------------------------------------
// API pública expuesta al renderer
// ---------------------------------------------------------------------------
export interface HwApi {
  /** Retorna el entorno de la app y versión */
  getAppInfo: () => Promise<IpcResult<AppInfo>>

  /** Alt+F4 o la X: el main pide confirmación antes de cerrar. */
  onAppQuitRequested: (cb: () => void) => () => void
  confirmAppQuit: () => Promise<IpcResult>
  /** Copia al portapapeles una imagen de lo que se ve en la ventana. */
  copyScreenImage: () => Promise<IpcResult>

  /** Retorna el estado de inicialización (licencia, activación, config del negocio) */
  getInitStatus: () => Promise<IpcResult<InitStatus>>

  /** Estado actual de los periféricos */
  getHardwareStatus: () => Promise<IpcResult<HardwareStatus>>

  /** Registra callback cuando cambia el estado del hardware */
  onHardwareStatusChange: (cb: (status: HardwareStatus) => void) => () => void

  /** Retorna la configuración de hardware guardada (sin contraseñas) */
  getHardwareConfig: () => Promise<IpcResult<HardwareConfig>>

  /** Guarda la configuración de hardware */
  setHardwareConfig: (payload: SetHardwareConfigPayload) => Promise<IpcResult>

  /**
   * Detecta automáticamente el puerto de la balanza KRETZ sondeando el protocolo
   * R30 en todos los puertos serie. Si la encuentra, la conecta en caliente y
   * guarda el puerto. Devuelve el puerto detectado o un error si ninguna respondió.
   */
  kretzDetectPort: () => Promise<IpcResult<{ port: string }>>

  /** Activa la instalación con un código de un solo uso */
  activateInstallation: (payload: ActivateInstallationPayload) => Promise<IpcResult>

  /** Login unificado: detecta el rol automáticamente desde Firestore */
  login: (payload: LoginPayload) => Promise<IpcResult<SessionInfo>>

  /** Login de cajera (Firebase Auth — mismo mecanismo que admin, valida rol y local autorizado) */
  loginCashier: (payload: CashierLoginPayload) => Promise<IpcResult<SessionInfo>>

  /** Login de admin (Firebase Auth) */
  loginAdmin: (payload: AdminLoginPayload) => Promise<IpcResult<SessionInfo>>

  /** Cierra la sesión activa */
  logout: (payload: { role: 'cashier' | 'admin'; storeId?: string }) => Promise<IpcResult>

  /**
   * Mail de restablecer contraseña (`sendPasswordResetEmail`).
   * En login se pasa `email`. Ya logueado se puede omitir (usa la sesión).
   */
  sendPasswordReset: (payload: SendPasswordResetPayload) => Promise<IpcResult>

  /** Cambia la clave de la cuenta en sesión (actual + nueva). */
  changePassword: (payload: ChangePasswordPayload) => Promise<IpcResult>

  /**
   * Re-sincroniza locales, empleados y catálogo desde Firestore sin cerrar sesión.
   * Usado por el botón ↺ de la UI.
   */
  refreshRemoteData: () => Promise<IpcResult<{ storeId: string | null }>>


  /** Retorna el turno activo del local (null si no hay ninguno abierto) */
  getActiveShift: () => Promise<IpcResult<ShiftInfo | null>>

  /**
   * Retorna el turno abierto del local actual (cualquier usuario), o null si no hay ninguno.
   * Solo consulta turnos de fuente 'desktop'. Usado para pre-verificación en OpenShiftScreen.
   */
  getStoreOpenShift: () => Promise<IpcResult<StoreOpenShift | null>>

  /**
   * Retorna el turno abierto del usuario en sesión (cualquier local), o null si no hay ninguno.
   * Usado al post-login de cajeras para detectar si tienen un turno sin cerrar y reanudarlas
   * directamente, salteando el store picker y la pantalla de apertura de turno.
   */
  getUserOpenShift: () => Promise<IpcResult<{ shiftId: string; storeId: string; shiftType: string; openingCash: number } | null>>

  /**
   * Último cierre del local (desglose que quedó en la registradora) para precargar la apertura.
   * Combina SQLite local y, si hay red, el doc de turno en Firestore.
   */
  getCashHandover: () => Promise<IpcResult<CashHandoverSnapshot | null>>

  /** Abre un nuevo turno para la cajera autenticada */
  openShift: (payload: OpenShiftPayload) => Promise<IpcResult<ShiftInfo>>

  /** Retorna resumen del turno activo: ventas, total, horario */
  getShiftSummary: () => Promise<IpcResult<ShiftSummary>>

  /** Cierra el turno activo con datos de arqueo */
  closeShift: (payload: CloseShiftPayload) => Promise<IpcResult>

  /** Entrega parcial: un jefe retira plata de la caja durante el turno activo. */
  addPartialDelivery: (payload: AddPartialDeliveryPayload) => Promise<IpcResult<PartialDeliveryRow>>

  /** Entregas parciales del turno activo (anuladas incluidas). */
  listPartialDeliveries: () => Promise<IpcResult<PartialDeliveryRow[]>>

  /** Anula una entrega parcial del turno activo. Motivo obligatorio. */
  voidPartialDelivery: (payload: VoidPartialDeliveryPayload) => Promise<IpcResult>

  /**
   * Cierra un turno abierto (propio o ajeno) sin arqueo. Solo admin.
   * Sirve para desbloquear el local cuando el turno quedó colgado.
   */
  forceCloseOpenShift: (payload: { shiftId: string }) => Promise<IpcResult>

  /**
   * Cierra un turno abierto de otra persona en este local (cajera que llega o admin).
   * Solo escribe el cierre. No recalcula plata si esta PC no tiene las ventas.
   */
  closeOtherShift: (payload: CloseOtherShiftPayload) => Promise<IpcResult>

  /**
   * Completa o corrige «quedó» y «se retiró» de un turno ya cerrado. Solo admin.
   * No cambia el efectivo inicial del turno que se abrió después.
   */
  correctShiftClose: (payload: CorrectShiftClosePayload) => Promise<IpcResult>
  /** Correcciones de un turno cerrado: quién, cuándo, motivo, antes y después. */
  listShiftRevisions: (payload: { shiftId: string }) => Promise<IpcResult<ShiftRevisionView[]>>
  voidClosedShiftSale: (payload: { shiftId: string; saleId: string; reason: string }) => Promise<IpcResult>
  /** Venta olvidada: un ticket que no se cargó. Entra al final del turno, sin productos. */
  addClosedShiftSale: (payload: {
    shiftId: string
    amount: number
    /** Sin elegir = «Sin saber el medio». */
    method?: ClosedSaleMethod
    reason: string
  }) => Promise<IpcResult<{ id: string }>>
  /** Control de talones de un turno: borrador y resumen. Null = nunca se empezó. */
  getTalonControl: (payload: { shiftId: string }) => Promise<IpcResult<TalonControlState | null>>
  /**
   * Guarda el borrador en el momento: cerrar la ventana es pausar.
   * Con `counts` queda el resumen «en curso» para el Historial; con `pause` sube a la nube.
   */
  saveTalonControl: (payload: {
    shiftId: string
    storeId?: string | null
    entries: TalonEntry[]
    counts?: Pick<TalonControlSummary, 'talonCount' | 'green' | 'doubtful' | 'noSale' | 'salesWithoutTalon' | 'explained'>
    problems?: TalonControlSummary['problems']
    pause?: boolean
  }) => Promise<IpcResult<{ explainedBy: Record<string, string> }>>
  /** «Terminar»: guarda el resumen en esta PC y lo sube al turno en la nube. */
  finishTalonControl: (payload: {
    shiftId: string
    storeId?: string | null
    entries: TalonEntry[]
    counts: Pick<TalonControlSummary, 'talonCount' | 'green' | 'doubtful' | 'noSale' | 'salesWithoutTalon' | 'explained'>
    problems: TalonControlSummary['problems']
  }) => Promise<IpcResult<TalonControlSummary>>
  /** Últimos turnos cerrados de este local, para elegir cuál controlar desde la caja. */
  listTalonControlShifts: () => Promise<IpcResult<TalonShiftOption[]>>
  addClosedShiftExpense: (payload: { shiftId: string; concept: string; amount: number; reason: string }) => Promise<IpcResult<{ id: string }>>
  voidClosedShiftExpense: (payload: { shiftId: string; expenseId: string; reason: string }) => Promise<IpcResult>
  /** Corrige el importe de un ingreso de un turno cerrado. Motivo obligatorio. */
  correctClosedShiftInject: (payload: { shiftId: string; expenseId: string; amount: number; reason: string }) => Promise<IpcResult<{ id: string }>>
  /** Ingresos del turno abierto (anulados incluidos). */
  listShiftInjects: () => Promise<IpcResult<ShiftInjectRow[]>>
  /** Anula un ingreso del turno abierto. Motivo obligatorio. */
  voidShiftInject: (payload: { id: string; reason: string }) => Promise<IpcResult>
  /** Corrige el importe de un ingreso del turno abierto. Motivo obligatorio. */
  correctShiftInject: (payload: { id: string; amount: number; reason: string }) => Promise<IpcResult<{ id: string }>>

  /** Plata y medias reses de un solo local, en el rango pedido. Solo admin. */
  getAdminSummary: (payload: { storeId: string; startIso: string; endIso: string }) => Promise<IpcResult<AdminSummaryResult>>

  /** Deuda de fiado de un local, desde la caché que el login ya tiene. Solo admin. */
  getAdminFiadoNow: (payload: { storeId: string }) => Promise<IpcResult<{ debtNow: number | null }>>

  /** Fiado nuevo y cobros de un local en el rango visible. Solo admin. */
  getPeriodFiado: (payload: {
    storeId: string
    startIso: string
    endIso: string
  }) => Promise<IpcResult<PeriodFiadoAccount>>

  /** Una página del historial de un cliente. more sigue después de la página anterior. Solo admin. */
  getCustomerDebtHistory: (payload: {
    customerId: string
    storeId: string
    more: boolean
  }) => Promise<IpcResult<CustomerHistoryPage>>

  /**
   * Gastos de los turnos que están en pantalla. Solo admin.
   * La PC del local los lee de SQLite. La otra pide solo esos turnos.
   */
  getSummaryExpenses: (payload: {
    shifts: Array<{ id: string; storeId: string; startedAt: string }>
  }) => Promise<IpcResult<SummaryExpenseInput[]>>

  /**
   * Suscribe un callback al aviso de inactividad (main → renderer push).
   * Retorna función de cleanup para desuscribir.
   */
  onShiftInactivityWarning: (cb: () => void) => () => void

  /** El main revalidó la sesión offline contra Firebase. Quitar el banner. */
  onOfflineSessionUpgraded: (cb: () => void) => () => void

  /** La cuenta se deshabilitó o el hash ya no vale. Volver al login. */
  onOfflineSessionRevoked: (cb: () => void) => () => void

  /** Si la PC tiene internet ahora (lo que dice Windows). */
  getConnectionState: () => Promise<IpcResult<{ online: boolean }>>

  /** Se cortó o volvió internet (main → renderer). */
  onConnectionChanged: (cb: (online: boolean) => void) => () => void

  /** Fiados remotos aplicados en SQLite (main → renderer). */
  onDebtSyncUpdated: (cb: () => void) => () => void

  /** Clientes especiales / precios remotos aplicados en SQLite (main → renderer). */
  onSpecialCustomerSyncUpdated: (cb: () => void) => () => void

  /** Zoom u otras preferencias cambiaron desde main (atajos Ctrl+/-). */
  onUiSettingsChanged: (cb: (settings: UiSettings) => void) => () => void

  /** Catálogo remoto mergeado en SQLite (BLOQUE I-A). Recargar GET_PRODUCTS / GET_ALL_PRODUCTS. No mutar ítems ya en el ticket. */
  onCatalogSyncUpdated: (cb: (payload?: { storeId?: string }) => void) => () => void
  /** Pedidos remotos aplicados en SQLite (Listo del celu). Recargar listOrders. */
  onOrderSyncUpdated: (cb: () => void) => () => void

  /** Descarta el aviso de inactividad y reinicia el timer */
  dismissInactivityWarning: () => Promise<void>

  /** Retorna todos los productos del catálogo con PLU asignado, ordenados por PLU asc */
  getProducts: () => Promise<IpcResult<ProductRow[]>>

  /** Kilos de referencia por unidad, para estimar pedidos. No es el peso del ticket. */
  getPieceWeights: () => Promise<IpcResult<PieceWeightRow[]>>
  setPieceWeights: (payload: { items: Array<{ productId: string; kgPerUnit: number }> }) => Promise<IpcResult<{ saved: number }>>

  /** Retorna todos los productos (con y sin PLU) con precio y disponibilidad para el local dado — solo admin */
  getAllProducts: (storeId: string) => Promise<IpcResult<AdminProductRow[]>>

  /** Lista de locales del sistema */
  getStores: (payload?: { includeArchived?: boolean }) => Promise<IpcResult<StoreRow[]>>

  /** Finaliza la sesión con el local elegido por el usuario tras el login */
  selectStore: (payload: { storeId: string }) => Promise<IpcResult<SessionInfo>>

  /** Crea un nuevo local — solo admin */
  createStore: (payload: {
    name: string
    address?: string
    morningStart?: string | null
    morningEnd?: string | null
    afternoonStart?: string | null
    afternoonEnd?: string | null
    hoursSchedule?: StoreHoursBlock[] | null
  }) => Promise<IpcResult<StoreRow>>

  /** Actualiza nombre, dirección y/o horarios de un local — solo admin */
  updateStore: (payload: {
    id: string
    name?: string
    address?: string | null
    morningStart?: string | null
    morningEnd?: string | null
    afternoonStart?: string | null
    afternoonEnd?: string | null
    hoursSchedule?: StoreHoursBlock[] | null
  }) => Promise<IpcResult<StoreRow>>

  /** Elimina un local — solo admin; solo si no tiene datos asociados */
  deleteStore: (payload: { id: string }) => Promise<IpcResult>

  /** Archiva un local — oculta de operaciones pero preserva historial */
  archiveStore: (payload: { id: string }) => Promise<IpcResult<StoreRow>>

  /** Desarchiva un local — lo vuelve a activar */
  unarchiveStore: (payload: { id: string }) => Promise<IpcResult<StoreRow>>

  /** Crea un producto nuevo — admin o cajera (BLOQUE I-B) */
  createProduct: (payload: CreateProductPayload) => Promise<IpcResult<{ id: string }>>

  /** Edita nombre, categoría, unidad, PLU. `active: false` (retiro global) solo admin. */
  updateProduct: (payload: UpdateProductPayload) => Promise<IpcResult>

  /** Cambia el precio vigente. Cajera: solo el local de la sesión. */
  setProductPrice: (payload: SetProductPricePayload) => Promise<IpcResult>

  /** Cambia varios precios del mismo local en una transacción (Editar precios). Una versión. */
  setProductPrices: (payload: SetProductPricesPayload) => Promise<IpcResult>

  /** Mueve e intercambia números PLU en tanda: todo o nada, una sola publicación. Cajera y admin. */
  applyPluMoves: (payload: ApplyPluMovesPayload) => Promise<IpcResult<{ changed: number }>>

  /** Activa o desactiva la disponibilidad en un local. Cajera: solo su local. */
  setProductAvailability: (payload: SetProductAvailabilityPayload) => Promise<IpcResult>

  /** Historial completo de precios de un producto en un local */
  getProductPriceHistory: (payload: GetPriceHistoryPayload) => Promise<IpcResult<PriceHistoryRow[]>>

  /** Versiones archivadas del catálogo de un local (snapshots previos a cada confirmación de precios) — solo admin */
  listCatalogRevisions: (payload: { storeId: string }) => Promise<IpcResult<CatalogRevisionRow[]>>

  /** Restaura un snapshot archivado como catálogo vigente y lo baja a SQLite — solo admin */
  restoreCatalogRevision: (payload: { storeId: string; revisionId: string }) => Promise<IpcResult<{ productCount: number }>>

  /** Auditoría de ficha / visibilidad / retiro global (BLOQUE I-B) */
  listCatalogAudit: (payload: { productId?: string; storeId?: string }) => Promise<IpcResult<CatalogAuditRow[]>>

  /** Lista cajeras del sistema — solo admin */
  listCashiers: () => Promise<IpcResult<CashierRow[]>>

  /** Crea una cuenta de cajera en Firebase Auth + perfil en Firestore — solo admin */
  createCashier: (payload: CreateCashierPayload) => Promise<IpcResult<{ uid: string }>>

  /** Actualiza locales autorizados (y opcionalmente nombre) — solo admin */
  updateCashier: (payload: UpdateCashierPayload) => Promise<IpcResult>

  /** Activa o desactiva una cajera en Firestore — solo admin */
  toggleCashier: (payload: ToggleCashierPayload) => Promise<IpcResult>

  /** Elimina (soft-delete) una cajera — solo admin. El Auth user persiste hasta que una Cloud Function lo limpie. */
  deleteCashier: (payload: DeleteCashierPayload) => Promise<IpcResult>

  /** Crea una venta (ítems + pagos) de forma atómica */
  createSale: (payload: CreateSalePayload) => Promise<IpcResult<SaleResult>>

  /** Lista las ventas confirmadas del turno activo (vista en vivo) */
  getShiftSales: () => Promise<IpcResult<ShiftSaleRow[]>>

  /** Cancela una venta (soft delete: status → 'cancelled'). Solo en el turno activo. */
  cancelSale: (saleId: string) => Promise<IpcResult>

  /**
   * Genera ventas ficticias de prueba en el turno activo. Solo disponible en
   * APP_ENV=dev; en producción el handler no se registra.
   */
  devGenerateSales: (payload: DevGenerateSalesPayload) => Promise<IpcResult<{ created: number }>>

  /**
   * Carga un turno de ejemplo para probar «Consultar turno»: varios movimientos de
   * cada pestaña. Solo en APP_ENV=dev; en producción el handler no se registra.
   */
  devSeedShiftSample: () => Promise<IpcResult<DevShiftSampleCounts>>
  /** Solo dev: turnos cerrados con cada estado de caja para el Historial. */
  devSeedCashStatusSample: () => Promise<IpcResult<{ shifts: number }>>
  /** Solo modo dev: pedidos repartidos en hoy, mañana, el resto de la semana y la que viene. */
  devSeedWeekOrders: () => Promise<IpcResult<{ orders: number }>>
  // ---- Prueba de la balanza Systel (solo APP_ENV=dev; en producción no hay handler) ----
  systelListPorts: () => Promise<SystelToolResult<SystelPortsInfo>>
  systelReadSignature: (payload: SystelConnection) => Promise<SystelToolResult<SystelSignatureInfo>>
  systelReadConfig: (payload: SystelConnection) => Promise<SystelToolResult<SystelConfigInfo>>
  systelReadPlu: (payload: SystelConnection & { pluNumber: number }) => Promise<SystelToolResult<SystelPluFieldsInfo | null>>
  systelTestPlu: (payload: SystelTestPluPayload) => Promise<SystelToolResult<SystelPluTestInfo>>

  /** Registra un gasto durante el turno activo */
  registerExpense: (payload: RegisterExpensePayload) => Promise<IpcResult<{ id: string }>>

  /** Registra un ingreso de efectivo a caja durante el turno activo */
  registerCashInject: (payload: {
    amount: number
    notes?: string
    injectReason?: 'aporte' | 'wallet_cash' | 'sobre_aparte'
    /** Solo Efectivo por digital: % entero. El recargo en pesos lo calcula la app. */
    surchargePercent?: number
  }) => Promise<IpcResult<{ id: string }>>

  /** Actualiza un gasto del turno activo (solo mientras el turno está abierto) */
  updateExpense: (payload: UpdateExpensePayload) => Promise<IpcResult<{ id: string }>>

  /** Elimina un gasto del turno activo y sus eventos de deuda asociados */
  deleteExpense: (id: string) => Promise<IpcResult<undefined>>

  /** Lista los gastos del turno activo */
  getShiftExpenses: () => Promise<IpcResult<ExpenseRow[]>>

  /** Devuelve el saldo de deuda actual hacia un proveedor (por providerId).
   *  storeId opcional: si se provee, consulta ese local en lugar del local de sesión. */
  getProviderDebt: (payload: { providerId: string; storeId?: string }) => Promise<IpcResult<ProviderDebtRow | null>>
  /** Proveedores a los que algún local les debe, con cuánto. Para Saldar deuda. */
  listOwedProviders: () => Promise<IpcResult<OwedProviderRow[]>>

  /** Devuelve los nombres de proveedores desde la cache (legacy; preferir listProviders) */
  getProviderNames: () => Promise<IpcResult<string[]>>

  /**
   * Retorna los conceptos de gasto usados previamente (para autocomplete).
   * Incluye sugerencias predefinidas si aún no hay historial.
   */
  getExpenseCategories: () => Promise<IpcResult<string[]>>

  getCashDiscountRule: () => Promise<IpcResult<DiscountRulesView>>
  /** Margen de la caja (igual en todos los locales). */
  getCashMargin: () => Promise<IpcResult<CashMarginView>>
  /** Solo los jefes. */
  setCashMargin: (payload: { margin: number }) => Promise<IpcResult<CashMarginView>>
  setCashDiscountRule: (payload: {
    minAmount: number
    percent: number
    schedule: CashDiscountBlock[]
    butcherVale?: ButcherValeDiscountRule
    digitalCashSurchargePercent?: number
  }) => Promise<IpcResult<DiscountRulesView>>

  listShiftCebo: (payload?: { weekOffset?: number }) => Promise<IpcResult<Array<{
    id: string
    /** Kilos de sebo (0 si fue solo huesos). */
    quantityKg: number
    bonesKg: number
    notes: string | null
    createdById: string
    createdByName: string
    createdAt: string
    updatedByName: string | null
    updatedAt: string | null
    canEdit: boolean
    amount: number | null
    paymentMethod: 'cash' | 'debit' | 'wallet' | 'credit' | null
  }>>>
  registerCebo: (payload: {
    quantityKg: number
    bonesKg: number
    notes?: string
    amount?: number
    paymentMethod?: 'cash' | 'debit' | 'wallet' | 'credit'
  }) => Promise<IpcResult<{ id: string }>>
  updateCebo: (payload: {
    id: string
    quantityKg: number
    bonesKg: number
    notes?: string
    amount?: number
    paymentMethod?: 'cash' | 'debit' | 'wallet' | 'credit'
  }) => Promise<IpcResult<{ id: string }>>

  /** Un envío, con uno o varios productos. Entra entero o no entra. */
  createStoreTransfer: (payload: {
    items: Array<{
      /** Producto del catálogo: el nombre y el PLU los pone el proceso principal. */
      productId: string
      quantity: number
      unit: 'kg' | 'u' | 'cajon'
      estimatedValue?: number | null
    }>
    fromStoreId: string
    toStoreId: string
    occurredAt: string
    notes?: string | null
  }) => Promise<IpcResult<{ ids: string[] }>>
  confirmStoreTransfer: (payload: {
    items: Array<{ id: string; receivedQuantity: number }>
  }) => Promise<IpcResult<{ hasDifference: boolean }>>
  cancelStoreTransfer: (payload: { ids: string[] }) => Promise<IpcResult<{ ids: string[] }>>
  listStoreTransfers: (payload: {
    startIso: string
    endIso: string
    refresh?: boolean
  }) => Promise<IpcResult<StoreTransferRow[]>>
  getPendingStoreTransfers: (payload: {
    startIso: string
    endIso: string
  }) => Promise<IpcResult<{ rows: StoreTransferRow[]; incomplete: boolean }>>

  listShiftMerch: (payload?: { weekOffset?: number }) => Promise<IpcResult<MerchandiseIntakeRow[]>>
  listMerchWeek: (payload: { weekOffset: number; storeIdFilter: string }) => Promise<IpcResult<MerchWeekBookResult>>
  getMerchVisitDraft: () => Promise<IpcResult<{
    id: string
    providerId: string | null
    providerName: string | null
    notes: string | null
    lines: MerchVisitFormLine[]
  } | null>>
  saveMerchVisitDraft: (payload: {
    providerId?: string
    provider?: string
    notes?: string
    lines: MerchVisitFormLine[]
  }) => Promise<IpcResult<{ id: string }>>
  discardMerchVisitDraft: () => Promise<IpcResult<{ id: string | null }>>
  /** Corrige o anula una visita confirmada del turno abierto. */
  correctMerchVisit: (payload: {
    intakeId: string
    reason: string
    void: boolean
    lines: MerchVisitLineDraft[]
    paidAmount: number
    /** Pago de deuda anterior después de corregir. Ausente: no cambia. */
    paysOldDebt?: number
    /** Observaciones. Ausente: no cambian. */
    notes?: string
  }) => Promise<IpcResult<{
    intakeId: string
    paidAmount: number
    debtAmount: number
    overpaidAmount: number
    oldDebtDelta: number
    cashDelta: number
    debtDelta: number
  }>>
  confirmMerchVisit: (payload: {
    lines: MerchVisitLineDraft[]
    notes?: string
    providerId?: string
    provider?: string
    concept?: string
    amount?: number
    newDebtAmount?: number
    paysOldDebt?: number
    debtStoreId?: string
    crossStorePayment?: number
    acceptPriceUpdates: boolean
    visitKind?: ProviderIntakeKind
    clientRequestId?: string
    paymentChannel?: 'cash' | 'digital'
  }) => Promise<IpcResult<{ id: string; expenseId: string | null }>>
  setMediaResDeliveryPaid: (payload: {
    lineId: string
    amount: number | null
  }) => Promise<IpcResult<{ lineId: string; costTotal: number; moneyRole: 'informed' | 'none' }>>
  getProviderPurchasePrices: (payload: { providerId: string }) => Promise<IpcResult<Array<{
    productKey: string
    name: string
    costUnit: 'kg' | 'unit' | 'pack'
    unitCost: number
    packContents: number | null
    /** Kilos que trae cada envase (bolsa de 5 kg). */
    packKg: number | null
    /** Nombre del envase (bolsa, caja, cajón). Null en lo recordado antes de guardarlo. */
    packLabel: string | null
    weighMode: 'each' | 'total' | null
    /** «No se vende»: la visita lo ofrece así. */
    notForSale: boolean
  }>>>
  listMerchRubros: (payload?: { includeArchived?: boolean }) => Promise<IpcResult<MerchRubroRow[]>>
  createMerchRubro: (payload: {
    name: string
    template: MerchIntakeTemplate
    packContents?: number
    packTareKg?: number
    packLabel?: string
    sortOrder?: number
  }) => Promise<IpcResult<MerchRubroRow>>
  updateMerchRubro: (payload: {
    id: string
    name?: string
    template?: MerchIntakeTemplate
    packContents?: number | null
    packTareKg?: number | null
    packLabel?: string | null
    sortOrder?: number
  }) => Promise<IpcResult<MerchRubroRow>>
  archiveMerchRubro: (payload: { id: string }) => Promise<IpcResult<{ id: string }>>
  unarchiveMerchRubro: (payload: { id: string }) => Promise<IpcResult<{ id: string }>>

  // ---- Proveedores (Fase S1) ----
  /** Lista proveedores activos desde la cache local. */
  listProviders: (payload?: { includeArchived?: boolean }) => Promise<IpcResult<ProviderRow[]>>
  /** Crea un proveedor nuevo (admin; también implícito desde el registro de gasto). */
  createProvider: (payload: { name: string; phone?: string; notes?: string }) => Promise<IpcResult<ProviderRow>>
  /** Edita nombre, teléfono o notas de un proveedor. */
  updateProvider: (payload: { id: string; name?: string; phone?: string | null; notes?: string | null }) => Promise<IpcResult<ProviderRow>>
  /** Cajera o admin: persiste qué mercadería trae (Productos / Media res / Pollo). */
  setProviderIntakeKind: (payload: {
    providerId?: string
    provider?: string
    intakeKind: ProviderIntakeKind
    /** Solo se guarda cuando la visita es de insumos. */
    supplyConcept?: string
  }) => Promise<IpcResult<ProviderRow>>
  /** Archiva un proveedor (lo oculta; conserva deuda e historial). */
  archiveProvider: (payload: { id: string }) => Promise<IpcResult<void>>
  /** Restaura un proveedor archivado. */
  unarchiveProvider: (payload: { id: string }) => Promise<IpcResult<void>>
  /**
   * Oculta el proveedor. Conserva deuda e historial para poder restaurarlo.
   */
  deleteProvider: (payload: { id: string }) => Promise<IpcResult<void>>
  /** Lista proveedores con deuda combinada cross-local (solo admin; lee Firestore). */
  getProvidersWithDebt: (payload?: { includeArchived?: boolean }) => Promise<IpcResult<ProviderWithDebtRow[]>>
  /** Cuenta corriente de un proveedor (cajera y admin, solo lectura para la cajera). */
  getProviderDebtHistory: (payload: { providerId: string }) => Promise<IpcResult<ProviderAccountHistory>>
  /**
   * Registra un pago de deuda con un proveedor (solo admin, sin caja).
   * El monto puede ser parcial.
   */
  settleProviderDebt: (payload: SettleProviderDebtPayload) => Promise<IpcResult<{ eventId: string }>>
  /** Admin: registra deuda o pago manual en un local (sin mover caja). */
  recordProviderLedger: (payload: {
    providerId: string
    storeId: string
    type: 'debt' | 'payment'
    amount: number
    notes?: string
  }) => Promise<IpcResult<{ eventId: string }>>
  /**
   * Jefes: deja el saldo de un local en `targetBalance` (positivo = deuda,
   * negativo = a favor). La diferencia la calcula la PC contra el saldo
   * confirmado por la nube; sin confirmar, no ajusta (BALANCE_UNCONFIRMED).
   */
  adjustProviderDebt: (payload: {
    providerId: string
    storeId: string
    targetBalance: number
  }) => Promise<IpcResult<{ eventId: string }>>
  /**
   * Última vez que la caja de un local avisó que tenía internet (cada 15 min).
   * `lastSeenAt` null: el local nunca avisó o la nube no contestó.
   */
  getStoreLastSeen: (payload: { storeId: string }) => Promise<IpcResult<{ lastSeenAt: string | null }>>
  /** Admin: aplica saldos a favor contra deudas de otros locales. */
  compensateProviderStores: (payload: { providerId: string }) => Promise<IpcResult<{ events: number }>>
  /**
   * Cajera con turno: el efectivo sale de esta caja y se imputa como pago
   * en uno o varios locales.
   */
  payProviderFromShift: (payload: {
    providerId: string
    allocations: Array<{ storeId: string; amount: number }>
    notes?: string
    /** Un jefe desde su panel: la caja que tiene abierta. */
    shiftId?: string
  }) => Promise<IpcResult<{ expenseId: string }>>

  // ---- Empleados / carniceros (Bloque D) ----
  listEmployees: (payload?: { includeArchived?: boolean }) => Promise<IpcResult<EmployeeRow[]>>
  createEmployee: (payload: CreateEmployeePayload) => Promise<IpcResult<EmployeeRow>>
  updateEmployee: (payload: UpdateEmployeePayload) => Promise<IpcResult<EmployeeRow>>
  archiveEmployee: (payload: { id: string }) => Promise<IpcResult<EmployeeRow>>
  unarchiveEmployee: (payload: { id: string }) => Promise<IpcResult<EmployeeRow>>
  /** Crea o restablece la cuenta Firebase del carnicero (email solo la primera vez). Guarda firebaseUid en SQLite. */
  grantButcherAccess: (payload: { employeeId: string; email?: string }) => Promise<IpcResult<{ uid: string }>>
  /** Email de la cuenta celular, leído del perfil Firestore. Vacío si no hay red. */
  listButcherLoginEmails: () => Promise<IpcResult<Array<{ uid: string; email: string }>>>
  /** Desactiva la cuenta Firebase del carnicero y borra firebaseUid en SQLite. */
  revokeButcherAccess: (payload: { employeeId: string }) => Promise<IpcResult>

  // ---- Asistencia (Bloque D) ----
  recordAttendance: (payload: RecordAttendancePayload) => Promise<IpcResult<AttendanceRow>>
  updateAttendance: (payload: UpdateAttendancePayload) => Promise<IpcResult<AttendanceRow>>
  listAttendance: (payload: ListAttendancePayload) => Promise<IpcResult<AttendanceRow[]>>

  // ---- Vales / adelantos (Bloque D) ----
  registerVale: (payload: RegisterValePayload) => Promise<IpcResult<EmployeeValeRow>>
  listVales: (payload: ListValesPayload) => Promise<IpcResult<EmployeeValeRow[]>>
  getWeeklyValeSummary: (payload: GetWeeklyValeSummaryPayload) => Promise<IpcResult<WeeklyValeSummary>>
  cancelVale: (payload: { id: string }) => Promise<IpcResult<EmployeeValeRow>>

  // ---- Pago de salario semanal (Bloque D) ----
  payWeeklySalary: (payload: PayWeeklySalaryPayload) => Promise<IpcResult<SalaryPaymentRow>>
  listSalaryPayments: (payload: ListSalaryPaymentsPayload) => Promise<IpcResult<SalaryPaymentRow[]>>
  getRemoteSalaryWeek: (payload: GetRemoteSalaryWeekPayload) => Promise<IpcResult<RemoteSalaryWeek>>
  /**
   * Anula un pago de sueldo con motivo. Los jefes siempre; la cajera solo en el
   * turno abierto en que pagó. `moneyBack`: la plata volvió a la caja (o al
   * turno cerrado, como corrección). False si se anuló solo el registro.
   */
  voidSalaryPayment: (payload: { id: string; reason: string }) => Promise<IpcResult<{ moneyBack: boolean }>>

  // ---- Conteo de stock (Bloque E) ----
  createStockCount: (payload: CreateStockCountPayload) => Promise<IpcResult<StockCountDetail>>
  listStockCounts: (payload?: ListStockCountsPayload) => Promise<IpcResult<StockCountRow[]>>
  getStockCountDetail: (payload: GetStockCountDetailPayload) => Promise<IpcResult<StockCountDetail>>
  getDraftStockCount: (payload?: GetDraftStockCountPayload) => Promise<IpcResult<StockCountDetail | null>>
  discardStockCountDraft: (payload: GetStockCountDetailPayload) => Promise<IpcResult>
  /** Baja los conteos hechos en otra PC. Falla sin internet; la lista local sigue sirviendo. */
  syncStockCounts: () => Promise<IpcResult<{ changed: number }>>

  // ---- Clientes especiales (Fase 6) ----
  /** Crea un cliente nuevo */
  createCustomer: (payload: CreateCustomerPayload) => Promise<IpcResult<CustomerRow>>
  /** Lista clientes (con búsqueda opcional por nombre/DNI/teléfono) */
  getCustomers: (payload?: GetCustomersPayload) => Promise<IpcResult<CustomerRow[]>>
  /** Edita nombre, DNI, teléfono, tipo, notas o estado activo */
  updateCustomer: (payload: UpdateCustomerPayload) => Promise<IpcResult<CustomerRow>>

  // ---- Deudas / cuenta corriente (Fase 6) ----
  /** Marca una venta como deuda y la asocia a un cliente (existente o nuevo) */
  createDebt: (payload: CreateDebtPayload) => Promise<IpcResult<DebtEventRow>>
  /** Crea un cliente fiado y, si el saldo es mayor a 0, el evento `created` sin venta. */
  createCustomerWithInitialDebt: (
    payload: CreateCustomerWithInitialDebtPayload,
  ) => Promise<IpcResult<CreateCustomerWithInitialDebtResult>>
  /** Lista de cuentas con saldo. Una fila por cliente y local. Cero no entra. */
  getDebts: (payload?: { storeIdFilter?: string; includeSettled?: boolean }) => Promise<IpcResult<CustomerDebtSummary[]>>
  /** Saldo y ledger completo de un cliente */
  getCustomerBalance: (payload: { customerId: string }) => Promise<IpcResult<CustomerDebtSummary>>
  /** Registra un pago parcial o total */
  addDebtPayment: (payload: AddDebtPaymentPayload) => Promise<IpcResult<DebtEventRow>>
  /** Cancela la deuda activa de un cliente (anulación, no borrado) */
  cancelDebt: (payload: CancelDebtPayload) => Promise<IpcResult>
  /** Anula un cobro de fiado del turno abierto. La deuda vuelve y la caja resta el efectivo. */
  voidDebtPayment: (payload: { eventId: string; reason: string }) => Promise<IpcResult<{ voidedIds: string[] }>>

  // ---- Clientes especiales (Fase 6 addendum, solo admins crean/editan) ----
  listSpecialCustomers: (payload?: { storeIdFilter?: string }) => Promise<IpcResult<SpecialCustomerRow[]>>
  createSpecialCustomer: (payload: CreateSpecialCustomerPayload) => Promise<IpcResult<SpecialCustomerRow>>
  updateSpecialCustomer: (payload: UpdateSpecialCustomerPayload) => Promise<IpcResult>
  deleteSpecialCustomer: (payload: { id: string }) => Promise<IpcResult>
  getSpecialCustomerPrices: (payload: { specialCustomerId: string }) => Promise<IpcResult<SpecialCustomerPriceRow[]>>
  setSpecialCustomerPrice: (payload: SetSpecialCustomerPricePayload) => Promise<IpcResult>
  deleteSpecialCustomerPrice: (payload: { specialCustomerId: string; productId: string }) => Promise<IpcResult>

  // ---- Pedidos (Fase 7) ----
  createOrder: (payload: CreateOrderPayload) => Promise<IpcResult<OrderRow>>
  listOrders: (payload?: ListOrdersPayload) => Promise<IpcResult<OrderRow[]>>
  updateOrderStatus: (payload: UpdateOrderStatusPayload) => Promise<IpcResult<OrderRow>>
  updateOrder: (payload: UpdateOrderPayload) => Promise<IpcResult<OrderRow>>
  deleteOrder: (payload: { id: string }) => Promise<IpcResult>
  hardDeleteOrder: (payload: { id: string }) => Promise<IpcResult>
  /** Devuelve en efectivo una seña que entró en efectivo en este mismo turno: queda anulada. */
  refundOrderDeposit: (payload: { id: string }) => Promise<IpcResult>
  /** Cobra el resto del pedido (seña ya descontada) y lo marca entregado. */
  chargeOrder: (payload: ChargeOrderPayload) => Promise<IpcResult<OrderRow>>

  // ---- Historial completo (Fase 7 — solo admin) ----
  getHistoryShifts: (payload?: GetHistoryShiftsPayload) => Promise<IpcResult<HistoryShiftRow[]>>
  /** localOnly: solo la base de esta PC, sin leer Firestore (turno abierto de esta PC). */
  getHistoryShiftDetail: (payload: { shiftId: string; localOnly?: boolean }) => Promise<IpcResult<HistoryShiftDetail>>
  getRemoteEmployeeVales: (payload?: GetRemoteEmployeeValesPayload) => Promise<IpcResult<RemoteEmployeeValeRow[]>>

  // ---- Gestión de PLUs ----
  /** Prueba de enlace con la balanza (cmd 0002) */
  kretzTestLink: () => Promise<IpcResult<{ linked: boolean }>>
  /** Crea o actualiza un PLU en la balanza (cmd 2005) */
  kretzSendPlu: (payload: SendPluPayload) => Promise<IpcResult<{ pluNumber: string }>>
  /** Borra un PLU de la balanza (cmd 3005) */
  kretzDeletePlu: (payload: DeletePluPayload) => Promise<IpcResult<{ pluNumber: string }>>
  /** Lee un PLU de la balanza por número (cmd 5005) */
  kretzReadPlu: (payload: ReadPluPayload) => Promise<IpcResult<PluRow | null>>
  /** Cantidad de PLUs almacenados en la balanza (cmd 5001) */
  kretzReadPluCount: () => Promise<IpcResult<{ count: number }>>

  /** Carga masiva del catálogo del local a la balanza (verifica enlace R30 primero) */
  kretzSyncCatalog: (storeId: string) => Promise<IpcResult<KretzSyncResult>>

  /** Averigua qué balanza está enchufada (Kretz o Systel) antes de cargar. Solo lectura. */
  scaleDetect: (storeId: string) => Promise<IpcResult<ScaleDetectResult>>
  /** Carga masiva del catálogo del local a la Systel enchufada. */
  systelSyncCatalog: (storeId: string) => Promise<IpcResult<SystelSyncResult>>

  /** Progreso de la carga masiva (Kretz o Systel). Devuelve función para desuscribir. */
  onKretzSyncProgress: (cb: (progress: KretzSyncProgress) => void) => () => void

  // ---- Preferencias de UI ----
  getUiSettings: () => Promise<IpcResult<UiSettings>>
  setUiSettings: (payload: UiSettingsPatch) => Promise<IpcResult<UiSettings>>
  /** Pone el zoom de la usuaria que entró. La pantalla lo pide al salir del ingreso. */
  applyUserZoom: () => Promise<IpcResult<UiSettings>>
}

declare global {
  interface Window {
    hw: HwApi
  }
}
