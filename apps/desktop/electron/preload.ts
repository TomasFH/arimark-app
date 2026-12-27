import { contextBridge, ipcRenderer } from 'electron'
import { IPC } from './ipc/channels'
import type { HwApi, HardwareStatus, KretzSyncProgress, UiSettings } from '../src/types/hw-api'

const hw: HwApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC.GET_APP_INFO),
  onAppQuitRequested: cb => {
    const listener = () => cb()
    ipcRenderer.on(IPC.APP_QUIT_REQUESTED, listener)
    return () => ipcRenderer.removeListener(IPC.APP_QUIT_REQUESTED, listener)
  },
  confirmAppQuit: () => ipcRenderer.invoke(IPC.CONFIRM_APP_QUIT),
  copyScreenImage: () => ipcRenderer.invoke(IPC.COPY_SCREEN_IMAGE),

  getInitStatus: () => ipcRenderer.invoke(IPC.GET_INIT_STATUS),

  getHardwareStatus: () => ipcRenderer.invoke(IPC.GET_HARDWARE_STATUS),

  onHardwareStatusChange: cb => {
    const listener = (_event: Electron.IpcRendererEvent, status: HardwareStatus) => cb(status)
    ipcRenderer.on(IPC.HARDWARE_STATUS_CHANGE, listener)
    return () => ipcRenderer.removeListener(IPC.HARDWARE_STATUS_CHANGE, listener)
  },

  getHardwareConfig: () => ipcRenderer.invoke(IPC.GET_HARDWARE_CONFIG),

  setHardwareConfig: payload => ipcRenderer.invoke(IPC.SET_HARDWARE_CONFIG, payload),

  kretzDetectPort: () => ipcRenderer.invoke(IPC.KRETZ_DETECT_PORT),

  activateInstallation: payload => ipcRenderer.invoke(IPC.ACTIVATE_INSTALLATION, payload),

  login: payload => ipcRenderer.invoke(IPC.LOGIN, payload),

  loginCashier: payload => ipcRenderer.invoke(IPC.LOGIN_CASHIER, payload),

  loginAdmin: payload => ipcRenderer.invoke(IPC.LOGIN_ADMIN, payload),

  logout: payload => ipcRenderer.invoke(IPC.LOGOUT, payload),

  sendPasswordReset: payload => ipcRenderer.invoke(IPC.SEND_PASSWORD_RESET, payload),

  changePassword: payload => ipcRenderer.invoke(IPC.CHANGE_PASSWORD, payload),

  refreshRemoteData: () => ipcRenderer.invoke(IPC.REFRESH_REMOTE_DATA),

  getActiveShift: () => ipcRenderer.invoke(IPC.GET_ACTIVE_SHIFT),

  getStoreOpenShift: () => ipcRenderer.invoke(IPC.GET_STORE_OPEN_SHIFT),

  getUserOpenShift: () => ipcRenderer.invoke(IPC.GET_USER_OPEN_SHIFT),

  getCashHandover: () => ipcRenderer.invoke(IPC.GET_CASH_HANDOVER),

  openShift: payload => ipcRenderer.invoke(IPC.OPEN_SHIFT, payload),

  getShiftSummary: () => ipcRenderer.invoke(IPC.GET_SHIFT_SUMMARY),

  closeShift: payload => ipcRenderer.invoke(IPC.CLOSE_SHIFT, payload),

  addPartialDelivery: payload => ipcRenderer.invoke(IPC.ADD_PARTIAL_DELIVERY, payload),

  listPartialDeliveries: () => ipcRenderer.invoke(IPC.LIST_PARTIAL_DELIVERIES),

  voidPartialDelivery: payload => ipcRenderer.invoke(IPC.VOID_PARTIAL_DELIVERY, payload),

  forceCloseOpenShift: payload => ipcRenderer.invoke(IPC.FORCE_CLOSE_OPEN_SHIFT, payload),

  closeOtherShift: payload => ipcRenderer.invoke(IPC.CLOSE_OTHER_SHIFT, payload),

  correctShiftClose: payload => ipcRenderer.invoke(IPC.CORRECT_SHIFT_CLOSE, payload),
  listShiftRevisions: payload => ipcRenderer.invoke(IPC.LIST_SHIFT_REVISIONS, payload),
  voidClosedShiftSale: payload => ipcRenderer.invoke(IPC.VOID_CLOSED_SHIFT_SALE, payload),
  addClosedShiftSale: payload => ipcRenderer.invoke(IPC.ADD_CLOSED_SHIFT_SALE, payload),
  getTalonControl: payload => ipcRenderer.invoke(IPC.TALON_CONTROL_GET, payload),
  saveTalonControl: payload => ipcRenderer.invoke(IPC.TALON_CONTROL_SAVE, payload),
  finishTalonControl: payload => ipcRenderer.invoke(IPC.TALON_CONTROL_FINISH, payload),
  listTalonControlShifts: () => ipcRenderer.invoke(IPC.TALON_CONTROL_SHIFTS),
  addClosedShiftExpense: payload => ipcRenderer.invoke(IPC.ADD_CLOSED_SHIFT_EXPENSE, payload),
  voidClosedShiftExpense: payload => ipcRenderer.invoke(IPC.VOID_CLOSED_SHIFT_EXPENSE, payload),
  correctClosedShiftInject: payload => ipcRenderer.invoke(IPC.CORRECT_CLOSED_SHIFT_INJECT, payload),
  listShiftInjects: () => ipcRenderer.invoke(IPC.LIST_SHIFT_INJECTS),
  voidShiftInject: payload => ipcRenderer.invoke(IPC.VOID_SHIFT_INJECT, payload),
  correctShiftInject: payload => ipcRenderer.invoke(IPC.CORRECT_SHIFT_INJECT, payload),
  getAdminSummary: payload => ipcRenderer.invoke(IPC.GET_ADMIN_SUMMARY, payload),

  getSummaryExpenses: payload => ipcRenderer.invoke(IPC.GET_SUMMARY_EXPENSES, payload),

  getAdminFiadoNow: payload => ipcRenderer.invoke(IPC.GET_ADMIN_FIADO_NOW, payload),

  getPeriodFiado: payload => ipcRenderer.invoke(IPC.GET_PERIOD_FIADO, payload),


  getCustomerDebtHistory: payload => ipcRenderer.invoke(IPC.GET_CUSTOMER_DEBT_HISTORY, payload),

  onShiftInactivityWarning: cb => {
    const listener = () => cb()
    ipcRenderer.on(IPC.SHIFT_INACTIVITY_WARNING, listener)
    return () => ipcRenderer.removeListener(IPC.SHIFT_INACTIVITY_WARNING, listener)
  },

  onOfflineSessionUpgraded: cb => {
    const listener = () => cb()
    ipcRenderer.on(IPC.OFFLINE_SESSION_UPGRADED, listener)
    return () => ipcRenderer.removeListener(IPC.OFFLINE_SESSION_UPGRADED, listener)
  },

  onOfflineSessionRevoked: cb => {
    const listener = () => cb()
    ipcRenderer.on(IPC.OFFLINE_SESSION_REVOKED, listener)
    return () => ipcRenderer.removeListener(IPC.OFFLINE_SESSION_REVOKED, listener)
  },

  getConnectionState: () => ipcRenderer.invoke(IPC.GET_CONNECTION_STATE),

  onConnectionChanged: cb => {
    const listener = (_event: Electron.IpcRendererEvent, data: { online: boolean }) => cb(data.online)
    ipcRenderer.on(IPC.CONNECTION_CHANGED, listener)
    return () => ipcRenderer.removeListener(IPC.CONNECTION_CHANGED, listener)
  },

  onDebtSyncUpdated: cb => {
    const listener = () => cb()
    ipcRenderer.on(IPC.DEBT_SYNC_UPDATED, listener)
    return () => ipcRenderer.removeListener(IPC.DEBT_SYNC_UPDATED, listener)
  },

  onSpecialCustomerSyncUpdated: cb => {
    const listener = () => cb()
    ipcRenderer.on(IPC.SPECIAL_CUSTOMER_SYNC_UPDATED, listener)
    return () => ipcRenderer.removeListener(IPC.SPECIAL_CUSTOMER_SYNC_UPDATED, listener)
  },

  onCatalogSyncUpdated: cb => {
    const listener = (_event: Electron.IpcRendererEvent, payload?: { storeId?: string }) => cb(payload)
    ipcRenderer.on(IPC.CATALOG_SYNC_UPDATED, listener)
    return () => ipcRenderer.removeListener(IPC.CATALOG_SYNC_UPDATED, listener)
  },

  onOrderSyncUpdated: cb => {
    const listener = () => cb()
    ipcRenderer.on(IPC.ORDER_SYNC_UPDATED, listener)
    return () => ipcRenderer.removeListener(IPC.ORDER_SYNC_UPDATED, listener)
  },

  onUiSettingsChanged: cb => {
    const listener = (_event: Electron.IpcRendererEvent, settings: UiSettings) => cb(settings)
    ipcRenderer.on(IPC.UI_SETTINGS_CHANGED, listener)
    return () => ipcRenderer.removeListener(IPC.UI_SETTINGS_CHANGED, listener)
  },

  dismissInactivityWarning: () => ipcRenderer.invoke(IPC.DISMISS_INACTIVITY_WARNING),

  getProducts: () => ipcRenderer.invoke(IPC.GET_PRODUCTS),

  getPieceWeights: () => ipcRenderer.invoke(IPC.GET_PIECE_WEIGHTS),

  setPieceWeights: payload => ipcRenderer.invoke(IPC.SET_PIECE_WEIGHTS, payload),

  getAllProducts: (storeId) => ipcRenderer.invoke(IPC.GET_ALL_PRODUCTS, storeId),

  getStores: (payload?: { includeArchived?: boolean }) => ipcRenderer.invoke(IPC.GET_STORES, payload),

  createProduct: (payload) => ipcRenderer.invoke(IPC.CREATE_PRODUCT, payload),

  updateProduct: (payload) => ipcRenderer.invoke(IPC.UPDATE_PRODUCT, payload),

  setProductPrice: (payload) => ipcRenderer.invoke(IPC.SET_PRODUCT_PRICE, payload),

  setProductPrices: (payload) => ipcRenderer.invoke(IPC.SET_PRODUCT_PRICES, payload),

  applyPluMoves: (payload) => ipcRenderer.invoke(IPC.APPLY_PLU_MOVES, payload),

  setProductAvailability: (payload) => ipcRenderer.invoke(IPC.SET_PRODUCT_AVAILABILITY, payload),

  getProductPriceHistory: (payload) => ipcRenderer.invoke(IPC.GET_PRODUCT_PRICE_HISTORY, payload),

  listCatalogRevisions: (payload) => ipcRenderer.invoke(IPC.LIST_CATALOG_REVISIONS, payload),

  listCatalogAudit: (payload) => ipcRenderer.invoke(IPC.LIST_CATALOG_AUDIT, payload),

  restoreCatalogRevision: (payload) => ipcRenderer.invoke(IPC.RESTORE_CATALOG_REVISION, payload),

  listCashiers: () => ipcRenderer.invoke(IPC.LIST_CASHIERS),
  createCashier: (payload) => ipcRenderer.invoke(IPC.CREATE_CASHIER, payload),
  updateCashier: (payload) => ipcRenderer.invoke(IPC.UPDATE_CASHIER, payload),
  toggleCashier: (payload) => ipcRenderer.invoke(IPC.TOGGLE_CASHIER, payload),
  deleteCashier: (payload) => ipcRenderer.invoke(IPC.DELETE_CASHIER, payload),

  createSale: payload => ipcRenderer.invoke(IPC.CREATE_SALE, payload),

  getShiftSales: () => ipcRenderer.invoke(IPC.GET_SHIFT_SALES),
  cancelSale: (saleId: string) => ipcRenderer.invoke(IPC.CANCEL_SALE, saleId),

  devGenerateSales: payload => ipcRenderer.invoke(IPC.DEV_GENERATE_SALES, payload),
  devSeedShiftSample: () => ipcRenderer.invoke(IPC.DEV_SEED_SHIFT_SAMPLE),
  devSeedCashStatusSample: () => ipcRenderer.invoke(IPC.DEV_SEED_CASH_STATUS_SAMPLE),
  devSeedWeekOrders: () => ipcRenderer.invoke(IPC.DEV_SEED_WEEK_ORDERS),

  systelListPorts: () => ipcRenderer.invoke(IPC.SYSTEL_LIST_PORTS),
  systelReadSignature: payload => ipcRenderer.invoke(IPC.SYSTEL_READ_SIGNATURE, payload),
  systelReadConfig: payload => ipcRenderer.invoke(IPC.SYSTEL_READ_CONFIG, payload),
  systelReadPlu: payload => ipcRenderer.invoke(IPC.SYSTEL_READ_PLU, payload),
  systelTestPlu: payload => ipcRenderer.invoke(IPC.SYSTEL_TEST_PLU, payload),

  registerExpense: payload => ipcRenderer.invoke(IPC.REGISTER_EXPENSE, payload),

  registerCashInject: payload => ipcRenderer.invoke(IPC.REGISTER_CASH_INJECT, payload),

  updateExpense: payload => ipcRenderer.invoke(IPC.UPDATE_EXPENSE, payload),

  deleteExpense: id => ipcRenderer.invoke(IPC.DELETE_EXPENSE, { id }),

  getShiftExpenses: () => ipcRenderer.invoke(IPC.GET_SHIFT_EXPENSES),

  getExpenseCategories: () => ipcRenderer.invoke(IPC.GET_EXPENSE_CATEGORIES),

  getCashDiscountRule: () => ipcRenderer.invoke(IPC.GET_CASH_DISCOUNT_RULE),
  setCashDiscountRule: payload => ipcRenderer.invoke(IPC.SET_CASH_DISCOUNT_RULE, payload),
  getCashMargin: () => ipcRenderer.invoke(IPC.GET_CASH_MARGIN),
  setCashMargin: payload => ipcRenderer.invoke(IPC.SET_CASH_MARGIN, payload),

  listShiftCebo: payload => ipcRenderer.invoke(IPC.LIST_SHIFT_CEBO, payload),
  registerCebo: payload => ipcRenderer.invoke(IPC.REGISTER_CEBO, payload),
  updateCebo: payload => ipcRenderer.invoke(IPC.UPDATE_CEBO, payload),

  createStoreTransfer: payload => ipcRenderer.invoke(IPC.CREATE_STORE_TRANSFER, payload),
  confirmStoreTransfer: payload => ipcRenderer.invoke(IPC.CONFIRM_STORE_TRANSFER, payload),
  cancelStoreTransfer: payload => ipcRenderer.invoke(IPC.CANCEL_STORE_TRANSFER, payload),
  listStoreTransfers: payload => ipcRenderer.invoke(IPC.LIST_STORE_TRANSFERS, payload),
  getPendingStoreTransfers: payload => ipcRenderer.invoke(IPC.GET_PENDING_STORE_TRANSFERS, payload),

  listShiftMerch: payload => ipcRenderer.invoke(IPC.LIST_SHIFT_MERCH, payload),
  listMerchWeek: payload => ipcRenderer.invoke(IPC.LIST_MERCH_WEEK, payload),
  getMerchVisitDraft: () => ipcRenderer.invoke(IPC.GET_MERCH_VISIT_DRAFT),
  saveMerchVisitDraft: payload => ipcRenderer.invoke(IPC.SAVE_MERCH_VISIT_DRAFT, payload),
  discardMerchVisitDraft: () => ipcRenderer.invoke(IPC.DISCARD_MERCH_VISIT_DRAFT),
  confirmMerchVisit: payload => ipcRenderer.invoke(IPC.CONFIRM_MERCH_VISIT, payload),
  correctMerchVisit: payload => ipcRenderer.invoke(IPC.CORRECT_MERCH_VISIT, payload),
  setMediaResDeliveryPaid: payload => ipcRenderer.invoke(IPC.SET_MEDIA_RES_DELIVERY_PAID, payload),
  getProviderPurchasePrices: payload => ipcRenderer.invoke(IPC.GET_PROVIDER_PURCHASE_PRICES, payload),
  listMerchRubros: payload => ipcRenderer.invoke(IPC.LIST_MERCH_RUBROS, payload),
  createMerchRubro: payload => ipcRenderer.invoke(IPC.CREATE_MERCH_RUBRO, payload),
  updateMerchRubro: payload => ipcRenderer.invoke(IPC.UPDATE_MERCH_RUBRO, payload),
  archiveMerchRubro: payload => ipcRenderer.invoke(IPC.ARCHIVE_MERCH_RUBRO, payload),
  unarchiveMerchRubro: payload => ipcRenderer.invoke(IPC.UNARCHIVE_MERCH_RUBRO, payload),

  getProviderDebt: payload => ipcRenderer.invoke(IPC.GET_PROVIDER_DEBT, payload),
  listOwedProviders: () => ipcRenderer.invoke(IPC.LIST_OWED_PROVIDERS),

  getProviderNames: () => ipcRenderer.invoke(IPC.GET_PROVIDER_NAMES),

  // Proveedores (Fase S1)
  listProviders: payload => ipcRenderer.invoke(IPC.LIST_PROVIDERS, payload),
  createProvider: payload => ipcRenderer.invoke(IPC.CREATE_PROVIDER, payload),
  updateProvider: payload => ipcRenderer.invoke(IPC.UPDATE_PROVIDER, payload),
  setProviderIntakeKind: payload => ipcRenderer.invoke(IPC.SET_PROVIDER_INTAKE_KIND, payload),
  archiveProvider: payload => ipcRenderer.invoke(IPC.ARCHIVE_PROVIDER, payload),
  unarchiveProvider: payload => ipcRenderer.invoke(IPC.UNARCHIVE_PROVIDER, payload),
  deleteProvider: payload => ipcRenderer.invoke(IPC.DELETE_PROVIDER, payload),
  getProvidersWithDebt: payload => ipcRenderer.invoke(IPC.GET_PROVIDERS_WITH_DEBT, payload),
  getProviderDebtHistory: payload => ipcRenderer.invoke(IPC.GET_PROVIDER_DEBT_HISTORY, payload),
  settleProviderDebt: payload => ipcRenderer.invoke(IPC.SETTLE_PROVIDER_DEBT, payload),
  recordProviderLedger: payload => ipcRenderer.invoke(IPC.RECORD_PROVIDER_LEDGER, payload),
  adjustProviderDebt: payload => ipcRenderer.invoke(IPC.ADJUST_PROVIDER_DEBT, payload),
  getStoreLastSeen: payload => ipcRenderer.invoke(IPC.GET_STORE_LAST_SEEN, payload),
  compensateProviderStores: payload => ipcRenderer.invoke(IPC.COMPENSATE_PROVIDER_STORES, payload),
  payProviderFromShift: payload => ipcRenderer.invoke(IPC.PAY_PROVIDER_FROM_SHIFT, payload),

  // Empleados / carniceros (Bloque D)
  listEmployees: payload => ipcRenderer.invoke(IPC.LIST_EMPLOYEES, payload),
  createEmployee: payload => ipcRenderer.invoke(IPC.CREATE_EMPLOYEE, payload),
  updateEmployee: payload => ipcRenderer.invoke(IPC.UPDATE_EMPLOYEE, payload),
  archiveEmployee: payload => ipcRenderer.invoke(IPC.ARCHIVE_EMPLOYEE, payload),
  unarchiveEmployee: payload => ipcRenderer.invoke(IPC.UNARCHIVE_EMPLOYEE, payload),
  grantButcherAccess: payload => ipcRenderer.invoke(IPC.GRANT_BUTCHER_ACCESS, payload),
  listButcherLoginEmails: () => ipcRenderer.invoke(IPC.LIST_BUTCHER_LOGIN_EMAILS),
  revokeButcherAccess: payload => ipcRenderer.invoke(IPC.REVOKE_BUTCHER_ACCESS, payload),

  // Asistencia (Bloque D)
  recordAttendance: payload => ipcRenderer.invoke(IPC.RECORD_ATTENDANCE, payload),
  updateAttendance: payload => ipcRenderer.invoke(IPC.UPDATE_ATTENDANCE, payload),
  listAttendance: payload => ipcRenderer.invoke(IPC.LIST_ATTENDANCE, payload),

  // Vales / adelantos (Bloque D)
  registerVale: payload => ipcRenderer.invoke(IPC.REGISTER_VALE, payload),
  listVales: payload => ipcRenderer.invoke(IPC.LIST_VALES, payload),
  getWeeklyValeSummary: payload => ipcRenderer.invoke(IPC.GET_WEEKLY_VALE_SUMMARY, payload),
  cancelVale: payload => ipcRenderer.invoke(IPC.CANCEL_VALE, payload),

  // Pago de salario semanal (Bloque D)
  payWeeklySalary: payload => ipcRenderer.invoke(IPC.PAY_WEEKLY_SALARY, payload),
  listSalaryPayments: payload => ipcRenderer.invoke(IPC.LIST_SALARY_PAYMENTS, payload),
  getRemoteSalaryWeek: payload => ipcRenderer.invoke(IPC.GET_REMOTE_SALARY_WEEK, payload),
  voidSalaryPayment: payload => ipcRenderer.invoke(IPC.VOID_SALARY_PAYMENT, payload),

  // Conteo de stock (Bloque E)
  createStockCount: payload => ipcRenderer.invoke(IPC.CREATE_STOCK_COUNT, payload),
  listStockCounts: payload => ipcRenderer.invoke(IPC.LIST_STOCK_COUNTS, payload),
  getStockCountDetail: payload => ipcRenderer.invoke(IPC.GET_STOCK_COUNT_DETAIL, payload),
  getDraftStockCount: payload => ipcRenderer.invoke(IPC.GET_DRAFT_STOCK_COUNT, payload),
  discardStockCountDraft: payload => ipcRenderer.invoke(IPC.DISCARD_STOCK_COUNT_DRAFT, payload),
  syncStockCounts: () => ipcRenderer.invoke(IPC.SYNC_STOCK_COUNTS),

  // Clientes especiales (Fase 6)
  createCustomer: payload => ipcRenderer.invoke(IPC.CREATE_CUSTOMER, payload),
  getCustomers: payload => ipcRenderer.invoke(IPC.GET_CUSTOMERS, payload),
  updateCustomer: payload => ipcRenderer.invoke(IPC.UPDATE_CUSTOMER, payload),

  // Deudas / cuenta corriente (Fase 6)
  createDebt: payload => ipcRenderer.invoke(IPC.CREATE_DEBT, payload),
  createCustomerWithInitialDebt: payload => ipcRenderer.invoke(IPC.CREATE_CUSTOMER_WITH_INITIAL_DEBT, payload),
  getDebts: payload => ipcRenderer.invoke(IPC.GET_DEBTS, payload),
  getCustomerBalance: payload => ipcRenderer.invoke(IPC.GET_CUSTOMER_BALANCE, payload),
  addDebtPayment: payload => ipcRenderer.invoke(IPC.ADD_DEBT_PAYMENT, payload),
  cancelDebt: payload => ipcRenderer.invoke(IPC.CANCEL_DEBT, payload),
  voidDebtPayment: payload => ipcRenderer.invoke(IPC.VOID_DEBT_PAYMENT, payload),

  // Clientes especiales (Fase 6 addendum — separados de fiados, solo admins editan)
  listSpecialCustomers: payload => ipcRenderer.invoke(IPC.LIST_SPECIAL_CUSTOMERS, payload),
  createSpecialCustomer: payload => ipcRenderer.invoke(IPC.CREATE_SPECIAL_CUSTOMER, payload),
  updateSpecialCustomer: payload => ipcRenderer.invoke(IPC.UPDATE_SPECIAL_CUSTOMER, payload),
  deleteSpecialCustomer: payload => ipcRenderer.invoke(IPC.DELETE_SPECIAL_CUSTOMER, payload),
  getSpecialCustomerPrices: payload => ipcRenderer.invoke(IPC.GET_SPECIAL_CUSTOMER_PRICES, payload),
  setSpecialCustomerPrice: payload => ipcRenderer.invoke(IPC.SET_SPECIAL_CUSTOMER_PRICE, payload),
  deleteSpecialCustomerPrice: payload => ipcRenderer.invoke(IPC.DELETE_SPECIAL_CUSTOMER_PRICE, payload),

  // Gestión de locales (multi-local)
  selectStore: payload => ipcRenderer.invoke(IPC.SELECT_STORE, payload),
  createStore: payload => ipcRenderer.invoke(IPC.CREATE_STORE, payload),
  updateStore: payload => ipcRenderer.invoke(IPC.UPDATE_STORE, payload),
  deleteStore: payload => ipcRenderer.invoke(IPC.DELETE_STORE, payload),
  archiveStore: payload => ipcRenderer.invoke(IPC.ARCHIVE_STORE, payload),
  unarchiveStore: payload => ipcRenderer.invoke(IPC.UNARCHIVE_STORE, payload),

  // Pedidos (Fase 7)
  createOrder: payload => ipcRenderer.invoke(IPC.CREATE_ORDER, payload),
  listOrders: payload => ipcRenderer.invoke(IPC.LIST_ORDERS, payload),
  updateOrderStatus: payload => ipcRenderer.invoke(IPC.UPDATE_ORDER_STATUS, payload),
  updateOrder: payload => ipcRenderer.invoke(IPC.UPDATE_ORDER, payload),
  deleteOrder: payload => ipcRenderer.invoke(IPC.DELETE_ORDER, payload),
  hardDeleteOrder: payload => ipcRenderer.invoke(IPC.HARD_DELETE_ORDER, payload),
  refundOrderDeposit: payload => ipcRenderer.invoke(IPC.REFUND_ORDER_DEPOSIT, payload),
  chargeOrder: payload => ipcRenderer.invoke(IPC.CHARGE_ORDER, payload),

  // Historial completo (Fase 7 — solo admin)
  getHistoryShifts: payload => ipcRenderer.invoke(IPC.GET_HISTORY_SHIFTS, payload),
  getHistoryShiftDetail: payload => ipcRenderer.invoke(IPC.GET_HISTORY_SHIFT_DETAIL, payload),
  getRemoteEmployeeVales: payload => ipcRenderer.invoke(IPC.GET_REMOTE_EMPLOYEE_VALES, payload),

  // Gestión de PLUs (balanza KRETZ)
  kretzTestLink: () => ipcRenderer.invoke(IPC.KRETZ_TEST_LINK),

  kretzSendPlu: payload => ipcRenderer.invoke(IPC.KRETZ_SEND_PLU, payload),

  kretzDeletePlu: payload => ipcRenderer.invoke(IPC.KRETZ_DELETE_PLU, payload),

  kretzReadPlu: payload => ipcRenderer.invoke(IPC.KRETZ_READ_PLU, payload),

  kretzReadPluCount: () => ipcRenderer.invoke(IPC.KRETZ_READ_PLU_COUNT),

  kretzSyncCatalog: storeId => ipcRenderer.invoke(IPC.KRETZ_SYNC_CATALOG, storeId),

  scaleDetect: storeId => ipcRenderer.invoke(IPC.SCALE_DETECT, storeId),

  systelSyncCatalog: storeId => ipcRenderer.invoke(IPC.SYSTEL_SYNC_CATALOG, storeId),

  onKretzSyncProgress: cb => {
    const listener = (_event: Electron.IpcRendererEvent, progress: KretzSyncProgress) => cb(progress)
    ipcRenderer.on(IPC.KRETZ_SYNC_PROGRESS, listener)
    return () => ipcRenderer.removeListener(IPC.KRETZ_SYNC_PROGRESS, listener)
  },

  // Preferencias de UI
  getUiSettings: () => ipcRenderer.invoke(IPC.GET_UI_SETTINGS),
  setUiSettings: (payload) => ipcRenderer.invoke(IPC.SET_UI_SETTINGS, payload),
  applyUserZoom: () => ipcRenderer.invoke(IPC.APPLY_USER_ZOOM),
}

contextBridge.exposeInMainWorld('hw', hw)
