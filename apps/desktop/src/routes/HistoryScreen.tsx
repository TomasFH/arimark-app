/**
 * Historial de turnos. El admin ve todo; la cajera, la semana en curso y la anterior.
 *
 * Panel izquierdo: lista de turnos (abiertos y cerrados) con filtro por rango de fechas.
 * Panel derecho: detalle completo del turno seleccionado.
 */
import { ItemPriceNote, SaleNotesLine, SalePriceChangedTag, SaleSurchargeLine, saleHasPriceFlag } from '../components/SalePriceInfo'
import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react'
import HistoryShiftSummary from '../components/HistoryShiftSummary'
import { Button } from '../components/ui'
import HistoryStoreSelect from '../components/HistoryStoreSelect'
import { ShiftCorrectionModal, type ShiftCorrectionAction } from '../components/ShiftCorrectionsPanel'
import MerchVisitCorrectionModal, { type MerchVisitCorrectionMode } from './MerchVisitCorrectionModal'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import { DebtBlocks, DepositList, ValeList } from '../components/ShiftDetailLists'
import { buildDebtBlocks, debtBlocksCount } from '../lib/shiftDebtBlocks'
import { formatARS, formatKg, toLocalTime, toVisitDayLabel, todayLocalYmd, addDaysYmd, utcToLocalYmd } from '../lib/datetime'
import { activePartialTotal } from '../lib/shiftCashAccount'
import { getCachedHistoryDetail, rememberHistoryDetail } from '../lib/historyDetailCache'
import {
  clearHistoryVisitReturn,
  readHistoryVisitReturn,
  rememberHistoryVisitReturn,
  type HistoryDetailTab,
  type HistoryVisitReturnState,
} from '../lib/historyVisitReturn'
import { clampHistoryRange, planHistoryFetch, type HistorySpan } from '../lib/historyRange'
import { cashierHistoryWindow, civilYmd, closeAmountsForStatus, DEFAULT_CASH_MARGIN, digitalCashCreditedText, exceptionalDiscountLabel, injectHistoryLabel, surchargeLabel, isShiftCorrectable, isSobreAparte, shiftCashStatus, type ShiftCashStatus } from '@carniceria/shared'
import { CashStatusWithHistory } from '../components/CashStatusBadge'
import type { HistoryShiftRow, HistoryShiftDetail, GetHistoryShiftsPayload, StoreRow } from '../types/hw-api'
import { SaleAmountHitLine, SaleAmountSearchField, useSaleAmountSearch } from '../components/SaleAmountSearch'
import TalonControlModal from '../components/TalonControlModal'
import type { TalonControlSummary } from '@carniceria/shared'

const SHIFT_TYPE_LABEL = { morning: 'Mañana', evening: 'Tarde' }

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Efectivo',
  debit: 'Débito',
  wallet: 'Billetera virtual',
  credit: 'Crédito',
  unknown: 'Sin saber el medio',
}

const PAYMENT_CHIP: Record<string, string> = {
  cash: 'bg-pay-cash-soft text-pay-cash',
  debit: 'bg-pay-debit-soft text-pay-debit',
  wallet: 'bg-pay-wallet-soft text-pay-wallet',
  credit: 'bg-pay-credit-soft text-pay-credit',
}

interface Props {
  onBack: () => void
  onLogout: () => void
  onOpenVisit?: (visit: { id: string; createdAt: string }) => void
  /** Cajera: la semana en curso y la anterior. El proceso principal rechaza lo demás. */
  limitedToRecentWeeks?: boolean
  /** Vuelta desde «Ver visita»: restaura turno, solapa y gasto abierto. */
  resumeAfterVisit?: boolean
  /** Local del turno al entrar desde el POS. Sin valor, abre en Todos (el hub). */
  initialStoreId?: string
}

