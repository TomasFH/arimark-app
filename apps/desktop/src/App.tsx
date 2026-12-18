import { useEffect, useLayoutEffect, useState, useCallback, useRef } from 'react'
import { DevBanner } from './components/SandboxBanner'
import { NoInternetBanner, OfflineSessionBanner } from './components/OfflineSessionBanner'
import { useConnectionOnline } from './lib/useConnectionOnline'
import LoginScreen from './routes/LoginScreen'
import StorePickerScreen from './routes/StorePickerScreen'
import ActivationScreen from './routes/ActivationScreen'
import LicenseErrorScreen from './routes/LicenseErrorScreen'
import OpenShiftScreen from './routes/OpenShiftScreen'
import CashierScreen from './routes/CashierScreen'
import CloseShiftScreen from './routes/CloseShiftScreen'
import AdminScreen from './routes/AdminScreen'
import AdminHubScreen from './routes/AdminHubScreen'
import StaffScreen from './routes/StaffScreen'
import StoreManagementScreen from './routes/StoreManagementScreen'
import DebtsScreen from './routes/DebtsScreen'
import SpecialCustomersScreen from './routes/SpecialCustomersScreen'
import OrdersScreen from './routes/OrdersScreen'
import HistoryScreen from './routes/HistoryScreen'
import IngresosScreen from './routes/IngresosScreen'
import ProvidersScreen from './routes/ProvidersScreen'
import StockCountHistoryScreen from './routes/StockCountHistoryScreen'
import SummaryScreen from './routes/SummaryScreen'
import StoreTransfersScreen from './routes/StoreTransfersScreen'
import ScreenErrorBoundary from './components/ScreenErrorBoundary'
import { Button, Modal } from './components/ui'
import { AppToastHost } from './components/ui/AppToast'
import type { InitStatus, SessionInfo, ShiftInfo, StoreRow, SaleItemDraft, DepositPayment } from './types/hw-api'
import { historyStaysMounted, ingresosBackTarget, ingresosStaysMounted, providersStaysMounted, summaryStaysMounted } from './lib/ingresosReturn'
import { preferredStoreIdFrom, readLastStoreId, writeLastStoreId } from './lib/lastStore'
import { resetOrderCreateDraft } from './lib/orderCreateDraft'
import { resetOrderChargeDrafts } from './lib/orderChargeDraft'

const INACTIVITY_COUNTDOWN_SECONDS = 300 // 5 minutos

/** Wrapper que anima la entrada de cada pantalla con fade + slide sutil. */
function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="animate-page-enter flex flex-col flex-1 min-h-0 overflow-hidden">
      {children}
    </div>
  )
}

type AppState =
  | { screen: 'loading' }
  | { screen: 'license-error'; reason: InitStatus['licenseReason'] & string; message: string }
  | { screen: 'activation'; licenseKey: string }
  | { screen: 'login'; initStatus: InitStatus }
  | { screen: 'store-picker'; partialSession: Pick<SessionInfo, 'role' | 'userId' | 'expiresAt' | 'displayName' | 'offlineSession'>; stores: StoreRow[]; initStatus: InitStatus; intent?: 'cashier'; preferredStoreId?: string | null }
  | { screen: 'shift-required'; session: SessionInfo; initStatus: InitStatus }
  | { screen: 'cashier'; session: SessionInfo; shift: ShiftInfo; initStatus: InitStatus }
  | { screen: 'close-shift'; session: SessionInfo; initStatus: InitStatus }
  | { screen: 'admin-hub'; session: SessionInfo; initStatus: InitStatus }
  | { screen: 'admin'; session: SessionInfo; initStatus: InitStatus; fromCashier?: ShiftInfo; startInBulk?: boolean }
  | { screen: 'staff'; session: SessionInfo; initStatus: InitStatus }
  | { screen: 'store-management'; session: SessionInfo; initStatus: InitStatus }
  | { screen: 'debts'; session: SessionInfo; initStatus: InitStatus; fromCashier?: ShiftInfo; fromSummary?: boolean; initialStoreId?: string }
  | { screen: 'special-customers'; session: SessionInfo; initStatus: InitStatus; fromCashier?: ShiftInfo }
  | { screen: 'orders'; session: SessionInfo; initStatus: InitStatus; fromCashier?: ShiftInfo }
  | { screen: 'history'; session: SessionInfo; initStatus: InitStatus; fromCashier?: ShiftInfo; resumeAfterVisit?: boolean }
  | { screen: 'summary'; session: SessionInfo; initStatus: InitStatus }
  | { screen: 'ingresos'; session: SessionInfo; initStatus: InitStatus; fromCashier?: ShiftInfo; focusVisit?: { id: string; createdAt: string }; returnTo?: 'providers' | 'history' }
  | {
      screen: 'providers'
      session: SessionInfo
      initStatus: InitStatus
      fromCashier?: ShiftInfo
      /** La cuenta se abrió desde Mercadería: volver conserva esa pantalla. */
      returnTo?: 'ingresos'
      focusAccount?: { providerId: string; providerName: string; storeId?: string }
      ingresosReturnTo?: 'providers' | 'history'
      ingresosFocusVisit?: { id: string; createdAt: string }
    }
  | { screen: 'transfers'; session: SessionInfo; initStatus: InitStatus; fromCashier?: ShiftInfo }
  | { screen: 'stock-counts'; session: SessionInfo; initStatus: InitStatus }

