import { registerAppInfoHandler } from './appInfo.handler'
import { registerAppQuitHandlers } from './appQuit.handler'
import { registerCopyScreenImageHandler } from './copyScreenImage.handler'
import { registerHardwareStatusHandler } from './hardwareStatus.handler'
import { registerAuthHandlers } from './auth.handler'
import { registerHardwareConfigHandlers } from './hardwareConfig.handler'
import { registerKretzPortHandlers } from './kretzPort.handler'
import { registerInitStatusHandler } from './initStatus.handler'
import { registerShiftHandlers } from './shift.handler'
import { registerSaleHandlers } from './sale.handler'
import { registerExpenseHandlers } from './expense.handler'
import { registerCashDiscountHandlers } from './cashDiscount.handler'
import { registerCashMarginHandlers } from './cashMargin.handler'
import { registerCeboHandlers } from './cebo.handler'
import { registerMerchIntakeHandlers } from './merchIntake.handler'
import { registerMerchVisitCorrectionHandlers } from './merchVisitCorrection.handler'
import { registerShiftRevisionHandlers } from './shiftRevision.handler'
import { registerTalonControlHandlers } from './talonControl.handler'
import { registerPartialDeliveryHandlers } from './partialDelivery.handler'
import { registerInjectCorrectionHandlers } from './injectCorrection.handler'
import { registerStoreTransferHandlers } from './storeTransfer.handler'
import { registerKretzPluHandlers } from './kretzPlu.handler'
import { registerKretzSyncHandler } from './kretzSync.handler'
import { registerScaleSyncHandlers } from './scaleSync.handler'
import { registerProductsHandlers } from './products.handler'
import { registerPieceWeightHandlers } from './pieceWeight.handler'
import { registerCatalogAdminHandlers } from './catalogAdmin.handler'
import { registerCashiersHandlers } from './cashiers.handler'
import { registerCustomerHandlers } from './customers.handler'
import { registerDebtHandlers } from './debts.handler'
import { registerDebtPaymentVoidHandlers } from './debtPaymentVoid.handler'
import { registerSpecialCustomersHandlers } from './specialCustomers.handler'
import { registerOrderHandlers } from './orders.handler'
import { registerHistoryHandlers } from './history.handler'
import { registerSummaryHandlers } from './summary.handler'
import { registerStoresHandlers } from './stores.handler'
import { registerDevSeedHandlers } from './devSeed.handler'
import { registerDevShiftSampleHandler } from './devShiftSample'
import { registerDevCashStatusSampleHandler } from './devCashStatusSample'
import { registerSystelToolHandlers } from './systelTool.handler'
import { registerProvidersHandlers } from './providers.handler'
import { registerStoreConnectionHandlers } from './storeConnection.handler'
import { registerConnectionHandlers } from './connection.handler'
import { registerEmployeesHandlers } from './employees.handler'
import { registerAttendanceHandlers } from './attendance.handler'
import { registerValesHandlers } from './vales.handler'
import { registerSalaryHandlers } from './salary.handler'
import { registerSalaryVoidHandlers } from './salaryVoid.handler'
import { registerStockCountHandlers } from './stockCount.handler'
import { registerRefreshHandlers } from './refresh.handler'
import { registerUiSettingsHandlers } from './uiSettings.handler'
import type { HardwareManager } from '../hardware/hardwareManager'

export function registerAllHandlers(manager: HardwareManager): void {
  registerInitStatusHandler()
  registerAppInfoHandler()
  registerAppQuitHandlers()
  registerCopyScreenImageHandler()
  registerHardwareStatusHandler()
  registerAuthHandlers()
  registerHardwareConfigHandlers()
  registerKretzPortHandlers(manager)
  registerShiftHandlers()
  registerSaleHandlers()
  registerExpenseHandlers()
  registerCashDiscountHandlers()
  registerCashMarginHandlers()
  registerCeboHandlers()
  registerMerchIntakeHandlers()
  registerMerchVisitCorrectionHandlers()
  registerShiftRevisionHandlers()
  registerTalonControlHandlers()
  registerPartialDeliveryHandlers()
  registerInjectCorrectionHandlers()
  registerStoreTransferHandlers()
  registerKretzPluHandlers(manager)
  registerKretzSyncHandler(manager)
  registerScaleSyncHandlers({ manager })
  registerProductsHandlers()
  registerPieceWeightHandlers()
  registerCatalogAdminHandlers()
  registerCashiersHandlers()
  registerCustomerHandlers()
  registerDebtHandlers()
  registerDebtPaymentVoidHandlers()
  registerSpecialCustomersHandlers()
  registerOrderHandlers()
  registerHistoryHandlers()
  registerSummaryHandlers()
  registerStoresHandlers()
  registerProvidersHandlers()
  registerStoreConnectionHandlers()
  registerConnectionHandlers()
  registerEmployeesHandlers()
  registerAttendanceHandlers()
  registerValesHandlers()
  registerSalaryHandlers()
  registerSalaryVoidHandlers()
  registerStockCountHandlers()
  registerRefreshHandlers()
  registerUiSettingsHandlers()

  // Herramientas de desarrollo — nunca en producción.
  if ((process.env['APP_ENV'] ?? 'dev') !== 'production') {
    registerDevSeedHandlers()
    registerDevShiftSampleHandler()
    registerDevCashStatusSampleHandler()
    registerSystelToolHandlers()
  }
}