export default function HistoryScreen({
  onBack,
  onLogout,
  onOpenVisit,
  limitedToRecentWeeks = false,
  resumeAfterVisit = false,
  initialStoreId,
}: Props) {
  const resumeRef = useRef<HistoryVisitReturnState | null | undefined>(undefined)
  if (resumeRef.current === undefined) {
    resumeRef.current = resumeAfterVisit ? readHistoryVisitReturn() : null
    if (!resumeAfterVisit) clearHistoryVisitReturn()
  }
  const resume = resumeRef.current
  const recentWindow = limitedToRecentWeeks ? cashierHistoryWindow() : null
  const startingStore = resume?.storeIdFilter ?? initialStoreId ?? 'all'
  const [shifts, setShifts] = useState<HistoryShiftRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [fromDate, setFromDate] = useState(() => resume?.fromDate ?? addDaysYmd(todayLocalYmd(), -7))
  const [toDate, setToDate] = useState(() => resume?.toDate ?? todayLocalYmd())
  const [storeIdFilter, setStoreIdFilter] = useState<string>(startingStore)
  const [availableStores, setAvailableStores] = useState<StoreRow[]>([])
  const [loadedSpan, setLoadedSpan] = useState<HistorySpan | null>(null)
  const listCache = useRef<{ store: string; span: HistorySpan | null; shifts: HistoryShiftRow[] }>({
    store: startingStore,
    span: null,
    shifts: [],
  })

  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(resume?.selectedShiftId ?? null)
  const [detailTab, setDetailTab] = useState<HistoryDetailTab>(resume?.activeTab ?? 'sales')
  const [openExpenseId, setOpenExpenseId] = useState<string | null>(resume?.openExpenseId ?? null)
  const [detail, setDetail] = useState<HistoryShiftDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const detailRequest = useRef(0)
  const listRequest = useRef(0)
  /** Margen de hoy: lo usan los turnos cerrados antes de que se guardara en cada uno. */
  const [cashMargin, setCashMargin] = useState(DEFAULT_CASH_MARGIN)
  useEffect(() => {
    void window.hw.getCashMargin?.().then(r => { if (r.ok) setCashMargin(r.data.margin) })
  }, [])

  // Cargar locales al montar
  useEffect(() => {
    window.hw.getStores().then(r => {
      if (r.ok) setAvailableStores(r.data)
    })
  }, [])

  const loadShifts = useCallback(async (prefer: 'auto' | 'older' | 'newer' = 'auto') => {
    const ticket = ++listRequest.current
    const today = todayLocalYmd()
    const range = clampHistoryRange(fromDate, toDate, today)
    if (range.from !== fromDate) setFromDate(range.from)
    if (range.to !== toDate) setToDate(range.to)

    const cache = listCache.current
    if (cache.store !== storeIdFilter) {
      cache.store = storeIdFilter
      cache.span = null
      cache.shifts = []
    }

    const plan = planHistoryFetch(range.from, range.to, cache.span, prefer)
    const show = (rows: HistoryShiftRow[]) => {
      const visible = rows.filter(shift => {
        // Día de Argentina: un turno que empieza a las 22 es de ese día, no del siguiente.
        const day = civilYmd(new Date(shift.startedAt))
        return day >= range.from && day <= range.to && (!cache.span || (day >= cache.span.from && day <= cache.span.to))
      })
      setShifts([...visible].sort((a, b) => {
        const aOpen = a.closedAt ? 0 : 1
        const bOpen = b.closedAt ? 0 : 1
        if (aOpen !== bOpen) return bOpen - aOpen
        return b.startedAt.localeCompare(a.startedAt)
      }))
    }

    if (plan.kind === 'none') {
      if (ticket !== listRequest.current) return
      show(cache.shifts)
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)
    const payload: GetHistoryShiftsPayload = {
      fromDate: plan.from,
      toDate: plan.to,
      storeIdFilter,
      limit: 200,
    }
    const r = await window.hw.getHistoryShifts(payload)
    if (ticket !== listRequest.current) return
    if (!r.ok) {
      setError(r.error)
      setLoading(false)
      return
    }
    const merged = plan.kind === 'replace'
      ? r.data
      : [...r.data, ...cache.shifts.filter(shift => !r.data.some(row => row.id === shift.id))]
    cache.shifts = merged
    cache.span = plan.kind === 'replace'
      ? { from: plan.from, to: plan.to }
      : {
          from: cache.span && cache.span.from < plan.from ? cache.span.from : plan.from,
          to: cache.span && cache.span.to > plan.to ? cache.span.to : plan.to,
        }
    setLoadedSpan(cache.span)
    show(merged)
    setLoading(false)
  }, [fromDate, toDate, storeIdFilter])

  useEffect(() => {
    void loadShifts('auto')
  }, [loadShifts])

  async function openShift(shiftId: string) {
    const cached = getCachedHistoryDetail(shiftId)
    if (cached) {
      detailRequest.current += 1
      setSelectedShiftId(shiftId)
      setDetail(cached)
      setDetailError(null)
      setDetailLoading(false)
      return
    }
    const ticket = ++detailRequest.current
    setSelectedShiftId(shiftId)
    setDetail(null)
    setDetailError(null)
    setDetailLoading(true)
    const r = await window.hw.getHistoryShiftDetail({ shiftId })
    if (ticket !== detailRequest.current) return
    if (r.ok) {
      rememberHistoryDetail(r.data)
      setDetail(r.data)
    } else {
      setDetailError(r.error)
    }
    setDetailLoading(false)
  }

  async function handleSelectShift(shiftId: string) {
    if (selectedShiftId === shiftId) {
      setSelectedShiftId(null)
      setDetail(null)
      return
    }
    setDetailTab('sales')
    setOpenExpenseId(null)
    await openShift(shiftId)
  }

  const resumeShiftId = useRef(resume?.selectedShiftId ?? null)
  useEffect(() => {
    const shiftId = resumeShiftId.current
    if (!shiftId) return
    resumeShiftId.current = null
    void openShift(shiftId)
  }, [])

  async function reloadSelectedDetail(shiftId: string) {
    const ticket = ++detailRequest.current
    const r = await window.hw.getHistoryShiftDetail({ shiftId })
    if (ticket !== detailRequest.current) return
    if (!r.ok) {
      setDetailError(r.error)
      return
    }
    rememberHistoryDetail(r.data)
    setDetail(r.data)
    setDetailError(null)
  }

  // El detalle trae la cuenta al día (con correcciones de esta u otra PC):
  // la fila de la lista toma ese estado, así no quedan distintos.
  useEffect(() => {
    if (!detail?.shift.closedAt) return
    const status = detailCashStatus(detail, cashMargin)
    // Si el detalle da distinto que la lista, es por una corrección que la lista
    // no tenía: lo de antes queda como «cómo dio al cerrar».
    const patch = (rows: HistoryShiftRow[]) => rows.map(row => (
      row.id === detail.shift.id && !sameCashStatus(row.cashStatus ?? null, status)
        ? {
          ...row,
          cashStatus: status,
          cashCorrected: true,
          originalCashStatus: row.originalCashStatus ?? row.cashStatus ?? null,
        }
        : row
    ))
    listCache.current.shifts = patch(listCache.current.shifts)
    setShifts(prev => {
      const next = patch(prev)
      return next.some((row, i) => row !== prev[i]) ? next : prev
    })
  }, [detail, cashMargin])

  return (
    <div className="flex flex-col flex-1 h-full bg-app text-ink overflow-hidden">
      <AdminSectionHeader
        title="Historial de turnos"
        subtitle={recentWindow
          ? 'Semana en curso y la anterior'
          : 'Lo vendido, cómo se cobró y el cierre de cada turno'}
        onBack={() => {
          clearHistoryVisitReturn()
          onBack()
        }}
        onLogout={onLogout}
      />

      <div className="flex flex-1 overflow-hidden">
        {/* Panel izquierdo — filtros y lista. El detalle de cada turno no se toca. */}
        <div className="flex w-full sm:w-80 shrink-0 flex-col overflow-hidden border-r border-line bg-panel">
          {/* z-20: la lista de locales abierta tiene que quedar arriba del título fijo de cada día (z-10). */}
          <div className="relative z-20 shrink-0 space-y-3 border-b border-line bg-app px-3 py-3">
            <p className="text-sm font-medium text-ink">Filtros</p>
            {availableStores.length > 0 && (
              <div>
                <label className="mb-1 block text-xs text-muted" htmlFor="history-store">Local</label>
                <HistoryStoreSelect
                  id="history-store"
                  stores={availableStores}
                  value={storeIdFilter}
                  onChange={storeId => { setStoreIdFilter(storeId); setSelectedShiftId(null); setDetail(null) }}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs text-muted" htmlFor="history-from">Desde</label>
                <input
                  id="history-from"
                  type="date"
                  value={fromDate}
                  min={recentWindow?.fromYmd}
                  max={recentWindow && recentWindow.toYmd < todayLocalYmd() ? recentWindow.toYmd : todayLocalYmd()}
                  onChange={e => {
                    const today = todayLocalYmd()
                    let next = e.target.value > today ? today : e.target.value
                    if (recentWindow && next < recentWindow.fromYmd) next = recentWindow.fromYmd
                    if (recentWindow && next > recentWindow.toYmd) next = recentWindow.toYmd
                    setFromDate(next)
                    if (next > toDate) setToDate(next)
                  }}
                  className="h-9 w-full rounded-lg border border-line bg-input px-2 text-sm text-ink focus:border-line-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-muted" htmlFor="history-to">Hasta</label>
                <input
                  id="history-to"
                  type="date"
                  value={toDate}
                  min={recentWindow?.fromYmd}
                  max={recentWindow && recentWindow.toYmd < todayLocalYmd() ? recentWindow.toYmd : todayLocalYmd()}
                  onChange={e => {
                    const today = todayLocalYmd()
                    let next = e.target.value > today ? today : e.target.value
                    if (recentWindow && next < recentWindow.fromYmd) next = recentWindow.fromYmd
                    if (recentWindow && next > recentWindow.toYmd) next = recentWindow.toYmd
                    setToDate(next)
                    if (fromDate > next) setFromDate(next)
                  }}
                  className="h-9 w-full rounded-lg border border-line bg-input px-2 text-sm text-ink focus:border-line-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                />
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const today = todayLocalYmd()
                setFromDate(addDaysYmd(today, -7))
                setToDate(today)
              }}
              className="text-xs font-medium text-muted hover:text-ink"
            >
              Últimos 7 días
            </button>
            {loadedSpan && fromDate < loadedSpan.from && (!recentWindow || loadedSpan.from > recentWindow.fromYmd) && (
              <button
                type="button"
                onClick={() => void loadShifts('older')}
                disabled={loading}
                className="block text-xs text-ink hover:text-accent transition-colors disabled:opacity-40"
              >
                Traer los días anteriores del filtro
              </button>
            )}
          </div>

          {/* Lista */}
          <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
            {loading && (
              <p className="text-muted text-sm text-center py-8 animate-pulse">Cargando turnos…</p>
            )}
            {error && (
              <p className="text-danger text-sm text-center py-8">{error}</p>
            )}
            {!loading && !error && shifts.length === 0 && (
              <p className="text-muted text-sm text-center py-8">No hay turnos en el período.</p>
            )}
            {groupHistoryShiftsByDay(shifts).map(day => (
              <section key={day.ymd}>
                <h3 className="sticky top-0 z-10 border-b border-line-strong bg-app px-3 py-2 text-sm font-semibold text-ink">
                  {day.label}
                </h3>
                {day.shifts.map(shift => (
                  <ShiftListItem
                    key={shift.id}
                    shift={shift}
                    storeName={storeIdFilter === 'all' ? storeNameById(availableStores, shift.storeId) : null}
                    selected={selectedShiftId === shift.id}
                    onClick={() => void handleSelectShift(shift.id)}
                  />
                ))}
              </section>
            ))}
          </div>
        </div>

        {/* Panel derecho — detalle */}
        <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable]">
          {!selectedShiftId && (
            <div className="flex items-center justify-center h-full">
              <p className="text-subtle text-sm">Seleccioná un turno para ver el detalle</p>
            </div>
          )}
          {detailLoading && (
            <div className="flex items-center justify-center h-full">
              <p className="text-muted text-sm animate-pulse">Cargando detalle…</p>
            </div>
          )}
          {detailError && (
            <div className="flex items-center justify-center h-full">
              <p className="text-danger text-sm">{detailError}</p>
            </div>
          )}
          {detail && (
            <ShiftDetail
              key={detail.shift.id}
              detail={detail}
              currentCashMargin={cashMargin}
              listRow={shifts.find(row => row.id === detail.shift.id) ?? null}
              canCorrectClose={!limitedToRecentWeeks || isShiftCorrectable(detail.shift)}
              activeTab={detailTab}
              onActiveTab={setDetailTab}
              openExpenseId={openExpenseId}
              onOpenExpense={setOpenExpenseId}
              onOpenVisit={onOpenVisit ? visit => {
                rememberHistoryVisitReturn({
                  fromDate,
                  toDate,
                  storeIdFilter,
                  selectedShiftId,
                  activeTab: detailTab,
                  openExpenseId,
                })
                onOpenVisit(visit)
              } : undefined}
              onCorrected={() => { void reloadSelectedDetail(detail.shift.id) }}
            />
          )}
        </div>
      </div>
    </div>
  )
}