export default function App() {
  const [state, setState] = useState<AppState>({ screen: 'loading' })
  const connectionOnline = useConnectionOnline()

  // El título de la ventana sale del nombre del negocio de config/business.json.
  const businessName = 'initStatus' in state ? state.initStatus.businessName : null
  useEffect(() => {
    if (businessName) document.title = businessName
  }, [businessName])
  const [showInactivityWarning, setShowInactivityWarning] = useState(false)
  const [showQuitConfirm, setShowQuitConfirm] = useState(false)
  const [inactivityCountdown, setInactivityCountdown] = useState(INACTIVITY_COUNTDOWN_SECONDS)
  const prevScreenRef = useRef(state.screen)
  const zoomPrevScreenRef = useRef(state.screen)
  /** Al salir del ingreso: la pantalla queda oculta mientras se pone el zoom de la usuaria. */
  const [zoomPending, setZoomPending] = useState(false)
  const [zoomRevealed, setZoomRevealed] = useState(false)
  const quitConfirmRef = useRef(false)
  quitConfirmRef.current = showQuitConfirm

  useEffect(() => {
    if (!window.hw?.onAppQuitRequested) return
    return window.hw.onAppQuitRequested(() => {
      if (quitConfirmRef.current) {
        void window.hw.confirmAppQuit()
        return
      }
      setShowQuitConfirm(true)
    })
  }, [])

  useEffect(() => {
    if (!showQuitConfirm) return
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Enter' || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      void window.hw.confirmAppQuit()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [showQuitConfirm])

  /** Carrito pendiente de inyección en el POS proveniente de un pedido */
  const [pendingOrderCart, setPendingOrderCart] = useState<{
    orderId: string
    customerName: string
    depositAmount: number
    depositPayments: DepositPayment[]
    items: SaleItemDraft[]
  } | null>(null)

  useLayoutEffect(() => {
    const prev = zoomPrevScreenRef.current
    zoomPrevScreenRef.current = state.screen
    if (prev !== 'login' || state.screen === 'login') return
    if (typeof window.hw?.applyUserZoom !== 'function') return
    setZoomRevealed(false)
    setZoomPending(true)
    void window.hw.applyUserZoom().finally(() => {
      setZoomPending(false)
      setZoomRevealed(true)
    })
  }, [state.screen])

  useEffect(() => {
    const prev = prevScreenRef.current
    prevScreenRef.current = state.screen
    const refreshScreens = new Set([
      'admin-hub', 'admin', 'staff', 'store-management', 'debts',
      'special-customers', 'orders', 'history', 'providers', 'stock-counts',
      'cashier',
    ])
    if ((refreshScreens.has(prev) || refreshScreens.has(state.screen)) && window.hw?.refreshRemoteData) {
      const sess = 'session' in state ? state.session : state.screen === 'store-picker' ? state.partialSession : null
      if (sess?.offlineSession) return
      void window.hw.refreshRemoteData()
    }
  }, [state.screen])

  useEffect(() => {
    if (!window.hw?.onOfflineSessionUpgraded || !window.hw.onOfflineSessionRevoked) return
    const unsubUp = window.hw.onOfflineSessionUpgraded(() => {
      setState(s => {
        if ('session' in s) return { ...s, session: { ...s.session, offlineSession: false } }
        if (s.screen === 'store-picker') {
          return { ...s, partialSession: { ...s.partialSession, offlineSession: false } }
        }
        return s
      })
    })
    const unsubRev = window.hw.onOfflineSessionRevoked(() => {
      setState(s => {
        const initStatus = 'initStatus' in s ? s.initStatus : null
        if (initStatus) return { screen: 'login', initStatus }
        return s
      })
    })
    return () => {
      unsubUp()
      unsubRev()
    }
  }, [])

  // Cuando la cajera navega a Fiados o Pedidos desde la caja,
  // CashierScreen permanece montado (oculto) para que el carrito no se pierda.
  // Aquí derivamos el state de cashier que corresponde al contexto actual.
  const bgCashierState: Extract<AppState, { screen: 'cashier' }> | null = (() => {
    if (state.screen === 'cashier') return state
    if (
      (state.screen === 'debts' || state.screen === 'special-customers' || state.screen === 'orders' || state.screen === 'admin') &&
      state.fromCashier
    ) {
      return {
        screen: 'cashier',
        session: state.session,
        shift: state.fromCashier,
        initStatus: state.initStatus,
      }
    }
    return null
  })()

  // Suscribirse al aviso de inactividad del main process.
  // Se activa solo cuando hay un turno abierto (pantalla 'cashier' o 'close-shift').
  useEffect(() => {
    const hasShift = state.screen === 'cashier' || state.screen === 'close-shift'
    if (!hasShift) return

    const unsub = window.hw.onShiftInactivityWarning(() => {
      setInactivityCountdown(INACTIVITY_COUNTDOWN_SECONDS)
      setShowInactivityWarning(true)
    })
    return unsub
  }, [state.screen])

  // Countdown de 5 minutos cuando el aviso está activo.
  useEffect(() => {
    if (!showInactivityWarning) return

    const interval = setInterval(() => {
      setInactivityCountdown(prev => {
        if (prev <= 1) {
          clearInterval(interval)
          void handleAutoClose()
          return 0
        }
        return prev - 1
      })
    }, 1_000)

    return () => clearInterval(interval)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showInactivityWarning])

  const handleAutoClose = useCallback(async () => {
    setShowInactivityWarning(false)
    await window.hw.closeShift({})
    await handleLogout()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  async function handleDismissInactivity() {
    setShowInactivityWarning(false)
    await window.hw.dismissInactivityWarning()
  }

  function handleGoToCloseShift() {
    setShowInactivityWarning(false)
    const session = 'session' in state ? state.session : null
    const initStatus = 'initStatus' in state ? state.initStatus : null
    if (session && initStatus) {
      setState({ screen: 'close-shift', session, initStatus })
    }
  }

  async function handleShiftClosed() {
    await handleLogout()
  }

  useEffect(() => {
    window.hw.getInitStatus().then(result => {
      if (!result.ok) {
        setState({ screen: 'license-error', reason: 'error', message: result.error ?? 'Error al inicializar la aplicación.' })
        return
      }

      const s = result.data
      if (!s.licenseValid) {
        setState({
          screen: 'license-error',
          reason: (s.licenseReason ?? 'error') as InitStatus['licenseReason'] & string,
          message: s.licenseMessage ?? 'Error de licencia.',
        })
        return
      }
      if (s.needsActivation) {
        setState({ screen: 'activation', licenseKey: s.licenseKey })
        return
      }
      setState({ screen: 'login', initStatus: s })
    }).catch(() => {
      setState({ screen: 'license-error', reason: 'error', message: 'No se pudo contactar al proceso principal. Reiniciar la aplicación.' })
    })
  }, [])

  async function loadPreferredStoreId(userId: string, availableStores: StoreRow[]): Promise<string | null> {
    return preferredStoreIdFrom(availableStores, readLastStoreId(userId))
  }

  async function handleLogin(email: string, password: string): Promise<void> {
    if (state.screen !== 'login') return
    const result = await window.hw.login({ email, password })
    if (!result.ok) throw new Error(result.error)

    const session = result.data

    // Admin: va directo al hub sin seleccionar local
    // (el selector de local aparece dentro de las secciones que lo necesiten)
    if (session.role === 'admin') {
      setState({ screen: 'admin-hub', session, initStatus: state.initStatus })
      return
    }

    // Cajera: verificar si tiene un turno abierto para reanudarla directamente
    // (evita mostrar el store picker cuando el turno ya está activo en algún local).
    const userShiftResult = await window.hw.getUserOpenShift()
    if (userShiftResult.ok && userShiftResult.data) {
      // Hay un turno sin cerrar — seleccionar ese local automáticamente y retomar.
      await handleSelectStore(session, userShiftResult.data.storeId, state.initStatus)
      return
    }

    // No hay turno abierto → flujo normal (selector de local o selección automática)
    const storesResult = await window.hw.getStores()
    const availableStores = storesResult.ok ? storesResult.data.filter(s => !s.archivedAt) : []

    if (availableStores.length === 1) {
      await handleSelectStore(session, availableStores[0]!.id, state.initStatus)
    } else {
      const preferredStoreId = await loadPreferredStoreId(session.userId, availableStores)
      setState({
        screen: 'store-picker',
        partialSession: session,
        stores: availableStores,
        initStatus: state.initStatus,
        preferredStoreId,
      })
    }
  }

  async function handleSelectStore(
    partialSession: Pick<SessionInfo, 'role' | 'userId' | 'expiresAt' | 'displayName' | 'offlineSession'>,
    storeId: string,
    initStatus: InitStatus,
    intent?: 'cashier',
  ): Promise<void> {
    const r = await window.hw.selectStore({ storeId })
    if (!r.ok) throw new Error(r.error)
    writeLastStoreId(partialSession.userId, storeId)

    const session: SessionInfo = {
      ...r.data,
      displayName: r.data.displayName?.trim() || partialSession.displayName?.trim() || undefined,
      offlineSession: r.data.offlineSession ?? partialSession.offlineSession,
    }
    // Si el admin llega sin intención de ir a la caja, vuelve al hub
    if (session.role === 'admin' && intent !== 'cashier') {
      setState({ screen: 'admin-hub', session, initStatus })
      return
    }
    const shiftResult = await window.hw.getActiveShift()
    if (shiftResult.ok && shiftResult.data) {
      setState({ screen: 'cashier', session, shift: shiftResult.data, initStatus })
    } else {
      setState({ screen: 'shift-required', session, initStatus })
    }
  }

  async function handleAdminGoToCashier(): Promise<void> {
    if (state.screen !== 'admin-hub') return

    const userShift = await window.hw.getUserOpenShift()
    if (userShift.ok && userShift.data) {
      await handleSelectStore(state.session, userShift.data.storeId, state.initStatus, 'cashier')
      return
    }

    const storesResult = await window.hw.getStores()
    const availableStores = storesResult.ok ? storesResult.data.filter(s => !s.archivedAt) : []

    if (availableStores.length <= 1) {
      // Un solo local (o ninguno): seleccionar automáticamente
      const storeId = availableStores[0]?.id ?? state.session.storeId ?? ''
      await handleSelectStore(state.session, storeId, state.initStatus, 'cashier')
    } else {
      const preferredStoreId = await loadPreferredStoreId(state.session.userId, availableStores)
      setState({
        screen: 'store-picker',
        partialSession: state.session,
        stores: availableStores,
        initStatus: state.initStatus,
        intent: 'cashier',
        preferredStoreId,
      })
    }
  }

  function handleAdminGoToPanel(): void {
    if (state.screen !== 'admin-hub') return
    setState({ screen: 'admin', session: state.session, initStatus: state.initStatus })
  }

  function handleGoToStaff(): void {
    if (state.screen !== 'admin-hub') return
    setState({ screen: 'staff', session: state.session, initStatus: state.initStatus })
  }

  function handleGoToStoreManagement(): void {
    if (state.screen !== 'admin-hub') return
    setState({ screen: 'store-management', session: state.session, initStatus: state.initStatus })
  }

  function handleGoToStockCounts(): void {
    if (state.screen !== 'admin-hub') return
    setState({ screen: 'stock-counts', session: state.session, initStatus: state.initStatus })
  }

  function handleReturnToAdminHub(): void {
    const session = 'session' in state ? state.session : null
    const initStatus = 'initStatus' in state ? state.initStatus : null
    if (session && initStatus && session.role === 'admin') {
      setState({ screen: 'admin-hub', session, initStatus })
    }
  }

  function handleReturnToPosFromCloseShift(): void {
    if (state.screen !== 'close-shift') return
    const session = state.session
    const initStatus = state.initStatus
    void window.hw.getActiveShift().then(r => {
      if (r.ok && r.data) {
        setState({ screen: 'cashier', session, shift: r.data, initStatus })
      } else {
        setState({ screen: 'shift-required', session, initStatus })
      }
    })
  }

  function handleRecoverFromScreenError(): void {
    if (state.screen === 'close-shift') {
      handleReturnToPosFromCloseShift()
      return
    }
    if (
      (state.screen === 'debts' || state.screen === 'special-customers' || state.screen === 'orders' || state.screen === 'admin')
      && 'fromCashier' in state
      && state.fromCashier
    ) {
      setState({
        screen: 'cashier',
        session: state.session,
        shift: state.fromCashier,
        initStatus: state.initStatus,
      })
      return
    }
    if (state.screen === 'cashier' || state.screen === 'shift-required') {
      void handleLogout()
      return
    }
    if ('session' in state && state.session.role === 'admin') {
      handleReturnToAdminHub()
    }
  }


  function handleActivated(): void {
    if (state.screen !== 'activation') return
    window.hw.getInitStatus().then(result => {
      if (result.ok) setState({ screen: 'login', initStatus: { ...result.data, needsActivation: false } })
    })
  }

  function handleShiftOpened(shift: ShiftInfo): void {
    if (state.screen !== 'shift-required') return
    setState({ screen: 'cashier', session: state.session, shift, initStatus: state.initStatus })
  }

  /** Permite a la cajera corregir la elección de local antes de abrir turno. */
  async function handleGoBackFromShiftRequired(): Promise<void> {
    if (state.screen !== 'shift-required') return
    const session = state.session
    const initStatus = state.initStatus

    const storesResult = await window.hw.getStores()
    const availableStores = storesResult.ok ? storesResult.data.filter(s => !s.archivedAt) : []

    if (availableStores.length > 1) {
      const preferredStoreId = await loadPreferredStoreId(session.userId, availableStores)
      setState({ screen: 'store-picker', partialSession: session, stores: availableStores, initStatus, preferredStoreId })
    } else {
      // Un solo local disponible: no tiene sentido volver al picker, ir al login
      await window.hw.logout({ role: session.role, storeId: session.storeId })
      resetOrderCreateDraft()
      resetOrderChargeDrafts()
      setState({ screen: 'login', initStatus })
    }
  }

  async function handleLogout(): Promise<void> {
    const session = 'session' in state ? state.session : null
    if (!session) return
    await window.hw.logout({ role: session.role, storeId: session.storeId })
    resetOrderCreateDraft()
    resetOrderChargeDrafts()
    const initStatus = 'initStatus' in state ? state.initStatus : null
    if (initStatus) setState({ screen: 'login', initStatus })
  }

  const offlineSessionShown = ('session' in state && state.session.offlineSession === true) ||
    (state.screen === 'store-picker' && state.partialSession.offlineSession === true)

  const countdownMinutes = Math.floor(inactivityCountdown / 60)
  const countdownSeconds = inactivityCountdown % 60
  const countdownDisplay = `${String(countdownMinutes).padStart(2, '0')}:${String(countdownSeconds).padStart(2, '0')}`

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <AppToastHost />
      <DevBanner />
      {offlineSessionShown && <OfflineSessionBanner />}
      {!connectionOnline && !offlineSessionShown && <NoInternetBanner />}

      <div
        className={`flex min-h-0 flex-1 flex-col overflow-hidden ${zoomPending ? 'invisible' : zoomRevealed ? 'animate-page-enter' : ''}`}
      >
      <ScreenErrorBoundary resetKey={state.screen} onReset={handleRecoverFromScreenError}>

      {state.screen === 'loading' && (
        <div className="flex flex-1 items-center justify-center bg-app animate-fade-in">
          <div className="text-center space-y-4">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-line border-t-accent" />
            <p className="text-muted text-sm">Iniciando…</p>
          </div>
        </div>
      )}

      {state.screen === 'license-error' && (
        <Page>
          <LicenseErrorScreen reason={state.reason} message={state.message} />
        </Page>
      )}

      {state.screen === 'activation' && (
        <Page>
          <ActivationScreen licenseKey={state.licenseKey} onActivated={handleActivated} />
        </Page>
      )}

      {state.screen === 'login' && (
        <Page>
          <LoginScreen
            businessName={state.initStatus.businessName}
            onLogin={handleLogin}
          />
        </Page>
      )}

      {state.screen === 'store-picker' && (
        <Page>
          <StorePickerScreen
            stores={state.stores}
            intent={state.intent}
            preferredStoreId={state.preferredStoreId}
            onSelect={async (storeId) => {
              await handleSelectStore(state.partialSession, storeId, state.initStatus, state.intent)
            }}
            onLogout={() => {
              if (state.intent === 'cashier') {
                const session = state.partialSession as SessionInfo
                setState({ screen: 'admin-hub', session, initStatus: state.initStatus })
              } else {
                setState({ screen: 'login', initStatus: state.initStatus })
              }
            }}
          />
        </Page>
      )}

      {state.screen === 'shift-required' && (
        <Page>
          <OpenShiftScreen
            onShiftOpened={handleShiftOpened}
            onCancel={
              state.session.role === 'admin'
                ? handleReturnToAdminHub
                : handleGoBackFromShiftRequired
            }
            cancelLabel={state.session.role === 'admin' ? '← Volver al hub' : '← Cambiar local'}
            storeId={state.session.storeId}
            userId={state.session.userId}
          />
        </Page>
      )}

      {/* CashierScreen permanece montado (oculto) para preservar el carrito */}
      {bgCashierState && (
        <div className={state.screen !== 'cashier' ? 'hidden' : 'contents'}>
          <CashierScreen
            session={bgCashierState.session}
            shift={bgCashierState.shift}
            isActive={state.screen === 'cashier'}
            onLogout={handleLogout}
            onCloseShift={handleGoToCloseShift}
            onReturnToHub={bgCashierState.session.role === 'admin' ? handleReturnToAdminHub : undefined}
            onViewDebts={() => setState({ screen: 'debts', session: bgCashierState.session, initStatus: bgCashierState.initStatus, fromCashier: bgCashierState.shift })}
            onViewOrders={() => setState({ screen: 'orders', session: bgCashierState.session, initStatus: bgCashierState.initStatus, fromCashier: bgCashierState.shift })}
            onViewTransfers={() => setState({ screen: 'transfers', session: bgCashierState.session, initStatus: bgCashierState.initStatus, fromCashier: bgCashierState.shift })}
            onViewMerch={() => setState({ screen: 'ingresos', session: bgCashierState.session, initStatus: bgCashierState.initStatus, fromCashier: bgCashierState.shift })}
            onViewHistory={() => setState({ screen: 'history', session: bgCashierState.session, initStatus: bgCashierState.initStatus, fromCashier: bgCashierState.shift })}
            onViewCatalog={() => setState({ screen: 'admin', session: bgCashierState.session, initStatus: bgCashierState.initStatus, fromCashier: bgCashierState.shift, startInBulk: true })}
            pendingOrderCart={pendingOrderCart}
            onOrderCartConsumed={() => setPendingOrderCart(null)}
          />
        </div>
      )}

      {state.screen === 'close-shift' && (
        <Page>
          <CloseShiftScreen
            onConfirmed={() => void handleShiftClosed()}
            onCancel={handleReturnToPosFromCloseShift}
          />
        </Page>
      )}

      {state.screen === 'admin-hub' && (
        <Page>
          <AdminHubScreen
            session={state.session}
            initStatus={state.initStatus}
            onGoToAdminPanel={handleAdminGoToPanel}
            onGoToCashier={() => void handleAdminGoToCashier()}
            onGoToStaff={handleGoToStaff}
            onGoToStoreManagement={handleGoToStoreManagement}
            onGoToDebts={() => setState({ screen: 'debts', session: state.session, initStatus: state.initStatus })}
            onGoToSpecialCustomers={() => setState({ screen: 'special-customers', session: state.session, initStatus: state.initStatus })}
            onGoToOrders={() => setState({ screen: 'orders', session: state.session, initStatus: state.initStatus })}
            onGoToHistory={() => setState({ screen: 'history', session: state.session, initStatus: state.initStatus })}
            onGoToSummary={() => setState({ screen: 'summary', session: state.session, initStatus: state.initStatus })}
            onGoToIngresos={() => setState({ screen: 'ingresos', session: state.session, initStatus: state.initStatus })}
            onGoToProviders={() => setState({ screen: 'providers', session: state.session, initStatus: state.initStatus })}
            onGoToTransfers={() => setState({ screen: 'transfers', session: state.session, initStatus: state.initStatus })}
            onGoToStockCounts={handleGoToStockCounts}
            onLogout={handleLogout}
          />
        </Page>
      )}

      {state.screen === 'admin' && (
        <Page>
          <AdminScreen
            session={state.session}
            startInBulk={state.startInBulk}
            onLogout={handleLogout}
            onReturnToHub={() => {
              if (state.fromCashier) {
                setState({ screen: 'cashier', session: state.session, shift: state.fromCashier, initStatus: state.initStatus })
              } else {
                handleReturnToAdminHub()
              }
            }}
          />
        </Page>
      )}

      {state.screen === 'staff' && (
        <Page>
          <StaffScreen onBack={handleReturnToAdminHub} isBoss={state.session.role === 'admin'} />
        </Page>
      )}

      {state.screen === 'store-management' && (
        <Page>
          <StoreManagementScreen onBack={handleReturnToAdminHub} />
        </Page>
      )}

      {state.screen === 'debts' && (
        <Page>
          <DebtsScreen
            isAdmin={state.session.role === 'admin'}
            initialStoreId={state.initialStoreId}
            onLogout={handleLogout}
            onBack={() => {
              if (state.fromSummary) {
                setState({ screen: 'summary', session: state.session, initStatus: state.initStatus })
              } else if (state.fromCashier) {
                setState({ screen: 'cashier', session: state.session, shift: state.fromCashier, initStatus: state.initStatus })
              } else {
                handleReturnToAdminHub()
              }
            }}
          />
        </Page>
      )}

      {state.screen === 'special-customers' && (
        <Page>
          <SpecialCustomersScreen
            isAdmin={state.session.role === 'admin'}
            onLogout={handleLogout}
            onBack={() => {
              if (state.fromCashier) {
                setState({ screen: 'cashier', session: state.session, shift: state.fromCashier, initStatus: state.initStatus })
              } else {
                handleReturnToAdminHub()
              }
            }}
          />
        </Page>
      )}

      {state.screen === 'orders' && (
        <Page>
          <OrdersScreen
            isAdmin={state.session.role === 'admin'}
            onLogout={handleLogout}
            currentShiftId={state.fromCashier?.id ?? null}
            sessionStoreId={state.session.storeId}
            onBack={() => {
              if (state.fromCashier) {
                setState({ screen: 'cashier', session: state.session, shift: state.fromCashier, initStatus: state.initStatus })
              } else {
                handleReturnToAdminHub()
              }
            }}
            onInjectOrderCart={state.fromCashier ? (cart) => {
              setPendingOrderCart(cart)
              setState({ screen: 'cashier', session: state.session, shift: state.fromCashier!, initStatus: state.initStatus })
            } : undefined}
          />
        </Page>
      )}

      {historyStaysMounted(state.screen, state.screen === 'ingresos' ? state.returnTo : undefined) && (state.screen === 'history' || state.screen === 'ingresos') && (
        <div className={state.screen === 'history' ? 'contents' : 'hidden'} aria-hidden={state.screen !== 'history'}>
          <Page>
            <HistoryScreen
              onBack={() => {
                if (state.screen !== 'history' && state.screen !== 'ingresos') return
                if (state.fromCashier) {
                  setState({ screen: 'cashier', session: state.session, shift: state.fromCashier, initStatus: state.initStatus })
                } else {
                  handleReturnToAdminHub()
                }
              }}
              onLogout={handleLogout}
              limitedToRecentWeeks={state.session.role === 'cashier'}
              resumeAfterVisit={state.screen === 'history' && state.resumeAfterVisit === true}
              initialStoreId={state.fromCashier?.storeId}
              onOpenVisit={visit => {
                if (state.screen !== 'history' && state.screen !== 'ingresos') return
                setState({
                  screen: 'ingresos',
                  session: state.session,
                  initStatus: state.initStatus,
                  focusVisit: visit,
                  returnTo: 'history',
                  fromCashier: state.fromCashier,
                })
              }}
            />
          </Page>
        </div>
      )}

      {summaryStaysMounted(state.screen, state.screen === 'debts' ? state.fromSummary : undefined) && (state.screen === 'summary' || state.screen === 'debts') && (
        <div className={state.screen === 'summary' ? 'contents' : 'hidden'} aria-hidden={state.screen !== 'summary'}>
          <Page>
            <SummaryScreen
              onBack={handleReturnToAdminHub}
              onLogout={handleLogout}
              onOpenDebts={storeId => setState({
                screen: 'debts',
                session: state.session,
                initStatus: state.initStatus,
                fromSummary: true,
                initialStoreId: storeId,
              })}
            />
          </Page>
        </div>
      )}

      {ingresosStaysMounted(state.screen, state.screen === 'providers' ? state.returnTo : undefined) && (state.screen === 'ingresos' || state.screen === 'providers') && (
        <div className={state.screen === 'ingresos' ? 'contents' : 'hidden'} aria-hidden={state.screen !== 'ingresos'}>
          <Page>
            <IngresosScreen
              canPriceMediaRes={state.session.role === 'admin'}
              initialStoreId={state.fromCashier?.storeId}
              focusVisit={state.screen === 'ingresos' ? state.focusVisit ?? null : state.ingresosFocusVisit ?? null}
              onLogout={handleLogout}
              onOpenAccount={account => {
                if (state.screen !== 'ingresos') return
                setState({
                  screen: 'providers',
                  session: state.session,
                  initStatus: state.initStatus,
                  fromCashier: state.fromCashier,
                  returnTo: 'ingresos',
                  focusAccount: account,
                  ingresosReturnTo: state.returnTo,
                  ingresosFocusVisit: state.focusVisit,
                })
              }}
              onBack={() => {
                if (state.screen !== 'ingresos') return
                const target = ingresosBackTarget({
                  returnTo: state.returnTo,
                  fromCashier: state.fromCashier != null,
                })
                if (target === 'history') {
                  setState({
                    screen: 'history',
                    session: state.session,
                    initStatus: state.initStatus,
                    fromCashier: state.fromCashier,
                    resumeAfterVisit: true,
                  })
                } else if (target === 'providers') {
                  setState({ screen: 'providers', session: state.session, initStatus: state.initStatus })
                } else if (target === 'cashier' && state.fromCashier) {
                  setState({ screen: 'cashier', session: state.session, shift: state.fromCashier, initStatus: state.initStatus })
                } else {
                  handleReturnToAdminHub()
                }
              }}
            />
          </Page>
        </div>
      )}

      {providersStaysMounted(state.screen, state.screen === 'ingresos' ? state.returnTo : undefined) && (state.screen === 'providers' || state.screen === 'ingresos') && (
        <div className={state.screen === 'providers' ? 'contents' : 'hidden'} aria-hidden={state.screen !== 'providers'}>
          <Page>
            <ProvidersScreen
              canManageDebt={state.session.role === 'admin'}
              sessionStoreId={state.session.storeId}
              onBack={() => {
                if (state.screen === 'providers' && state.returnTo === 'ingresos') {
                  setState({
                    screen: 'ingresos',
                    session: state.session,
                    initStatus: state.initStatus,
                    fromCashier: state.fromCashier,
                    returnTo: state.ingresosReturnTo,
                    focusVisit: state.ingresosFocusVisit,
                  })
                  return
                }
                handleReturnToAdminHub()
              }}
              onLogout={handleLogout}
              focusAccount={state.screen === 'providers' ? state.focusAccount ?? null : null}
              onOpenVisit={visit => {
                if (state.screen !== 'providers' && state.screen !== 'ingresos') return
                setState({
                  screen: 'ingresos',
                  session: state.session,
                  initStatus: state.initStatus,
                  fromCashier: state.fromCashier,
                  focusVisit: visit,
                  returnTo: 'providers',
                })
              }}
            />
          </Page>
        </div>
      )}

      {state.screen === 'transfers' && (
        <Page>
          <StoreTransfersScreen
            session={state.session}
            onLogout={handleLogout}
            onBack={() => {
              if (state.fromCashier) {
                setState({ screen: 'cashier', session: state.session, shift: state.fromCashier, initStatus: state.initStatus })
              } else {
                handleReturnToAdminHub()
              }
            }}
          />
        </Page>
      )}

      {state.screen === 'stock-counts' && (
        <Page>
          <StockCountHistoryScreen onBack={handleReturnToAdminHub} onLogout={handleLogout} />
        </Page>
      )}

      </ScreenErrorBoundary>
      </div>

      <Modal
        open={showQuitConfirm}
        onClose={() => setShowQuitConfirm(false)}
        size="sm"
        title="¿Cerrar la aplicación?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setShowQuitConfirm(false)}>Cancelar</Button>
            <Button onClick={() => { void window.hw.confirmAppQuit() }}>Cerrar</Button>
          </>
        }
      />

      <Modal
        open={showInactivityWarning}
        onClose={() => void handleDismissInactivity()}
        closeOnOverlay={false}
        closeOnEscape={false}
        size="sm"
        title="¿Seguís trabajando?"
        footer={
          <>
            <Button variant="secondary" className="mr-auto" onClick={handleGoToCloseShift}>
              Cerrar turno ahora
            </Button>
            <Button onClick={() => void handleDismissInactivity()}>Seguir trabajando</Button>
          </>
        }
      >
        <p className="text-sm text-muted">
          No hubo actividad en la caja por un tiempo. Si no respondés, el turno se cerrará
          automáticamente para proteger los registros.
        </p>
        <p className="mt-4 text-center text-3xl font-mono font-bold text-ink">{countdownDisplay}</p>
      </Modal>
    </div>
  )
}
