/**
 * Pantalla de pedidos — cajera y admin.
 *
 * Cajera: ver lista, crear pedido, editar, cancelar, marcar listo/entregado.
 * Admin: igual + eliminación permanente.
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import NumericInput from '../components/NumericInput'
import { Button, Modal, ModalCloseButton, ModalLayer } from '../components/ui'
import OrderDetailPanel from '../components/OrderDetailPanel'
import { OrdersLaterCalendar, type LaterDay } from '../components/OrdersLaterCalendar'
import OrderListRow, { ORDER_ROW_GRID } from '../components/OrderListRow'
import { depositRefundVoids } from '../lib/depositRefund'
import { ORDER_READY_STATE_ENABLED, type OrderDayGroup, groupOrdersByDay, isOrderOverdue, neighborOrderId } from '../lib/orderDayGroups'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import DecimalInput from '../components/DecimalInput'
import OrderFormModal from '../components/OrderFormModal'
import { parseNumericInput, parseDecimalInput, formatIntegerWithDots } from '../lib/numericInput'
import { useBarcodeScanner } from '../lib/useBarcodeScanner'
import {
  CHARGE_LINE_FLASH_MS,
  chargeLinesFromBudget,
  chargeQtyMatchesTicket,
  listPriceIfDifferent,
  matchOrderTicket,
  repriceChargeLine,
  saleItemFromChargeLine,
  type OrderChargeLine,
  type OrderTicketProduct,
} from '../lib/orderTicketMatch'
import {
  clearOrderChargeDraft,
  loadOrderChargeDraft,
  saveOrderChargeDraft,
} from '../lib/orderChargeDraft'
import { addDaysYmd, formatARS, todayLocalYmd } from '../lib/datetime'
import HistoryStoreSelect from '../components/HistoryStoreSelect'
import {
  paymentsForOrder,
  seedOrderCreateDraft,
} from '../lib/orderCreateDraft'
import {
  formatKgQty,
  clockMinutes,
  storeHoursSourceFromRecord,
  floorTicketPesos,
  type StoreHoursSource,
} from '@carniceria/shared'
import { buildOrdersView } from '../lib/orderListView'
import { readScaleTicket } from '../lib/barcodeItem'
import type { OrderSortContext } from '../lib/orderListSort'
import type {
  OrderRow, OrderStatus, DepositPayment,
  StoreRow, SaleItemDraft,
} from '../types/hw-api'

function todayDateStr(): string {
  return todayLocalYmd()
}

function isToday(pickupDate: string): boolean {
  return pickupDate === todayDateStr()
}

function isTomorrow(pickupDate: string): boolean {
  return pickupDate === addDaysYmd(todayDateStr(), 1)
}

interface ListSection extends OrderDayGroup {
  /** Texto cuando la sección está vacía (solo en la vista por estado). */
  emptyText?: string
}

interface Props {
  isAdmin: boolean
  onBack: () => void
  /** ID del turno activo cuando se navega desde la caja; null si se viene desde admin hub */
  currentShiftId: string | null
  /** Local de la sesión (cajera o admin con local elegido). */
  sessionStoreId?: string
  /** Callback para inyectar el carrito del pedido en el POS (solo cuando hay turno activo) */
  onLogout?: () => void
  /** Mostrar «Listo / Pendiente». Por defecto, el interruptor interno (apagado). */
  showReadyState?: boolean
  onInjectOrderCart?: (cart: {
    orderId: string
    customerName: string
    depositAmount: number
    depositPayments: DepositPayment[]
    items: SaleItemDraft[]
  }) => void
}

// Modal de confirmación reutilizable
interface ConfirmModalProps {
  title: string
  message: React.ReactNode
  confirmLabel: string
  confirmClassName?: string
  onConfirm: () => void
  onCancel: () => void
}