function storeNameById(stores: StoreRow[], storeId: string | null | undefined): string | null {
  if (!storeId) return null
  return stores.find(store => store.id === storeId)?.name ?? null
}

/** Días más nuevos primero. Dentro del día, el abierto arriba y después el más tardío. */
function groupHistoryShiftsByDay(shifts: HistoryShiftRow[]): Array<{ ymd: string; label: string; shifts: HistoryShiftRow[] }> {
  const groups = new Map<string, HistoryShiftRow[]>()
  for (const shift of shifts) {
    const ymd = utcToLocalYmd(shift.startedAt)
    const list = groups.get(ymd) ?? []
    list.push(shift)
    groups.set(ymd, list)
  }
  return [...groups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([ymd, dayShifts]) => ({
      ymd,
      label: toVisitDayLabel(dayShifts[0]?.startedAt ?? `${ymd}T15:00:00.000Z`),
      shifts: [...dayShifts].sort((a, b) => {
        const aOpen = a.closedAt ? 0 : 1
        const bOpen = b.closedAt ? 0 : 1
        if (aOpen !== bOpen) return bOpen - aOpen
        return b.startedAt.localeCompare(a.startedAt)
      }),
    }))
}

// ---------------------------------------------------------------------------
// Shift list item
// ---------------------------------------------------------------------------

function ShiftListItem({
  shift,
  storeName,
  selected,
  onClick,
}: {
  shift: HistoryShiftRow
  storeName: string | null
  selected: boolean
  onClick: () => void
}) {
  const isOpen = !shift.closedAt
  const identity = storeName
    ? `${SHIFT_TYPE_LABEL[shift.shiftType]} · ${storeName}`
    : SHIFT_TYPE_LABEL[shift.shiftType]

  return (
    <button
      onClick={onClick}
      className={`w-full border-b border-line px-3 py-3 text-left transition-colors ${
        selected ? 'bg-accent-soft' : 'hover:bg-hover'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-medium text-ink">{identity}</p>
          <p className="break-words text-xs text-muted">{shift.cashierName}</p>
        </div>
        <div className="shrink-0 text-right">
          <div className="flex items-center justify-end gap-1">
            <span
              className={`whitespace-nowrap rounded-full px-1.5 py-0.5 text-2xs font-medium ${
                isOpen
                  ? 'border border-line-accent bg-accent-soft text-success-ink'
                  : 'border border-line bg-raised text-muted'
              }`}
            >
              {isOpen ? 'En curso' : 'Cerrado'}
            </span>
            {shift.source === 'mobile' && (
              <span
                className="whitespace-nowrap rounded-full border border-line bg-accent-soft px-1.5 py-0.5 text-2xs font-medium text-accent"
                title="Cierre hecho en el celular"
              >
                Móvil
              </span>
            )}
          </div>
          {shift.totalsSealed && shift.totalRevenue != null ? (
            <p className="mt-1 whitespace-nowrap font-mono text-sm font-semibold tabular-nums text-ink">{formatARS(shift.totalRevenue)}</p>
          ) : shift.closedAt ? (
            <p className="mt-1 whitespace-nowrap text-xs text-muted">Sin dato</p>
          ) : null}
        </div>
      </div>
      {shift.cashStatus && (
        <div className="mt-1 min-w-0">
          <CashStatusWithHistory
            status={shift.cashStatus}
            original={shift.originalCashStatus}
            corrected={shift.cashCorrected}
          />
        </div>
      )}
      <TalonListMark summary={shift.talonSummary ?? null} />
    </button>
  )
}

/** Marca del control de talones en la lista: solo si algo dio mal. */
function TalonListMark({ summary }: { summary: TalonControlSummary | null }) {
  if (!summary) return null
  if (summary.noSale === 0 && summary.doubtful === 0) {
    if (!summary.inProgress) return null
    return <p className="mt-1 text-2xs font-medium text-muted" data-testid="talon-list-mark">Talones: en curso</p>
  }
  return (
    <p className="mt-1 text-2xs font-medium" data-testid="talon-list-mark">
      <span className="text-muted">{summary.inProgress ? 'Talones (en curso): ' : 'Talones: '}</span>
      {summary.noSale > 0 && <span className="text-danger">{summary.noSale} sin venta</span>}
      {summary.noSale > 0 && summary.doubtful > 0 && <span className="text-muted"> · </span>}
      {summary.doubtful > 0 && <span className="text-warning">{summary.doubtful === 1 ? '1 dudoso' : `${summary.doubtful} dudosos`}</span>}
    </p>
  )
}

// ---------------------------------------------------------------------------
// Shift detail
// ---------------------------------------------------------------------------

function ShiftDetail({
  detail,
  currentCashMargin,
  listRow,
  canCorrectClose,
  activeTab,
  onActiveTab,
  openExpenseId,
  onOpenExpense,
  onCorrected,
  onOpenVisit,
}: {
  detail: HistoryShiftDetail
  /** Margen de hoy, para turnos cerrados sin margen guardado. */
  currentCashMargin: number
  /** Fila de la lista: trae cómo dio al cerrar, antes de las correcciones. */
  listRow: HistoryShiftRow | null
  /** La cajera no corrige cierres hasta la tanda B: si lo ve y no guarda, cree que corrigió. */
  canCorrectClose: boolean
  activeTab: HistoryDetailTab
  onActiveTab: (tab: HistoryDetailTab) => void
  openExpenseId: string | null
  onOpenExpense: (expenseId: string | null) => void
  onCorrected: () => void
  onOpenVisit?: (visit: { id: string; createdAt: string }) => void
}) {
  const { shift, sales, expenses, debts, deposits, summary } = detail
  const amountSearch = useSaleAmountSearch(sales)
  const vales = detail.vales ?? []

  // Las correcciones usan lo guardado en esta PC: un turno de otra PC se corrige allá.
  const openedHere = shift.openedHere !== false
  const showCloseCorrection = Boolean(shift.closedAt) && canCorrectClose && openedHere
  const cashStatus = shift.closedAt ? detailCashStatus(detail, currentCashMargin) : null
  // Turno cerrado de esta semana o la anterior: se corrige desde cada pestaña.
  const canCorrect = Boolean(shift.closedAt) && isShiftCorrectable(shift) && openedHere
  const correctElsewhere = Boolean(shift.closedAt) && isShiftCorrectable(shift) && !openedHere
  const [selectedSaleId, setSelectedSaleId] = useState<string | null>(null)
  const [correction, setCorrection] = useState<{
    action: ShiftCorrectionAction
    target?: { id: string; label: string }
    initialAmount?: number
    initialReason?: string
  } | null>(null)
  const moneyRows = expenses.filter(row => (
    activeTab === 'sobres'
      ? isSobreAparte(row.injectReason)
      : activeTab === 'injects'
        ? row.kind === 'inject' && !isSobreAparte(row.injectReason)
        : row.kind !== 'inject'
  ))
  /** Plata de ventas olvidadas cargadas sin saber cómo se pagaron. */
  const unknownMethodTotal = sales
    .filter(sale => sale.status === 'confirmed')
    .reduce((sum, sale) => sum + (sale.payments ?? [])
      .filter(pay => pay.method === 'unknown')
      .reduce((acc, pay) => acc + pay.amount, 0), 0)
  const unknownNote = unknownMethodNote(summary, shift, unknownMethodTotal)
  const [visitCorrection, setVisitCorrection] = useState<{ intakeId: string; mode: MerchVisitCorrectionMode } | null>(null)
  const [showTalonControl, setShowTalonControl] = useState(false)
  const [revisionVersion, setRevisionVersion] = useState(0)

  function correctionDone() {
    setCorrection(null)
    setVisitCorrection(null)
    setSelectedSaleId(null)
    setRevisionVersion(value => value + 1)
    onCorrected()
  }

  return (
    <div className="p-4 space-y-4">
      <HistoryShiftSummary
        key={shift.id}
        detail={detail}
        cashStatus={cashStatus}
        originalCashStatus={listRow?.originalCashStatus ?? null}
        cashCorrected={listRow?.cashCorrected ?? false}
        unknownMethodTotal={unknownMethodTotal}
        unknownNote={unknownNote}
        canCorrectClose={showCloseCorrection}
        correctElsewhere={correctElsewhere}
        revisionVersion={revisionVersion}
        onOpenTalons={() => setShowTalonControl(true)}
        onCloseCorrected={onCorrected}
        onOpenVisit={onOpenVisit}
      />

      {showTalonControl && (
        <TalonControlModal
          shiftId={shift.id}
          initialDetail={detail}
          onClose={() => setShowTalonControl(false)}
          onChanged={() => { setRevisionVersion(value => value + 1); onCorrected() }}
        />
      )}

      {correction && (
        <ShiftCorrectionModal
          action={correction.action}
          shiftId={shift.id}
          target={correction.target}
          initialAmount={correction.initialAmount}
          initialReason={correction.initialReason}
          onClose={() => setCorrection(null)}
          onDone={correctionDone}
        />
      )}
      {visitCorrection && (
        <MerchVisitCorrectionModal
          intakeId={visitCorrection.intakeId}
          mode={visitCorrection.mode}
          onClose={() => setVisitCorrection(null)}
          onDone={correctionDone}
        />
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-line">
        {([
          { key: 'sales' as const, label: `Ventas (${sales.length})` },
          { key: 'expenses' as const, label: `Gastos (${expenses.filter(row => row.kind !== 'inject').length})` },
          { key: 'injects' as const, label: `Ingresos (${expenses.filter(row => row.kind === 'inject' && !isSobreAparte(row.injectReason)).length})` },
          ...(expenses.some(row => isSobreAparte(row.injectReason))
            ? [{ key: 'sobres' as const, label: `Efectivo por digital (${expenses.filter(row => isSobreAparte(row.injectReason)).length})` }]
            : []),
          { key: 'debts' as const, label: `Fiados (${debtBlocksCount(buildDebtBlocks(debts, sales))})` },
          { key: 'deposits' as const, label: `Señas (${deposits.length})` },
          { key: 'vales' as const, label: `Vales (${vales.length})` },
        ]).map(tab => (
          <button
            key={tab.key}
            onClick={() => onActiveTab(tab.key)}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
              activeTab === tab.key
                ? 'border-b-2 border-b-accent text-ink'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab contents */}
      {activeTab === 'sales' && (
        <div className="space-y-2">
          {(canCorrect || sales.length > 0) && (
            <div className="flex min-w-0 items-center justify-between gap-3">
              {sales.length > 0 ? (
                <SaleAmountSearchField value={amountSearch.text} onChange={amountSearch.setText} active={amountSearch.active} hits={amountSearch.hits} />
              ) : <span />}
              {canCorrect && (
                <Button size="sm" variant="secondary" className="shrink-0" onClick={() => setCorrection({ action: 'add_sale' })}>
                  Agregar venta olvidada
                </Button>
              )}
            </div>
          )}
          {sales.length === 0 && <p className="text-muted text-sm py-4 text-center">Sin ventas en este turno.</p>}
          <TabPanel>
          {(amountSearch.active ? amountSearch.hits.map(hit => hit.sale) : sales).map(sale => {
            const amountHit = amountSearch.hitBySale.get(sale.id)
            const apartLabel = sale.discountException
              ? exceptionalDiscountLabel(sale.discountPercent ?? 0)
              : (sale.surchargeAmount ?? 0) > 0
                ? surchargeLabel(sale.surchargePercent ?? 0)
                : null
            const discountAmount = sale.discountAmount ?? 0
            const listPrice = discountAmount > 0 ? sale.total + discountAmount : null
            const slices = (sale.payments ?? []).filter(pay => pay.amount > 0)
            const showSliceAmount = slices.length > 1
            const selectable = canCorrect && sale.status === 'confirmed'
            const selected = selectable && selectedSaleId === sale.id
            const saleMethods = (slices.length > 0 ? slices.map(pay => pay.method) : sale.paymentMethods)
              .map(method => PAYMENT_METHOD_LABELS[method] ?? method).join(' + ') || 'Fiado'
            return (
            <div
              key={sale.id}
              className={`text-sm ${sale.status === 'cancelled' ? 'opacity-50' : selected ? 'bg-hover' : ''}`}
            >
              <div
                role={selectable ? 'button' : undefined}
                tabIndex={selectable ? 0 : undefined}
                aria-expanded={selectable ? selected : undefined}
                aria-label={selectable ? `Venta de las ${toLocalTime(sale.createdAt)} por ${formatARS(sale.total)}` : undefined}
                onClick={selectable ? () => setSelectedSaleId(selected ? null : sale.id) : undefined}
                onKeyDown={selectable ? event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    setSelectedSaleId(selected ? null : sale.id)
                  }
                } : undefined}
                className={`px-4 py-2.5 ${selectable ? 'cursor-pointer hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40' : ''}`}
              >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-muted">{toLocalTime(sale.createdAt)}</span>
                    {sale.status === 'cancelled' && (
                      <span className="text-2xs text-muted font-medium line-through">Anulada</span>
                    )}
                    {sale.isDebt && <span className="text-2xs text-muted font-medium">Fiado</span>}
                    {sale.manualEntry && <span className="text-2xs text-muted font-medium">Manual</span>}
                    {sale.status !== 'cancelled' && saleHasPriceFlag(sale) && <SalePriceChangedTag />}
                    {apartLabel && (
                      <span className="max-w-[calc(11rem*var(--letter))] truncate text-2xs font-medium text-muted" title={apartLabel}>
                        {apartLabel}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-1 mt-0.5 flex-wrap">
                    {(slices.length > 0 ? slices.map(pay => pay.method) : sale.paymentMethods).map(method => {
                      const amount = slices.find(pay => pay.method === method)?.amount
                      const label = PAYMENT_METHOD_LABELS[method] ?? method
                      const text = showSliceAmount && amount != null ? `${label} ${formatARS(amount)}` : label
                      return (
                        <span
                          key={method}
                          className={`rounded px-1.5 py-0.5 text-2xs font-medium ${PAYMENT_CHIP[method] ?? 'bg-raised text-muted'}`}
                          title={text}
                        >
                          {text}
                        </span>
                      )
                    })}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  {listPrice != null && (
                    <p className="text-xs text-subtle line-through tabular-nums" title={sale.discountPercent ? `Precio de lista, ${sale.discountPercent}% de descuento` : 'Precio de lista'}>
                      {formatARS(listPrice)}
                    </p>
                  )}
                  <p className={`font-medium tabular-nums ${sale.status === 'cancelled' ? 'line-through text-muted' : 'text-ink'}`}>
                    {formatARS(sale.total)}
                  </p>
                </div>
              </div>
              {amountHit && <div className="mt-1"><SaleAmountHitLine hit={amountHit} /></div>}
              {sale.items.length > 0 && (
                <div className="mt-1.5 space-y-0.5">
                  {sale.items.map((item, i) => (
                    <div key={i} className="text-xs text-muted">
                      <div className="flex justify-between">
                        <span className="truncate min-w-0 flex-1" title={item.productName}>
                          {item.productName} × {item.unit === 'kg' ? formatKg(item.quantity) : item.quantity}
                        </span>
                        <span className="shrink-0 ml-2">{formatARS(item.subtotal)}</span>
                      </div>
                      <ItemPriceNote item={item} />
                    </div>
                  ))}
                  <SaleSurchargeLine amount={sale.surchargeAmount} percent={sale.surchargePercent} />
                </div>
              )}
              {sale.notes && <div className="mt-1.5"><SaleNotesLine notes={sale.notes} /></div>}
              </div>
              {selected && (
                <div className="flex justify-end gap-2 px-4 pb-2.5">
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setCorrection({
                      action: 'void_sale',
                      target: { id: sale.id, label: `${toLocalTime(sale.createdAt)} · ${formatARS(sale.total)} · ${saleMethods}` },
                    })}
                  >
                    Anular venta
                  </Button>
                </div>
              )}
            </div>
            )
          })}
          </TabPanel>
        </div>
      )}

      {(activeTab === 'expenses' || activeTab === 'injects' || activeTab === 'sobres') && (
        <div className="space-y-2">
          {canCorrect && activeTab === 'expenses' && (
            <div className="flex justify-end">
              <Button size="sm" variant="secondary" onClick={() => setCorrection({ action: 'add_expense' })}>
                Agregar gasto olvidado
              </Button>
            </div>
          )}
          {moneyRows.length === 0 && (
            <p className="text-muted text-sm py-4 text-center">
              {activeTab === 'sobres'
                ? 'Sin efectivo por digital en este turno.'
                : activeTab === 'injects'
                  ? 'Sin ingresos en este turno.'
                  : 'Sin gastos en este turno.'}
            </p>
          )}
          <TabPanel>
          {moneyRows.map(exp => {
            const isInject = exp.kind === 'inject'
            const voided = Boolean(exp.voidedAt)
            const injectLabel = isInject ? injectHistoryLabel(exp.injectReason, exp.concept) : ''
            const credited = isInject && !voided
              ? digitalCashCreditedText(exp.amount, exp.surchargeAmount, exp.surchargePercent, formatARS)
              : null
            const title = isInject ? injectLabel : (exp.provider ?? exp.concept ?? '')
            const open = openExpenseId === exp.id
            const visitLines = exp.visitLines && exp.visitLines.length > 0
              ? exp.visitLines
              : (exp.lineNames ?? []).map(name => ({ name, quantityLabel: '', unitPrice: 0, subtotal: 0 }))
            return (
            <div key={exp.id} className="text-sm">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => onOpenExpense(open ? null : exp.id)}
                className={`flex w-full items-center justify-between gap-3 px-4 py-2 text-left hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${open ? 'bg-hover' : ''}`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    {isInject && (
                      <span className="shrink-0 text-2xs font-medium uppercase tracking-wide text-success-ink border border-line-accent rounded px-1.5 py-0.5 truncate max-w-[calc(11rem*var(--letter))]" title={injectLabel}>
                        {injectLabel}
                      </span>
                    )}
                    <p className={`truncate min-w-0 flex-1 ${voided ? 'text-muted line-through' : 'text-ink'}`} title={title}>
                      {isInject ? (exp.notes?.trim() || injectLabel) : (exp.provider ?? exp.concept ?? '—')}
                    </p>
                    {voided && (
                      <span className="shrink-0 rounded border border-line px-1.5 py-0.5 text-2xs text-muted">anulado</span>
                    )}
                  </div>
                  <div className="flex gap-3 text-xs text-muted min-w-0">
                    <span className="shrink-0">{toLocalTime(exp.createdAt)}</span>
                    {credited && <span className="truncate tabular-nums" title={credited}>{credited}</span>}
                    {!isInject && exp.provider && exp.concept && <span className="truncate" title={exp.concept}>{exp.concept}</span>}
                    {!isInject && exp.notes && <span className="truncate" title={exp.notes}>{exp.notes}</span>}
                  </div>
                </div>
                <span className={`shrink-0 font-medium tabular-nums ${voided ? 'text-muted line-through' : 'text-ink'}`}>
                  {isInject ? formatARS(exp.amount) : `- ${formatARS(exp.amount)}`}
                </span>
              </button>
              {open && (
                <div className="space-y-1 px-4 pb-3 pt-1 text-xs">
                  <p className="break-words text-ink">{title || '—'}</p>
                  {voided && (
                    <p className="break-words text-muted">
                      Anulado por {exp.voidedByName ?? 'Usuario desconocido'}{exp.voidedReason ? ` · Motivo: ${exp.voidedReason}` : ''}
                    </p>
                  )}
                  {!isInject && exp.provider && exp.concept && (
                    <p className="break-words text-muted">{exp.concept}</p>
                  )}
                  {exp.notes && <p className="break-words text-muted">{exp.notes}</p>}
                  {visitLines.length > 0 && (
                    <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-6 gap-y-1 pt-1">
                      <span className="text-muted">Producto</span>
                      <span className="text-muted">Cantidad</span>
                      <span className="text-right text-muted">Precio</span>
                      <span className="text-right text-muted">Subtotal</span>
                      {visitLines.map((line, index) => (
                        <div key={`${exp.id}-${index}`} className="col-span-4 grid grid-cols-subgrid items-baseline">
                          <span className="min-w-0 truncate text-ink" title={line.name}>{line.name}</span>
                          <span className="whitespace-nowrap tabular-nums text-muted">{line.quantityLabel || '—'}</span>
                          <span className={`whitespace-nowrap text-right tabular-nums ${line.unitPrice > 0 ? 'text-ink' : 'text-muted'}`}>
                            {line.unitPrice > 0 ? formatARS(line.unitPrice) : 'sin precio'}
                          </span>
                          <span className={`whitespace-nowrap text-right tabular-nums ${line.subtotal > 0 ? 'text-ink' : 'text-muted'}`}>
                            {line.subtotal > 0 ? formatARS(line.subtotal) : 'sin precio'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {exp.intakeId && exp.intakeCreatedAt && onOpenVisit && (
                    <button
                      type="button"
                      className="rounded-md px-1.5 py-0.5 text-ink underline decoration-line underline-offset-2 hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      onClick={() => onOpenVisit({ id: exp.intakeId!, createdAt: exp.intakeCreatedAt! })}
                    >
                      Ver visita
                    </button>
                  )}
                  {canCorrect && !voided && (
                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      {exp.intakeId ? (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => setVisitCorrection({ intakeId: exp.intakeId!, mode: 'correct' })}>
                            Corregir visita
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => setVisitCorrection({ intakeId: exp.intakeId!, mode: 'void' })}>
                            Anular visita
                          </Button>
                        </>
                      ) : (
                        <>
                        {isInject && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setCorrection({
                              action: 'correct_inject',
                              target: { id: exp.id, label: `${toLocalTime(exp.createdAt)} · ${title || 'Ingreso'} · ${formatARS(exp.amount)}` },
                            })}
                          >
                            Corregir importe
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setCorrection({
                            action: 'void_expense',
                            target: { id: exp.id, label: `${toLocalTime(exp.createdAt)} · ${title || 'Gasto'} · ${formatARS(exp.amount)}` },
                          })}
                        >
                          {isInject ? 'Anular ingreso' : 'Anular gasto'}
                        </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
            )
          })}
          </TabPanel>
        </div>
      )}

      {activeTab === 'debts' && <TabPanel padded><DebtBlocks debts={debts} sales={sales} /></TabPanel>}

      {activeTab === 'deposits' && <TabPanel padded><DepositList deposits={deposits} /></TabPanel>}

      {activeTab === 'vales' && <TabPanel padded><ValeList vales={vales} /></TabPanel>}
    </div>
  )
}

/**
 * Recuadro de una pestaña: todas muestran renglones separados por una línea.
 * `padded`: listas compartidas con «Consultar turno», que no traen margen propio.
 */
function TabPanel({ padded = false, children }: { padded?: boolean; children: ReactNode }) {
  return (
    <div className={`overflow-hidden rounded-xl border border-line bg-panel empty:hidden ${padded ? 'px-4 py-2' : 'divide-y divide-line'}`}>
      {children}
    </div>
  )
}

/** Misma cuenta que la pantalla de cierre: el esperado del detalle ya trae las correcciones. */
function detailCashStatus(detail: HistoryShiftDetail, currentMargin: number): ShiftCashStatus | null {
  const amounts = closeAmountsForStatus(detail.shift)
  return shiftCashStatus(
    { cashLeft: amounts.cashLeft, withdrawn: amounts.withdrawn, expectedCash: detail.summary.cashInHand },
    detail.shift.cashMargin ?? currentMargin,
  )
}

function sameCashStatus(a: ShiftCashStatus | null, b: ShiftCashStatus | null): boolean {
  if (!a || !b) return a === b
  return a.kind === b.kind && a.difference === b.difference
}

/**
 * «Sobran $10.500. Hay $10.000 sin saber el medio: si fue en efectivo, la
 * diferencia queda en $500». La plata sin medio no está en el efectivo esperado.
 */
function unknownMethodNote(
  summary: HistoryShiftDetail['summary'],
  shift: HistoryShiftDetail['shift'],
  unknownTotal: number,
): string | null {
  if (unknownTotal <= 0) return null
  const unknownText = `Hay ${formatARS(unknownTotal)} sin saber el medio`
  const partialTotal = activePartialTotal(shift.partialDeliveries)
  const closing = shift.closingCash != null ? shift.closingCash - partialTotal : null
  if (closing == null) return `${unknownText}: no está en el efectivo esperado ni en lo digital.`
  const expected = summary.cashInHand - partialTotal
  const diff = Math.round(closing - expected)
  const after = diff - Math.round(unknownTotal)
  const diffText = diff === 0 ? 'La caja da justo' : diff > 0 ? `Sobran ${formatARS(diff)}` : `Faltan ${formatARS(-diff)}`
  const afterText = after === 0 ? 'la caja queda justa' : after > 0 ? `sobrarían ${formatARS(after)}` : `faltarían ${formatARS(-after)}`
  return `${diffText}. ${unknownText}: si fue en efectivo, ${afterText}.`
}