function ConfirmModal({ title, message, confirmLabel, confirmClassName = 'bg-accent hover:bg-accent', onConfirm, onCancel }: ConfirmModalProps) {
  return (
    <ModalLayer onClose={onCancel} className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 animate-overlay-fade">
      <div className="bg-panel rounded-2xl border border-line w-full max-w-sm p-6 space-y-4 overflow-hidden animate-modal-enter">
        <div className="flex items-start gap-2 min-w-0">
          <h2 className="min-w-0 flex-1 text-base font-semibold text-ink break-words">{title}</h2>
          <ModalCloseButton onClick={onCancel} />
        </div>
        <div className="text-sm text-muted break-words">{message}</div>
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 py-2 rounded-xl border border-line text-ink hover:bg-hover transition-colors">
            Cancelar
          </button>
          <button onClick={onConfirm} className={`flex-1 rounded-xl py-2 font-semibold transition-colors ${confirmClassName}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </ModalLayer>
  )
}

export default function OrdersScreen({ isAdmin, onBack, currentShiftId, sessionStoreId, onLogout, onInjectOrderCart, showReadyState = ORDER_READY_STATE_ENABLED }: Props) {
  const [ordersList, setOrdersList] = useState<OrderRow[]>([])
  // Panel vacío hasta que se toca un pedido.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [showClosed, setShowClosed] = useState(false)

  // Filtro de local — solo visible cuando admin llega desde el hub (sin turno activo)
  const showStoreFilter = isAdmin && currentShiftId === null
  const [storeIdFilter, setStoreIdFilter] = useState<string>('all')
  const [availableStores, setAvailableStores] = useState<StoreRow[]>([])

  // ID del pedido recién creado — para scroll y highlight
  const [newOrderId, setNewOrderId] = useState<string | null>(null)

  const [showCreate, setShowCreate] = useState(false)
  const [editingOrder, setEditingOrder] = useState<OrderRow | null>(null)

  // Confirmaciones de estado y delete
  const [confirmStatus, setConfirmStatus] = useState<{ order: OrderRow; status: OrderStatus } | null>(null)
  const [confirmCancel, setConfirmCancel] = useState<OrderRow | null>(null)
  const [confirmHardDelete, setConfirmHardDelete] = useState<OrderRow | null>(null)
  const [refundOrder, setRefundOrder] = useState<OrderRow | null>(null)
  const [refundError, setRefundError] = useState<string | null>(null)
  const [refundBusy, setRefundBusy] = useState(false)
  const [cancelBusy, setCancelBusy] = useState(false)
  const cancelLockRef = useRef(false)
  const refundLockRef = useRef(false)

  // Modal de cobro mediante inyección en POS (nuevo flujo)
  const [chargeModalOrder, setChargeModalOrder] = useState<OrderRow | null>(null)
  const [chargeCartLines, setChargeCartLines] = useState<OrderChargeLine[]>([])
  const [chargeCatalog, setChargeCatalog] = useState<OrderTicketProduct[]>([])
  const [chargeError, setChargeError] = useState<string | null>(null)
  const [chargeNotice, setChargeNotice] = useState<string | null>(null)
  const [priceEditIndex, setPriceEditIndex] = useState<number | null>(null)
  const [priceDraft, setPriceDraft] = useState('')
  const [chargeFlash, setChargeFlash] = useState<{ index: number; generation: number } | null>(null)
  const [nowTick, setNowTick] = useState(() => Date.now())
  const chargeCatalogRef = useRef(chargeCatalog)
  const pendingNoticeRef = useRef<string | null | undefined>(undefined)
  const pendingFlashIndexRef = useRef<number | null | undefined>(undefined)
  const chargeFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chargeModalOrderRef = useRef<OrderRow | null>(null)
  const chargeCartLinesRef = useRef<OrderChargeLine[]>([])
  chargeCatalogRef.current = chargeCatalog
  chargeModalOrderRef.current = chargeModalOrder
  chargeCartLinesRef.current = chargeCartLines

  const loadOrders = useCallback(async () => {
    const r = await window.hw.listOrders(showStoreFilter ? { storeIdFilter } : undefined)
    if (r.ok) setOrdersList(r.data)
    else setError(r.error)
    setLoading(false)
  }, [showStoreFilter, storeIdFilter])

  useEffect(() => {
    setLoading(true)
    void loadOrders()
  }, [loadOrders])

  useEffect(() => {
    const hw = window.hw
    if (typeof hw.onOrderSyncUpdated !== 'function') return undefined
    return hw.onOrderSyncUpdated(() => {
      void loadOrders()
    })
  }, [loadOrders])

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  // Cargar locales (horarios de atención) siempre: hace falta para validar retiro.
  useEffect(() => {
    window.hw.getStores().then(r => {
      if (r.ok) setAvailableStores(r.data)
    })
  }, [])

  const hoursByStore = useMemo(() => {
    const map = new Map<string, StoreHoursSource>()
    for (const s of availableStores) {
      map.set(s.id, storeHoursSourceFromRecord(s))
    }
    return map
  }, [availableStores])

  const sortCtx: OrderSortContext = useMemo(() => ({
    todayYmd: todayDateStr(),
    nowMinutes: clockMinutes(new Date(nowTick)),
    hoursByStore,
  }), [hoursByStore, nowTick])

  const ordersView = useMemo(
    () => buildOrdersView(ordersList, search, showClosed, sortCtx),
    [ordersList, search, showClosed, sortCtx],
  )
  const todayYmd = sortCtx.todayYmd

  // Qué se ve en la lista: por día (lo normal), o por estado si está prendido «Listo / Pendiente».
  const sections: ListSection[] = useMemo(() => {
    if (ordersView.mode === 'search') {
      return [{ key: 'search', title: 'Resultados', date: '', late: false, items: ordersView.results }]
    }
    if (ordersView.mode === 'closed') {
      return [{ key: 'closed', title: 'Entregados y cancelados', date: '', late: false, items: ordersView.results }]
    }
    if (showReadyState) {
      return [
        { key: 'ready', title: 'Listos', date: '', late: false, items: ordersView.ready, emptyText: 'No hay pedidos listos.' },
        { key: 'pending', title: 'Pendientes', date: '', late: false, items: ordersView.pending, emptyText: 'No hay pedidos pendientes.' },
      ]
    }
    return groupOrdersByDay(ordersView.active, todayYmd)
  }, [ordersView, showReadyState, todayYmd])
  const dayStripVisible = ordersView.mode === 'grouped' && !showReadyState && sections.length > 0
  const visibleOrders = useMemo(() => sections.flatMap(section => section.items), [sections])
  const selectedOrder = useMemo(
    () => visibleOrders.find(o => o.id === selectedId) ?? null,
    [visibleOrders, selectedId],
  )
  // Resaltado de la fila de fechas: el día que está arriba de todo en la lista.
  // Al tocar un día queda ese hasta que se mueva la lista a mano.
  const [topDayKey, setTopDayKey] = useState<string | null>(null)
  const [pinnedDayKey, setPinnedDayKey] = useState<string | null>(null)
  const activeDayKey = pinnedDayKey ?? topDayKey
  // Arriba van solo los vencidos y los próximos 7 días; el resto, en «Más adelante».
  // Si arriba de la lista hay un día de más adelante, se resalta «Más adelante» con ese día.
  const lastNearYmd = addDaysYmd(todayYmd, 6)
  const isLaterKey = (key: string) => key !== 'late' && key > lastNearYmd
  const stripSections = dayStripVisible ? sections.filter(section => !isLaterKey(section.key)) : []
  const laterDays: LaterDay[] = dayStripVisible
    ? sections.filter(section => isLaterKey(section.key)).map(section => ({ ymd: section.key, count: section.items.length }))
    : []
  const listScrollRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const urgentTodayCount = useMemo(
    () => ordersList.filter(o => (o.status === 'pending' || o.status === 'ready') && isToday(o.pickupDate)).length,
    [ordersList]
  )
  const urgentTomorrowCount = useMemo(
    () => ordersList.filter(o => (o.status === 'pending' || o.status === 'ready') && isTomorrow(o.pickupDate)).length,
    [ordersList]
  )

  // Cuando se crea un pedido: queda elegido, se lleva a la vista y se resalta un rato.
  useEffect(() => {
    if (!newOrderId) return
    document.getElementById(`order-row-${newOrderId}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
    const timer = setTimeout(() => setNewOrderId(null), 2500)
    return () => clearTimeout(timer)
  // visibleOrders en deps para reintentar el scroll una vez que la lista se re-renderiza
  }, [newOrderId, visibleOrders])

  const defaultStoreId = (storeIdFilter && storeIdFilter !== 'all')
    ? storeIdFilter
    : (availableStores[0]?.id ?? sessionStoreId ?? '')
  const hoursStoreId = sessionStoreId || ordersList[0]?.storeId || availableStores[0]?.id || ''

  function openCreate() {
    seedOrderCreateDraft(defaultStoreId)
    setEditingOrder(null)
    setShowCreate(true)
  }

  function openEdit(order: OrderRow) {
    setShowCreate(false)
    setEditingOrder(order)
  }

  function closeOrderForm() {
    setShowCreate(false)
    setEditingOrder(null)
  }

  function handleOrderSaved(saved: OrderRow, savedMode: 'create' | 'edit') {
    if (savedMode === 'create') {
      setOrdersList(prev => [saved, ...prev])
      setSearch('')
      setShowClosed(false)
      setNewOrderId(saved.id)
      setSelectedId(saved.id)
    } else {
      setOrdersList(prev => prev.map(order => order.id === saved.id ? saved : order))
    }
    closeOrderForm()
  }

  function stopChargeFlash() {
    if (chargeFlashTimerRef.current != null) {
      clearTimeout(chargeFlashTimerRef.current)
      chargeFlashTimerRef.current = null
    }
    setChargeFlash(null)
  }

  function closeChargeModal() {
    const order = chargeModalOrderRef.current
    if (order) saveOrderChargeDraft(order.id, chargeCartLinesRef.current)
    chargeModalOrderRef.current = null
    stopChargeFlash()
    setChargeModalOrder(null)
    setPriceEditIndex(null)
    setPriceDraft('')
    setChargeNotice(null)
    setChargeError(null)
  }

  /** El cobro ya salió: ese borrador no tiene que volver. */
  function forgetChargeDraft(orderId: string) {
    clearOrderChargeDraft(orderId)
    chargeModalOrderRef.current = null
    stopChargeFlash()
    setChargeModalOrder(null)
    setPriceEditIndex(null)
    setPriceDraft('')
    setChargeNotice(null)
    setChargeError(null)
  }

  /** Abre el modal de cobro por POS: el borrador de ese pedido, o el presupuesto. */
  function openChargeModal(order: OrderRow) {
    stopChargeFlash()
    const draft = loadOrderChargeDraft(order.id)
    setChargeCartLines(draft ?? chargeLinesFromBudget(order.budgetItems))
    setChargeCatalog([])
    setPriceEditIndex(null)
    setPriceDraft('')
    setChargeModalOrder(order)
    setChargeError(null)
    setChargeNotice(null)
  }

  useEffect(() => {
    return () => {
      if (chargeFlashTimerRef.current != null) {
        clearTimeout(chargeFlashTimerRef.current)
        chargeFlashTimerRef.current = null
      }
      const order = chargeModalOrderRef.current
      if (!order) return
      saveOrderChargeDraft(order.id, chargeCartLinesRef.current)
    }
  }, [])

  useEffect(() => {
    if (!chargeModalOrder) return undefined
    let cancelled = false
    void window.hw.getProducts()
      .then(res => {
        if (cancelled) return
        if (res.ok) setChargeCatalog(res.data)
        else setChargeNotice(res.error ?? 'No se pudo leer la lista de precios.')
      })
      .catch((err: unknown) => {
        console.error('[OrdersScreen] getProducts falló', err)
        if (!cancelled) setChargeNotice('No se pudo leer la lista de precios.')
      })
    return () => {
      cancelled = true
    }
  }, [chargeModalOrder])

  const handleChargeScan = useCallback((digits: string) => {
    // Mismo lector que la caja y los vales: Kretz (20) y Systel (23 y 21). La suma Systel (22) no.
    const ticket = readScaleTicket(digits)
    if (!ticket || !Number.isFinite(ticket.pluNumber)) {
      setChargeNotice('Código inválido.')
      return
    }
    const scan = { pluNumber: ticket.pluNumber, totalPesos: floorTicketPesos(ticket.totalARS) }
    setChargeCartLines(prev => {
      const result = matchOrderTicket(prev, scan, chargeCatalogRef.current)
      pendingNoticeRef.current = result.notice
      pendingFlashIndexRef.current = result.touchedIndex
      return result.lines
    })
    setChargeError(null)
  }, [])

  useEffect(() => {
    const notice = pendingNoticeRef.current
    const flashIndex = pendingFlashIndexRef.current
    if (notice === undefined && flashIndex === undefined) return
    if (notice !== undefined) {
      setChargeNotice(notice)
      pendingNoticeRef.current = undefined
    }
    if (flashIndex === undefined) return
    pendingFlashIndexRef.current = undefined
    if (flashIndex == null) return
    if (chargeFlashTimerRef.current != null) clearTimeout(chargeFlashTimerRef.current)
    setChargeFlash(prev => ({ index: flashIndex, generation: (prev?.generation ?? 0) + 1 }))
    chargeFlashTimerRef.current = setTimeout(() => {
      chargeFlashTimerRef.current = null
      setChargeFlash(null)
    }, CHARGE_LINE_FLASH_MS)
  }, [chargeCartLines])

  useBarcodeScanner({
    onScan: handleChargeScan,
    disabled: chargeModalOrder == null,
  })

  function beginPriceEdit(idx: number) {
    const line = chargeCartLines[idx]
    if (!line) return
    const current = line.unitPrice > 0 ? Math.trunc(line.unitPrice) : 0
    setPriceEditIndex(idx)
    setPriceDraft(current > 0 ? formatIntegerWithDots(String(current)) : '')
  }

  function commitLinePrice(idx: number) {
    if (priceEditIndex !== idx) return
    const line = chargeCartLines[idx]
    setPriceEditIndex(null)
    if (!line) return
    const parsed = parseNumericInput(priceDraft)
    if (parsed == null || !Number.isInteger(parsed) || !(parsed > 0)) return
    const result = repriceChargeLine(line, parsed)
    setChargeCartLines(prev => prev.map((row, i) => i === idx ? result.line : row))
    setChargeNotice(result.notice)
  }

  function updateChargeQty(idx: number, qtyRaw: string) {
    setChargeCartLines(prev => prev.map((row, i) => (
      i === idx ? { ...row, qtyRaw } : row
    )))
  }

  /** El peso a mano suelta la etiqueta. El lector restaura el campo y no debe soltarla. */
  function releaseTicketIfQtyEdited(idx: number) {
    setChargeCartLines(prev => prev.map((row, i) => {
      if (i !== idx || row.ticketTotal == null || chargeQtyMatchesTicket(row)) return row
      return { ...row, ticketTotal: null }
    }))
  }

  /** Confirmar cobro: inyecta el carrito en el POS */
  function handleConfirmCharge() {
    if (!chargeModalOrder) return
    setChargeError(null)

    if (!onInjectOrderCart) {
      // Sin turno activo: solo se puede marcar entregado si la seña cubre todo (remaining=0)
      const deposit = chargeModalOrder.depositAmount
      if (deposit === 0 || chargeCartLines.length > 0) {
        setChargeError('Abrir un turno para cobrar con el POS.')
        return
      }
      // Seña cubre todo → CHARGE_ORDER con remaining=0
      void window.hw.chargeOrder({ orderId: chargeModalOrder.id, remaining: 0, payments: [] }).then(r => {
        if (!r.ok) { setChargeError(r.error ?? 'Error al marcar entregado.'); return }
        setOrdersList(prev => prev.map(o => o.id === r.data.id ? r.data : o))
        forgetChargeDraft(chargeModalOrder.id)
      })
      return
    }

    // Construir items del carrito para inyectar en el POS
    const checked = chargeCartLines.filter(line => line.checked)
    for (const line of checked) {
      if (!(line.unitPrice > 0)) {
        setChargeError(`Ingresá el precio de ${line.name}.`)
        return
      }
      if (line.ticketTotal != null && line.ticketTotal > 0) continue
      const typed = line.unit === 'kg'
        ? parseDecimalInput(line.qtyRaw)
        : parseNumericInput(line.qtyRaw)
      if ((typed === null || typed <= 0) && line.estimatedQty <= 0) {
        setChargeError(`Ingresá el peso de ${line.name}.`)
        return
      }
    }

    const items: SaleItemDraft[] = checked
      .map(saleItemFromChargeLine)
      .filter((item): item is SaleItemDraft => item != null && item.subtotal > 0)

    const depositPayments = paymentsForOrder(chargeModalOrder)
    const deposit = chargeModalOrder.depositAmount
    const orderId = chargeModalOrder.id
    const customerName = chargeModalOrder.customerName

    closeChargeModal()
    onInjectOrderCart({
      orderId,
      customerName,
      depositAmount: deposit,
      depositPayments,
      items,
    })
  }

  async function executeStatusChange(order: OrderRow, status: OrderStatus) {
    const r = await window.hw.updateOrderStatus({ id: order.id, status })
    if (r.ok) {
      setOrdersList(prev => prev.map(o => o.id === order.id ? r.data : o))
    }
    setConfirmStatus(null)
  }

  async function executeCancelOrder(order: OrderRow) {
    if (cancelLockRef.current) return
    cancelLockRef.current = true
    setCancelBusy(true)
    try {
      const r = await window.hw.deleteOrder({ id: order.id })
      if (r.ok) {
        setOrdersList(prev => prev.map(o => o.id === order.id ? { ...o, status: 'cancelled' as OrderStatus, updatedBy: null } : o))
        if (order.depositAmount > 0 && currentShiftId) {
          setRefundError(null)
          setRefundOrder(order)
        }
      }
      setConfirmCancel(null)
    } finally {
      cancelLockRef.current = false
      setCancelBusy(false)
    }
  }

  function dismissRefund() {
    if (refundLockRef.current) return
    setRefundOrder(null)
    setRefundError(null)
  }

  async function executeRefund(order: OrderRow) {
    if (refundLockRef.current) return
    refundLockRef.current = true
    setRefundBusy(true)
    setRefundError(null)
    try {
      const result = depositRefundVoids(order, currentShiftId)
        ? await window.hw.refundOrderDeposit({ id: order.id })
        : await window.hw.registerExpense({
          concept: 'Devolución de seña',
          amount: order.depositAmount,
          notes: `Seña devuelta al cliente: ${order.customerName}`,
        })
      if (!result.ok) {
        console.error('[cancel-order] No se pudo registrar la devolución como gasto', result.error)
        setRefundError(result.error)
        return
      }
      setRefundOrder(null)
      setRefundError(null)
    } catch (err) {
      console.error('[cancel-order] No se pudo registrar la devolución como gasto', err)
      const message = err instanceof Error && err.message.trim()
        ? err.message
        : 'No se pudo registrar la devolución de la seña.'
      setRefundError(message)
    } finally {
      refundLockRef.current = false
      setRefundBusy(false)
    }
  }

  async function executeHardDelete(order: OrderRow) {
    const r = await window.hw.hardDeleteOrder({ id: order.id })
    if (r.ok) {
      setOrdersList(prev => prev.filter(o => o.id !== order.id))
    }
    setConfirmHardDelete(null)
  }

  /** Lleva el renglón a la vista sin taparlo con los encabezados fijos. */
  function revealRow(orderId: string) {
    const box = listScrollRef.current
    const row = document.getElementById(`order-row-${orderId}`)
    if (!box || !row) return
    const head = box.querySelector<HTMLElement>('[data-list-head]')?.offsetHeight ?? 0
    const day = box.querySelector<HTMLElement>('[data-day-head]')?.offsetHeight ?? 0
    const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
    if (top - head - day < box.scrollTop) {
      box.scrollTop = top - head - day
      setPinnedDayKey(null)
    } else if (top + row.offsetHeight + 12 > box.scrollTop + box.clientHeight) {
      box.scrollTop = top + row.offsetHeight + 12 - box.clientHeight
      setPinnedDayKey(null)
    }
  }

  /** El día cuyo título está pegado arriba de la lista. */
  function readTopDay(): string | null {
    const box = listScrollRef.current
    if (!box) return null
    const head = box.querySelector<HTMLElement>('[data-list-head]')?.offsetHeight ?? 0
    const limit = box.getBoundingClientRect().top + head + 1
    let found: string | null = null
    for (const rows of box.querySelectorAll<HTMLElement>('[data-day-rows]')) {
      const block = rows.parentElement ?? rows
      if (found !== null && block.getBoundingClientRect().top > limit) break
      found = rows.dataset['dayRows'] ?? null
    }
    return found
  }

  function jumpToDay(key: string, behavior: ScrollBehavior = 'smooth') {
    const box = listScrollRef.current
    const list = box?.querySelector<HTMLElement>(`[data-day-rows="${key}"]`)
    if (!box || !list) return
    const head = box.querySelector<HTMLElement>('[data-list-head]')?.offsetHeight ?? 0
    const dayHead = list.previousElementSibling instanceof HTMLElement ? list.previousElementSibling.offsetHeight : 0
    const top = list.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop
    box.scrollTo?.({ top: top - head - dayHead, behavior })
    // Queda resaltado el día tocado, aunque la lista termine antes de llevarlo arriba,
    // hasta que se mueva la lista a mano.
    setPinnedDayKey(key)
  }

  // Si cambian los pedidos, se vuelve a mirar qué día quedó arriba.
  useEffect(() => {
    if (!dayStripVisible) return
    setTopDayKey(readTopDay())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sections, dayStripVisible])

  // El botón resaltado siempre a la vista en la fila de fechas.
  useEffect(() => {
    if (!activeDayKey) return
    document.querySelector(`[data-day-chip="${activeDayKey}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [activeDayKey])

  // Al abrir «Por retirar», la lista arranca en Hoy (o el próximo día); los vencidos quedan arriba.
  const openedOnDayRef = useRef(false)
  const firstUpcomingKey = dayStripVisible ? sections.find(section => !section.late)?.key ?? null : null
  useEffect(() => {
    if (!dayStripVisible || loading) {
      openedOnDayRef.current = false
      return
    }
    if (openedOnDayRef.current || !firstUpcomingKey) return
    openedOnDayRef.current = true
    jumpToDay(firstUpcomingKey, 'auto')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dayStripVisible, loading, firstUpcomingKey])

  // Teclado: ↑ ↓ cambian de pedido y Enter abre «Cobrar» del elegido.
  // Se lee todo desde una referencia para registrar el oyente una sola vez.
  const keyStateRef = useRef({
    modalOpen: false,
    visibleIds: [] as string[],
    selectedId: null as string | null,
    selectedOrder: null as OrderRow | null,
  })
  keyStateRef.current = {
    modalOpen: showCreate || editingOrder != null || chargeModalOrder != null || confirmStatus != null
      || confirmCancel != null || confirmHardDelete != null || refundOrder != null,
    visibleIds: visibleOrders.map(o => o.id),
    selectedId: selectedOrder?.id ?? null,
    selectedOrder,
  }
  const openChargeRef = useRef(openChargeModal)
  openChargeRef.current = openChargeModal

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      const state = keyStateRef.current
      if (state.modalOpen) return
      if (document.querySelector('[role="menu"], [role="dialog"]')) return
      const target = event.target instanceof HTMLElement ? event.target : null
      const tag = target?.tagName ?? ''

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        // En el buscador las flechas sirven para recorrer los resultados; en otros campos, no.
        const inOtherField = target != null && target !== searchInputRef.current
          && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable)
        if (inOtherField || tag === 'TEXTAREA' || tag === 'SELECT') return
        const nextId = neighborOrderId(state.visibleIds, state.selectedId, event.key === 'ArrowDown' ? 1 : -1)
        if (nextId == null) return
        event.preventDefault()
        setSelectedId(nextId)
        revealRow(nextId)
        return
      }

      if (event.key === 'Enter') {
        // Enter en un campo o en un botón hace lo suyo; acá solo cuenta con el foco suelto.
        if (event.repeat) return
        if (target != null && (
          tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A'
          || target.isContentEditable || target.closest('[role="menuitem"], [role="tab"]')
        )) return
        const order = state.selectedOrder
        if (!order || (order.status !== 'pending' && order.status !== 'ready')) return
        event.preventDefault()
        openChargeRef.current(order)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  function renderRow(order: OrderRow) {
    return (
      <OrderListRow
        key={order.id}
        order={order}
        selected={order.id === selectedOrder?.id}
        late={isOrderOverdue(order, todayYmd)}
        isNew={order.id === newOrderId}
        showReadyState={showReadyState}
        hours={hoursByStore.get(order.storeId) ?? null}
        onSelect={() => setSelectedId(order.id)}
      />
    )
  }

  const listLoaded = !loading && !error
  const nothingToShow = listLoaded && visibleOrders.length === 0 && (showReadyState ? ordersView.mode !== 'grouped' : true)
  const emptyText = ordersView.mode === 'search'
    ? 'Ningún pedido coincide.'
    : ordersView.mode === 'closed'
      ? 'No hay entregados ni cancelados.'
      : 'No hay pedidos por retirar.'

  return (
    <div className="flex flex-col flex-1 h-full bg-app text-ink overflow-hidden">
      <AdminSectionHeader
        title="Pedidos"
        subtitle={
          [urgentTodayCount > 0 ? `${urgentTodayCount} para hoy` : '', urgentTomorrowCount > 0 ? `${urgentTomorrowCount} para mañana` : '']
            .filter(Boolean)
            .join(' · ') || undefined
        }
        onBack={onBack}
        onLogout={onLogout}
        actions={
          <>
            {showStoreFilter && availableStores.length > 0 && (
              <div className="w-52 shrink-0">
                <HistoryStoreSelect
                  stores={availableStores}
                  value={storeIdFilter}
                  onChange={v => setStoreIdFilter(v)}
                />
              </div>
            )}
            <Button size="sm" onClick={openCreate}>+ Nuevo pedido</Button>
          </>
        }
      />

      <div className="flex shrink-0 items-center gap-3 px-6 pt-4">
        <input
          ref={searchInputRef}
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Buscar cliente, teléfono o producto"
          className="h-[38px] min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
        />
        <div className="inline-flex shrink-0 rounded-lg border border-line-accent bg-accent-soft p-1" role="tablist" aria-label="Qué pedidos ver">
          <button
            type="button"
            role="tab"
            aria-selected={!showClosed}
            onClick={() => setShowClosed(false)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              !showClosed ? 'bg-accent text-accent-fg shadow-[0_1px_2px_rgba(28,28,30,0.18)]' : 'text-ink hover:bg-panel'
            }`}
          >
            Por retirar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={showClosed}
            onClick={() => setShowClosed(true)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              showClosed ? 'bg-accent text-accent-fg shadow-[0_1px_2px_rgba(28,28,30,0.18)]' : 'text-ink hover:bg-panel'
            }`}
          >
            Entregados y cancelados
          </button>
        </div>
      </div>

      {dayStripVisible && (
        <div className="flex shrink-0 items-start gap-2 px-6 pt-3.5">
        <div
          className="flex min-w-0 flex-1 gap-2 overflow-x-auto"
          aria-label="Saltar a un día"
          onWheel={event => {
            // La rueda común mueve las fechas de costado.
            if (event.deltaX !== 0 || event.shiftKey) return
            event.currentTarget.scrollLeft += event.deltaY
          }}
        >
          {stripSections.map(section => (
            <button
              key={section.key}
              type="button"
              data-day-chip={section.key}
              aria-pressed={section.key === activeDayKey}
              onClick={() => jumpToDay(section.key)}
              className={`flex min-w-24 shrink-0 flex-col items-start gap-px rounded-[10px] border px-3 py-[7px] text-left ${
                section.key === activeDayKey ? 'border-accent bg-accent-soft' : 'border-line bg-panel hover:bg-hover'
              }`}
            >
              <b className={`text-sm font-[650] ${section.late ? 'text-danger-ink' : 'text-ink'}`}>{section.title}</b>
              <span className="text-2xs tabular-nums text-muted">
                {section.items.length} pedido{section.items.length === 1 ? '' : 's'}
              </span>
            </button>
          ))}
        </div>
        {laterDays.length > 0 && (
          <OrdersLaterCalendar
            days={laterDays}
            activeYmd={activeDayKey && isLaterKey(activeDayKey) ? activeDayKey : null}
            onPick={ymd => jumpToDay(ymd)}
          />
        )}
        </div>
      )}

      <div className="mt-3.5 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_min(calc(22.5rem*var(--letter)),38%)] grid-rows-[minmax(0,1fr)] border-t border-line">
        <div
          ref={listScrollRef}
          className="relative min-h-0 overflow-y-auto"
          role="listbox"
          aria-label="Pedidos"
          onScroll={() => { if (dayStripVisible) setTopDayKey(readTopDay()) }}
          onWheel={() => setPinnedDayKey(null)}
          onPointerDown={event => {
            // Barra de desplazamiento o clic central: se mueve a mano. Tocar un pedido no cuenta.
            if (event.target === event.currentTarget || event.button === 1) setPinnedDayKey(null)
          }}
        >
          {loading && <p className="animate-pulse py-8 text-center text-sm text-muted">Cargando pedidos…</p>}
          {error && <p className="py-8 text-center text-sm text-danger-ink">{error}</p>}
          {listLoaded && (
            <>
              <div
                data-list-head
                className={`${ORDER_ROW_GRID} sticky top-0 z-[3] h-[34px] border-b border-line bg-app pl-[25px] pr-5 text-2xs font-semibold uppercase tracking-[0.04em] text-muted`}
              >
                <span>Retiro</span><span>Cliente</span><span>Productos</span><span className="text-right">Total</span>
              </div>
              {nothingToShow && <p className="px-6 py-8 text-center text-sm text-muted">{emptyText}</p>}
              {sections.map(section => (
                <div key={section.key}>
                  <div data-day-head className="sticky top-[34px] z-[2] flex items-baseline gap-2 bg-app px-5 pb-1.5 pt-3.5">
                    <b className={`text-sm font-[650] ${section.late ? 'text-danger-ink' : 'text-ink'}`}>{section.title}</b>
                    {section.date && <span className="text-xs text-muted">{section.date}</span>}
                    {(section.key === 'search' || section.key === 'closed' || section.key === 'ready' || section.key === 'pending') && (
                      <span className="text-xs tabular-nums text-muted">({section.items.length})</span>
                    )}
                  </div>
                  {section.items.length === 0 ? (
                    section.emptyText ? <p data-day-rows={section.key} className="px-5 text-xs text-subtle">{section.emptyText}</p> : null
                  ) : (
                    <div data-day-rows={section.key} className="mx-3 overflow-hidden rounded-[10px] border border-line bg-panel">
                      {section.items.map(renderRow)}
                    </div>
                  )}
                </div>
              ))}
              <div className="h-5" />
            </>
          )}
        </div>
        <OrderDetailPanel
          order={selectedOrder}
          isAdmin={isAdmin}
          showReadyState={showReadyState}
          hours={selectedOrder ? hoursByStore.get(selectedOrder.storeId) ?? null : null}
          sortCtx={sortCtx}
          onRequestStatusChange={(o, status) => setConfirmStatus({ order: o, status })}
          onCharge={openChargeModal}
          onEdit={selectedOrder?.status === 'pending' ? () => openEdit(selectedOrder) : undefined}
          onCancel={selectedOrder && selectedOrder.status !== 'delivered' ? () => setConfirmCancel(selectedOrder) : undefined}
          onHardDelete={isAdmin && selectedOrder?.status === 'cancelled' ? () => setConfirmHardDelete(selectedOrder) : undefined}
        />
      </div>

      {(showCreate || editingOrder) && (
        <OrderFormModal
          key={editingOrder?.id ?? 'create'}
          open
          mode={editingOrder ? 'edit' : 'create'}
          editingOrder={editingOrder}
          onClose={closeOrderForm}
          onSaved={handleOrderSaved}
          showStoreFilter={showStoreFilter}
          hoursStoreId={hoursStoreId}
          defaultStoreId={defaultStoreId}
          stores={availableStores}
        />
      )}

      {/* Cobro de pedido (resto − seña) */}
      {/* Modal de cobro por POS (nuevo flujo) */}
      {chargeModalOrder && (
        <ModalLayer onClose={closeChargeModal} className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-overlay-fade">
          <div className="w-full sm:max-w-lg bg-panel rounded-t-2xl sm:rounded-2xl border border-line max-h-[92vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-line flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0 flex-1">
                <h2 className="text-sm font-bold text-ink">Cobrar pedido</h2>
                <p className="text-xs text-muted truncate" title={chargeModalOrder.customerName}>
                  {chargeModalOrder.customerName}
                  {chargeModalOrder.depositAmount > 0 && (
                    <> · Seña: <span className="text-pay-debit font-medium">{formatARS(chargeModalOrder.depositAmount)}</span></>
                  )}
                </p>
              </div>
              <ModalCloseButton onClick={closeChargeModal} />
            </div>
            <div className="px-5 py-4 space-y-3">
              {chargeCartLines.length > 0 ? (
                <>
                  <p className="text-xs text-muted">Ingresá el peso a mano o escaneá cada etiqueta. Una etiqueta completa una línea. Podés quitar productos antes de cobrar.</p>
                  <div className="space-y-2">
                    {chargeCartLines.map((line, idx) => {
                      const listPrice = listPriceIfDifferent(line, chargeCatalog)
                      const priceLabel = `${formatARS(line.unitPrice)} / ${line.unit === 'kg' ? 'kg' : 'u'}`
                      return (
                        <div key={idx} data-charge-line={idx} className="relative rounded-lg bg-hover px-3 py-2">
                          {chargeFlash?.index === idx && (
                            <span
                              key={chargeFlash.generation}
                              data-charge-flash=""
                              aria-hidden
                              className="pointer-events-none absolute inset-0 z-0 animate-charge-scan rounded-lg"
                              style={{ animationDuration: `${CHARGE_LINE_FLASH_MS}ms` }}
                            />
                          )}
                          <div className="relative z-[1] space-y-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={line.checked}
                              onChange={e => setChargeCartLines(prev => prev.map((l, i) => i === idx ? { ...l, checked: e.target.checked } : l))}
                              className="shrink-0 accent-accent"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 min-w-0">
                                <p className="min-w-0 flex-1 truncate text-xs text-ink" title={line.name}>{line.name}</p>
                                {line.extra && (
                                  <span className="shrink-0 text-2xs font-semibold text-warning">Extra</span>
                                )}
                              </div>
                              {line.orderedName ? (
                                <p className="truncate text-2xs text-muted" title={`Pedido: ${line.orderedName}`}>
                                  Pedido: {line.orderedName}
                                </p>
                              ) : null}
                              <p className="truncate text-2xs text-muted" title={priceLabel}>
                                {priceLabel}
                                {line.requestedUnits != null && line.requestedUnits > 0 && (
                                  <> · {line.requestedUnits} u</>
                                )}
                                {line.estimatedQty > 0 && line.unit === 'kg' && (
                                  <> · est. {formatKgQty(line.estimatedQty)}</>
                                )}
                                {line.ticketTotal != null && line.ticketTotal > 0 && (
                                  <> · ticket {formatARS(line.ticketTotal)}</>
                                )}
                              </p>
                            </div>
                            <div className="shrink-0 w-24">
                              {line.unit === 'kg' ? (
                                <DecimalInput
                                  value={line.qtyRaw}
                                  onChange={v => updateChargeQty(idx, v)}
                                  onBlur={() => releaseTicketIfQtyEdited(idx)}
                                  placeholder={line.estimatedQty > 0 ? formatKgQty(line.estimatedQty).replace(' kg', '') : ''}
                                  maxDecimals={3}
                                  weightMode
                                  aria-label={`Peso de ${line.name}`}
                                  className="w-full bg-panel border border-line-strong rounded px-2 py-1 text-xs text-ink text-right"
                                />
                              ) : (
                                <NumericInput
                                  value={line.qtyRaw}
                                  onChange={v => updateChargeQty(idx, v)}
                                  onBlur={() => releaseTicketIfQtyEdited(idx)}
                                  placeholder={String(Math.round(line.estimatedQty))}
                                  aria-label={`Cantidad de ${line.name}`}
                                  className="w-full bg-panel border border-line-strong rounded px-2 py-1 text-xs text-ink text-right"
                                />
                              )}
                            </div>
                            <span className="text-2xs text-muted shrink-0">{line.unit === 'kg' ? 'kg' : 'u'}</span>
                          </div>
                          {listPrice != null && (
                            <p className="text-2xs text-warning">
                              La lista de hoy es {formatARS(listPrice)}. El precio de la línea no cambió.
                            </p>
                          )}
                          {priceEditIndex === idx ? (
                            <div className="flex items-center gap-2 min-w-0">
                              <NumericInput
                                value={priceDraft}
                                onChange={setPriceDraft}
                                aria-label={`Precio de ${line.name}`}
                                onBlur={() => commitLinePrice(idx)}
                                onKeyDown={e => {
                                  if (e.key !== 'Enter') return
                                  e.preventDefault()
                                  e.stopPropagation()
                                  commitLinePrice(idx)
                                }}
                                className="w-28 shrink-0 bg-panel border border-line-strong rounded px-2 py-1 text-xs text-ink text-right"
                              />
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => beginPriceEdit(idx)}
                              className="text-2xs font-semibold text-muted hover:text-ink"
                            >
                              Cambiar precio
                            </button>
                          )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </>
              ) : (
                <p className="text-xs text-muted">
                  Este pedido no tiene presupuesto cargado. Podés ir al POS y agregar los productos manualmente.
                  {!onInjectOrderCart && chargeModalOrder.depositAmount > 0 && (
                    <> La seña cubre el total — se marcará como entregado sin nueva venta.</>
                  )}
                </p>
              )}

              {chargeNotice && <p className="break-words text-xs text-warning">{chargeNotice}</p>}
              {chargeError && <p className="text-xs text-danger">{chargeError}</p>}

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeChargeModal}
                  className="flex-1 py-2 rounded-xl border border-line text-ink text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmCharge}
                  className="flex-1 py-2 rounded-xl bg-accent hover:bg-accent text-ink text-sm font-semibold"
                >
                  {onInjectOrderCart ? 'Confirmar' : 'Marcar entregado'}
                </button>
              </div>
            </div>
          </div>
        </ModalLayer>
      )}

      {/* Modales de confirmación de estado */}
      {confirmStatus && (
        <ConfirmModal
          title={`¿${confirmStatus.status === 'ready' ? 'Marcar como listo' : confirmStatus.status === 'delivered' ? 'Marcar como entregado' : 'Revertir a pendiente'}?`}
          message={
            <>
              Pedido de <strong className="text-ink break-all">{confirmStatus.order.customerName}</strong>.
              {' '}Esta acción quedará registrada con tu usuario.
            </>
          }
          confirmLabel={confirmStatus.status === 'ready' ? 'Sí, marcar listo' : confirmStatus.status === 'delivered' ? 'Sí, marcar entregado' : 'Sí, revertir'}
          confirmClassName="bg-accent text-accent-fg hover:bg-accent"
          onConfirm={() => void executeStatusChange(confirmStatus.order, confirmStatus.status)}
          onCancel={() => setConfirmStatus(null)}
        />
      )}

      {confirmCancel && (
        <Modal
          open
          onClose={() => { if (!cancelBusy) setConfirmCancel(null) }}
          title="¿Cancelar pedido?"
          size="sm"
          closeOnEscape={!cancelBusy}
          closeOnOverlay={!cancelBusy}
          footer={(
            <>
              <Button variant="secondary" onClick={() => setConfirmCancel(null)} disabled={cancelBusy}>
                Cancelar
              </Button>
              <Button variant="danger" loading={cancelBusy} onClick={() => void executeCancelOrder(confirmCancel)}>
                Sí, cancelar pedido
              </Button>
            </>
          )}
        >
          <p className="min-w-0 text-sm text-muted">
            El pedido de{' '}
            <strong
              className="inline-block max-w-full min-w-0 truncate align-bottom font-medium text-ink"
              title={confirmCancel.customerName}
            >
              {confirmCancel.customerName}
            </strong>
            {' '}pasa a cancelado. Esta acción queda registrada con tu usuario.
          </p>
          {confirmCancel.depositAmount > 0 && (
            <p className="mt-3 text-sm text-ink">
              Este pedido tenía una seña de{' '}
              <span className="font-semibold tabular-nums">{formatARS(confirmCancel.depositAmount)}</span>.
            </p>
          )}
          {confirmCancel.depositAmount > 0 && !currentShiftId && (
            <p className="mt-3 text-sm text-ink">
              No hay turno activo. Si se devuelve la seña, recordá registrarla manualmente como gasto en el próximo turno (categoría: Devolución de seña).
            </p>
          )}
        </Modal>
      )}

      {refundOrder && (
        <Modal
          open
          onClose={dismissRefund}
          title="¿Devolver la seña?"
          size="sm"
          footer={(
            <>
              <Button
                variant="ghost"
                type="button"
                loading={refundBusy}
                onClick={() => void executeRefund(refundOrder)}
              >
                Devolver la seña
              </Button>
              <Button variant="secondary" type="button" onClick={dismissRefund} disabled={refundBusy}>
                No devolver
              </Button>
            </>
          )}
        >
          <div className="flex min-w-0 items-baseline justify-between gap-3">
            <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={refundOrder.customerName}>
              {refundOrder.customerName}
            </p>
            <p className="shrink-0 text-sm font-semibold tabular-nums text-ink">{formatARS(refundOrder.depositAmount)}</p>
          </div>
          <p className="mt-3 text-sm text-muted">
            {depositRefundVoids(refundOrder, currentShiftId)
              ? 'Entró en este turno: queda anulada y sale de la caja.'
              : 'Se anota como gasto de este turno, por el total de la seña.'}
          </p>
          {refundError && (
            <div className="mt-3 space-y-1" role="alert">
              <p className="text-sm font-medium text-danger">{refundError}</p>
              <p className="text-sm text-ink">El pedido quedó cancelado.</p>
            </div>
          )}
        </Modal>
      )}

      {/* Modal de eliminación permanente (solo admin) */}
      {confirmHardDelete && (
        <ConfirmModal
          title="¿Eliminar este pedido cancelado?"
          message={
            <>
              Se eliminará el registro completo del pedido de{' '}
              <strong className="text-ink break-all">{confirmHardDelete.customerName}</strong>.
              Esta acción <strong>no se puede deshacer</strong>.
            </>
          }
          confirmLabel="Sí, eliminar para siempre"
          confirmClassName="bg-danger text-accent-fg hover:bg-danger"
          onConfirm={() => void executeHardDelete(confirmHardDelete)}
          onCancel={() => setConfirmHardDelete(null)}
        />
      )}
    </div>
  )
}
