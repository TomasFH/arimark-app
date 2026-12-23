/**
 * Mercadería recibida: una fila por visita, con el precio de cada producto.
 * La cajera entra en solo lectura y el proceso principal ya le sacó el monto de la media res.
 * Una semana en pantalla. No precarga las vecinas.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import {
  formatMerchCostUnit,
  formatKg3,
  formatMerchVisitQty,
  formatWeekRangeLabel,
  isAdminPricedPieceLine,
  mondayWeekContaining,
  merchVisitLineChanges,
  mondayWeekRange,
  type MerchVisitLineChange,
  type MerchWeekDelivery,
} from '@carniceria/shared'
import type { MerchIntakeLineSnapshot } from '@carniceria/shared'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import HistoryStoreSelect from '../components/HistoryStoreSelect'
import NumericInput from '../components/NumericInput'
import { Button } from '../components/ui'
import VisitRevisionNote, { VisitRevisionBadge } from '../components/VisitRevisionNote'
import ProviderDebtHistoryModal from '../components/ProviderDebtHistoryModal'
import { formatARS, toVisitDayLabel, toVisitTime, utcToLocalYmd } from '../lib/datetime'
import { formatNumericInputValue, parseNumericInput } from '../lib/numericInput'
import type { MerchWeekBookResult, StoreRow } from '../types/hw-api'

const MIN_WEEK_OFFSET = -104

interface Props {
  onBack: () => void
  onLogout: () => void
  /** El admin anota el monto de la media res. La cajera no lo ve ni lo edita. */
  canPriceMediaRes: boolean
  /** Abre la semana de esta visita y la deja desplegada. */
  focusVisit?: { id: string; createdAt: string } | null
  /** Los jefes saldan, registran y ajustan desde la cuenta del proveedor. La cajera solo la mira. */
  canManageDebt?: boolean
  /** Local de la sesión: la cuenta del proveedor abre en esa pestaña si se miran todos los locales. */
  sessionStoreId?: string
  /** «Ver visita» desde la cuenta del proveedor: enfoca esa visita en esta misma pantalla. */
  onFocusVisit?: (visit: { id: string; createdAt: string }) => void
  /** Local del turno al entrar desde el POS. Sin valor, o si se abre una visita puntual, arranca en Todos. */
  initialStoreId?: string
}

function weekOffsetFor(createdAt: string): number {
  const target = Date.parse(`${mondayWeekContaining(createdAt).startYmd}T12:00:00.000Z`)
  const current = Date.parse(`${mondayWeekRange(0).startYmd}T12:00:00.000Z`)
  const weeks = Math.round((target - current) / (7 * 24 * 60 * 60 * 1000))
  return Math.max(MIN_WEEK_OFFSET, Math.min(0, weeks))
}

function providerKey(providerId: string | null, providerName: string): string {
  return providerId ? `id:${providerId}` : `name:${providerName}`
}

/** 0 no es un precio: es un monto que todavía no se cargó. */
function priceText(amount: number): string {
  return amount > 0 ? formatARS(amount) : 'sin precio'
}

function visitCost(lines: MerchIntakeLineSnapshot[]): number {
  return lines.reduce((sum, line) => sum + (line.costTotal > 0 ? Math.round(line.costTotal) : 0), 0)
}

function unitPriceText(line: MerchIntakeLineSnapshot): string {
  return line.unitCost > 0
    ? `${formatARS(line.unitCost)}${line.costUnit ? ` ${formatMerchCostUnit(line.costUnit)}` : ''}`
    : 'sin precio'
}

/** Renglones de la visita; si se corrigió, con los de antes para tacharlos. */
function visitLineChanges(delivery: MerchWeekDelivery): MerchVisitLineChange[] {
  const before = delivery.revision?.originalLines
  if (!before) return delivery.lines.map(line => ({ kind: 'same', line }))
  return merchVisitLineChanges(before, delivery.lines)
}

/** Renglón como era antes de la corrección: gris y tachado. */
/** Medias reses y piezas: además del total, el peso de cada una (lo que más miran los jefes). */
function visitQtyWithPieces(line: MerchIntakeLineSnapshot): string {
  if (line.template === 'pieces_weight' && line.weightsKg.length > 1 && line.weightsKg.length === line.count) {
    return `${line.count} u · ${line.weightsKg.map(kg => formatKg3(kg)).join(' · ')}`
  }
  return formatMerchVisitQty(line)
}

function StruckVisitLine({ line }: { line: MerchIntakeLineSnapshot }) {
  const qty = formatMerchVisitQty(line) || '—'
  const unit = unitPriceText(line)
  const subtotal = priceText(line.costTotal)
  return (
    <div
      className="col-span-4 grid grid-cols-subgrid items-baseline text-subtle line-through"
      aria-label={`Antes de la corrección: ${line.rubroName}, ${qty}, ${subtotal}`}
    >
      <span className="min-w-0 truncate text-sm" title={line.rubroName}>{line.rubroName}</span>
      <span className="min-w-0 truncate text-sm tabular-nums" title={qty}>{qty}</span>
      <span className="min-w-0 truncate text-right text-sm tabular-nums" title={unit}>{unit}</span>
      <span className="min-w-0 truncate text-right text-sm tabular-nums" title={subtotal}>{subtotal}</span>
    </div>
  )
}

type VisitRow = {
  providerId: string | null
  providerName: string
  delivery: MerchWeekBookResult['providers'][number]['deliveries'][number]
}

interface DayGroup {
  ymd: string
  label: string
  total: number
  /** Solo lo pagado de la mercadería de cada visita. */
  paid: number
  unpriced: number
  visits: VisitRow[]
}

/**
 * Una entrega sin precio no entra en el total del día. Los pagos sí, porque son montos.
 * La deuda no se suma: es de cada proveedor y no se puede juntar entre varios.
 */
function groupVisitsByDay(visits: VisitRow[]): DayGroup[] {
  const groups = new Map<string, DayGroup>()
  for (const row of visits) {
    const ymd = utcToLocalYmd(row.delivery.createdAt)
    let group = groups.get(ymd)
    if (!group) {
      group = {
        ymd,
        label: toVisitDayLabel(row.delivery.createdAt),
        total: 0,
        paid: 0,
        unpriced: 0,
        visits: [],
      }
      groups.set(ymd, group)
    }
    const cost = visitCost(row.delivery.lines)
    if (cost > 0) group.total += cost
    else group.unpriced += 1
    // Lo que se pagó de verdad: la mercadería y la deuda vieja, como lo cuenta la cajera.
    group.paid += row.delivery.paid
    group.visits.push(row)
  }
  return [...groups.values()].sort((a, b) => b.ymd.localeCompare(a.ymd))
}

function daySummary(label: string, visits: number, unpriced: number): string {
  const visitText = visits === 1 ? '1 visita' : `${visits} visitas`
  if (unpriced <= 0) return `${label} · ${visitText}`
  const missingText = unpriced === 1 ? '1 sin precio' : `${unpriced} sin precio`
  return `${label} · ${visitText} · ${missingText}`
}

function DayChevron({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform duration-150 ease-out ${open ? 'rotate-90' : ''}`}
    >
      <path
        d="M6 3.5 11 8 6 12.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

const VISIT_GRID = 'grid w-full min-w-0 grid-cols-[calc(4.25rem*var(--letter))_minmax(calc(7.25rem*var(--letter)),1.4fr)_minmax(calc(5.5rem*var(--letter)),0.8fr)_minmax(calc(7rem*var(--letter)),0.9fr)_minmax(calc(6.25rem*var(--letter)),1fr)_minmax(calc(6.25rem*var(--letter)),0.8fr)_minmax(calc(7rem*var(--letter)),0.9fr)] gap-x-3 xl:gap-x-4'

/** Un pago de cero es un dato: se muestra $0. */
function PaidCell({ paid }: { paid: number }) {
  return (
    <span className="min-w-0 truncate text-right text-sm tabular-nums text-muted" title={formatARS(paid)}>{formatARS(paid)}</span>
  )
}

/** Negativo es plata a favor del local. */
function debtText(balance: number): string {
  return balance < 0 ? `A favor ${formatARS(-balance)}` : formatARS(balance)
}

/**
 * Deuda total con el proveedor en el local, guardada al cargar la visita.
 * Las visitas de antes no la tienen. Sin internet se guardó «sin confirmar».
 */
function DebtCell({ balance, confirmed, strong = false }: { balance: number | null; confirmed: boolean; strong?: boolean }) {
  if (balance == null) {
    return (
      <span className="min-w-0 truncate text-right text-sm text-subtle" title="Visita cargada antes de que se guardara la deuda">—</span>
    )
  }
  const text = debtText(balance)
  const tone = strong ? 'font-semibold text-ink' : 'text-muted'
  return (
    <span className="flex min-w-0 flex-col items-end text-right text-sm tabular-nums">
      <span className={`max-w-full ${tone}`} title={text}>{text}</span>
      {!confirmed && (
        <span className="max-w-full truncate text-2xs text-warning" title="Se cargó sin internet: el saldo no estaba confirmado">
          sin confirmar
        </span>
      )}
    </span>
  )
}

function MediaResPaidEditor({
  line,
  onSaved,
}: {
  line: MerchIntakeLineSnapshot
  onSaved: () => void
}) {
  const priced = line.moneyRole !== 'none' && line.costTotal > 0
  const [raw, setRaw] = useState(() => (priced ? formatNumericInputValue(String(line.costTotal)) : ''))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setRaw(priced ? formatNumericInputValue(String(line.costTotal)) : '')
    setError(null)
  }, [line.id, line.costTotal, line.moneyRole, priced])

  async function save(): Promise<void> {
    const parsed = parseNumericInput(raw)
    setSaving(true)
    setError(null)
    const result = await window.hw.setMediaResDeliveryPaid({
      lineId: line.id,
      amount: parsed != null && parsed > 0 ? parsed : null,
    })
    setSaving(false)
    if (!result.ok) {
      setError(result.error ?? 'No se pudo guardar el monto.')
      return
    }
    onSaved()
  }

  return (
    <div className="space-y-1">
      <label className="block space-y-1">
        <span className="text-xs text-muted">Monto pagado por la entrega</span>
        <NumericInput
          value={raw}
          onChange={setRaw}
          disabled={saving}
          className="w-full rounded-lg border border-line bg-app px-3 py-2 text-sm text-ink"
        />
      </label>
      <p className="text-xs text-muted">{priced ? 'Costo informado. No sale de caja.' : 'Sin precio. No sale de caja.'}</p>
      {error && <p className="truncate text-xs text-danger" title={error}>{error}</p>}
      <Button variant="secondary" disabled={saving} onClick={() => { void save() }}>
        Guardar monto
      </Button>
    </div>
  )
}

export default function IngresosScreen({ onBack, onLogout, canPriceMediaRes, focusVisit = null, canManageDebt = false, sessionStoreId, onFocusVisit, initialStoreId }: Props) {
  const [weekOffset, setWeekOffset] = useState(() => focusVisit ? weekOffsetFor(focusVisit.createdAt) : 0)
  const [storeIdFilter, setStoreIdFilter] = useState(() => focusVisit ? 'all' : (initialStoreId ?? 'all'))
  const focusVisitId = focusVisit?.id ?? null
  const seenFocusVisitId = useRef(focusVisitId)
  const [providerFilter, setProviderFilter] = useState('all')
  const [stores, setStores] = useState<StoreRow[]>([])
  const [book, setBook] = useState<MerchWeekBookResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set(focusVisit ? [focusVisit.id] : []))
  const [openDays, setOpenDays] = useState<Set<string>>(() => new Set())
  const [revision, setRevision] = useState(0)
  /** Cuenta del proveedor abierta encima de esta pantalla (sin pasar a Proveedores). */
  const [account, setAccount] = useState<{ providerId: string; providerName: string; storeId?: string } | null>(null)

  const week = mondayWeekRange(weekOffset)
  const weekTitle = formatWeekRangeLabel(week.startYmd, week.endInclusiveYmd)

  useEffect(() => {
    if (focusVisit && focusVisitId !== seenFocusVisitId.current) {
      setStoreIdFilter('all')
      setWeekOffset(weekOffsetFor(focusVisit.createdAt))
    }
    seenFocusVisitId.current = focusVisitId
  }, [focusVisit, focusVisitId])

  useEffect(() => {
    void window.hw.getStores().then(result => {
      if (result.ok) setStores(result.data)
    })
  }, [])

  useEffect(() => {
    setBook(null)
    setOpenKeys(new Set(focusVisit ? [focusVisit.id] : []))
  }, [weekOffset, storeIdFilter, focusVisit])

  useEffect(() => {
    if (!book || providerFilter === 'all') return
    const keys = book.providers.map(provider => providerKey(provider.providerId, provider.providerName))
    if (!keys.includes(providerFilter)) setProviderFilter('all')
  }, [book, providerFilter])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    void window.hw.listMerchWeek({ weekOffset, storeIdFilter }).then(result => {
      if (cancelled) return
      setLoading(false)
      if (!result.ok) {
        setError(result.error)
        setBook(null)
        return
      }
      setBook(result.data)
    })
    return () => { cancelled = true }
  }, [weekOffset, storeIdFilter, revision])

  function changeWeek(next: number) {
    const clamped = Math.max(MIN_WEEK_OFFSET, Math.min(0, next))
    if (clamped === weekOffset) return
    setWeekOffset(clamped)
  }

  function toggleDay(ymd: string) {
    setOpenDays(current => {
      const next = new Set(current)
      if (next.has(ymd)) next.delete(ymd)
      else next.add(ymd)
      return next
    })
  }

  function toggleVisit(id: string) {
    setOpenKeys(current => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const visits = useMemo(() => {
    const rows: VisitRow[] = []
    for (const provider of book?.providers ?? []) {
      const key = providerKey(provider.providerId, provider.providerName)
      if (providerFilter !== 'all' && key !== providerFilter) continue
      for (const delivery of provider.deliveries) {
        rows.push({
          providerId: provider.providerId,
          providerName: provider.providerName,
          delivery,
        })
      }
    }
    rows.sort((a, b) => b.delivery.createdAt.localeCompare(a.delivery.createdAt))
    return rows
  }, [book, providerFilter])

  const dayGroups = useMemo(() => groupVisitsByDay(visits), [visits])
  const daySignature = dayGroups.map(day => day.ymd).join('|')

  useEffect(() => {
    if (focusVisit) {
      const ymd = utcToLocalYmd(focusVisit.createdAt)
      if (daySignature.split('|').includes(ymd)) {
        setOpenDays(new Set([ymd]))
        setOpenKeys(current => new Set(current).add(focusVisit.id))
        return
      }
    }
    const newest = daySignature.split('|')[0] ?? ''
    setOpenDays(newest ? new Set([newest]) : new Set())
  }, [daySignature, focusVisit])

  return (
    <div className="flex h-full flex-1 flex-col overflow-hidden bg-app text-ink">
      <AdminSectionHeader
        title="Mercadería recibida"
        subtitle="Qué entró y cuánto costó"
        onBack={onBack}
        onLogout={onLogout}
      />

      <div className="flex-1 overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable]">
        <div className="mx-auto w-full max-w-[1600px] space-y-5 px-6 py-5">
          <div className="grid gap-3 sm:grid-cols-2">
            {stores.length > 0 && (
              <div className="min-w-0">
                <label className="mb-1 block text-xs text-muted" htmlFor="ingresos-store">Local</label>
                <HistoryStoreSelect
                  id="ingresos-store"
                  stores={stores}
                  value={storeIdFilter}
                  onChange={setStoreIdFilter}
                />
              </div>
            )}
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-muted" htmlFor="ingresos-provider">Proveedor</label>
              <select
                id="ingresos-provider"
                value={providerFilter}
                onChange={event => setProviderFilter(event.target.value)}
                className="h-9 w-full rounded-lg border border-line bg-input px-2 text-sm text-ink focus:border-line-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <option value="all">Todos</option>
                {(book?.providers ?? []).map(provider => {
                  const key = providerKey(provider.providerId, provider.providerName)
                  return (
                    <option key={key} value={key}>{provider.providerName}</option>
                  )
                })}
              </select>
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => changeWeek(weekOffset - 1)}
              disabled={weekOffset <= MIN_WEEK_OFFSET}
            >
              ← Anterior
            </Button>
            <p className="min-w-0 flex-1 truncate text-center text-xs text-muted" title={weekTitle}>
              {weekTitle}
              {weekOffset === 0 ? ' (actual)' : ''}
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => changeWeek(weekOffset + 1)}
              disabled={weekOffset === 0}
            >
              Siguiente →
            </Button>
          </div>

          {book?.warning && (
            <p className="rounded-xl border border-line bg-panel px-4 py-3 text-sm text-ink">
              {book.warning}
            </p>
          )}

          {error && (
            <p className="py-8 text-center text-sm text-danger">{error}</p>
          )}

          {loading && !error && (
            <p className="py-8 text-center text-sm text-muted">Cargando…</p>
          )}

          {book && !error && visits.length === 0 && (
            <p className="py-8 text-center text-sm text-muted">No hay visitas en este filtro.</p>
          )}

          {book && !error && visits.length > 0 && (
            <div className={`${VISIT_GRID} gap-y-2`}>
                <div className="col-span-7 grid min-w-0 grid-cols-subgrid items-end px-4 text-xs text-muted">
                  <span>Hora</span>
                  <span className="min-w-0 truncate">Proveedor</span>
                  <span className="min-w-0 truncate">Local</span>
                  <span className="min-w-0 truncate text-right" title="Deuda con el proveedor antes de la visita">Deuda anterior</span>
                  <span className="min-w-0 truncate text-right" title="Mercadería que entró">Entró</span>
                  <span className="min-w-0 truncate text-right" title="Todo lo que se le pagó, también lo que fue a deuda vieja">Se pagó</span>
                  <span className="min-w-0 truncate text-right" title="Deuda con el proveedor después de la visita">Deuda que queda</span>
                </div>
                {dayGroups.map((day, index) => {
                  const dayOpen = openDays.has(day.ymd)
                  const dayTotal = priceText(day.total)
                  const summary = daySummary(day.label, day.visits.length, day.unpriced)
                  return (
                    <div
                      key={day.ymd}
                      className={`col-span-7 grid grid-cols-subgrid ${dayOpen ? 'gap-y-3' : ''} ${index > 0 ? 'mt-8' : ''}`}
                    >
                      <button
                        type="button"
                        className="col-span-7 grid grid-cols-subgrid items-center border-y border-line-strong bg-app px-4 py-3 text-left hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
                        aria-expanded={dayOpen}
                        onClick={() => toggleDay(day.ymd)}
                      >
                        <span className="col-span-4 flex min-w-0 items-center gap-2">
                          <DayChevron open={dayOpen} />
                          <span className="min-w-0 truncate text-base font-semibold text-ink" title={summary}>{summary}</span>
                        </span>
                        <span className={`min-w-0 truncate text-right text-sm font-semibold tabular-nums ${day.total > 0 ? 'text-ink' : 'text-muted'}`} title={dayTotal}>
                          {dayTotal}
                        </span>
                        <PaidCell paid={day.paid} />
                        <span aria-hidden="true" />
                      </button>
                      {dayOpen && day.visits.map(({ providerId, providerName, delivery }) => {
                  const open = openKeys.has(delivery.id)
                  const total = visitCost(delivery.lines)
                  const totalLabel = delivery.revision?.voided ? 'Anulada' : priceText(total)
                  const originalTotal = delivery.revision?.originalTotal
                  const beforeTotal = originalTotal != null && originalTotal !== total ? originalTotal : null
                  const when = toVisitTime(delivery.createdAt)
                  const accountLabel = `Ver cuenta de ${providerName}`
                  return (
                    <div key={delivery.id} className="col-span-7 grid min-w-0 grid-cols-subgrid overflow-hidden rounded-2xl border border-line bg-panel">
                      <div
                        className={`col-span-7 grid min-w-0 grid-cols-subgrid items-center px-4 py-3 hover:bg-hover ${open ? 'rounded-t-2xl' : 'rounded-2xl'}`}
                        onClick={() => toggleVisit(delivery.id)}
                      >
                        <button
                          type="button"
                          className="flex min-w-0 items-center gap-1 text-left text-sm text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                          aria-expanded={open}
                          aria-label={open ? `Cerrar visita de ${providerName}` : `Abrir visita de ${providerName}`}
                          onClick={event => {
                            event.stopPropagation()
                            toggleVisit(delivery.id)
                          }}
                        >
                          <DayChevron open={open} />
                          <span className="truncate">{when}</span>
                        </button>
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-2">
                            <p className="min-w-0 line-clamp-2 flex-1 break-words text-sm font-semibold text-ink" title={providerName}>{providerName}</p>
                            {delivery.revision && <VisitRevisionBadge revision={delivery.revision} />}
                          </div>
                          {providerId && (
                            <button
                              type="button"
                              className="mt-0.5 block max-w-full truncate text-left text-xs text-accent hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                              aria-label={accountLabel}
                              title={accountLabel}
                              onClick={event => {
                                event.stopPropagation()
                                setAccount({ providerId, providerName, storeId: storeIdFilter === 'all' ? sessionStoreId : storeIdFilter })
                              }}
                            >
                              Ver cuenta
                            </button>
                          )}
                        </div>
                        <span className="line-clamp-2 min-w-0 break-words text-sm text-muted" title={delivery.storeName}>
                          {delivery.storeName}
                        </span>
                        <DebtCell balance={delivery.debtBefore} confirmed={delivery.debtConfirmed} />
                        <span className="flex min-w-0 flex-col items-end text-right text-sm tabular-nums">
                          {beforeTotal != null && (
                            <span className="max-w-full truncate text-2xs text-subtle line-through" title={`Antes: ${formatARS(beforeTotal)}`}>
                              {formatARS(beforeTotal)}
                            </span>
                          )}
                          <span className={`max-w-full truncate ${total > 0 ? 'text-ink' : 'text-muted'}`} title={totalLabel}>
                            {totalLabel}
                          </span>
                        </span>
                        <PaidCell paid={delivery.paid} />
                        <DebtCell balance={delivery.debtAfter} confirmed={delivery.debtConfirmed} strong />
                      </div>
                      {open && (
                        <div className="col-span-7 space-y-3 border-t border-line px-4 py-3">
                          <p className="min-w-0 truncate text-xs text-muted" title={delivery.createdByName}>
                            Recibió {delivery.createdByName}
                          </p>
                          {delivery.oldDebtSettled > 0 && (
                            <p className="text-sm text-muted">
                              De lo pagado, <span className="font-semibold tabular-nums text-ink">{formatARS(delivery.oldDebtSettled)}</span> fue a deuda vieja.
                            </p>
                          )}
                          {delivery.revision && <VisitRevisionNote revision={delivery.revision} />}
                          <div className="grid w-full min-w-0 grid-cols-[minmax(0,1.4fr)_minmax(0,0.6fr)_minmax(0,0.7fr)_minmax(0,0.7fr)] gap-x-6 gap-y-2">
                            <span className="text-xs text-muted">Producto</span>
                            <span className="text-xs text-muted">Cantidad</span>
                            <span className="text-right text-xs text-muted">Precio</span>
                            <span className="text-right text-xs text-muted">Subtotal</span>
                            {visitLineChanges(delivery).map(change => {
                              if (change.kind === 'removed') {
                                return <StruckVisitLine key={`antes-${change.before.id}`} line={change.before} />
                              }
                              const line = change.line
                              const qty = visitQtyWithPieces(line)
                              const unit = unitPriceText(line)
                              const subtotal = priceText(line.costTotal)
                              return (
                                <Fragment key={line.id}>
                                  {change.kind === 'changed' && <StruckVisitLine line={change.before} />}
                                  <div className="col-span-4 grid grid-cols-subgrid items-baseline">
                                    <span className="min-w-0 truncate text-sm text-ink" title={line.rubroName}>{line.rubroName}</span>
                                    <span className="min-w-0 truncate text-sm tabular-nums text-muted" title={qty || '—'}>{qty || '—'}</span>
                                    <span className={`min-w-0 truncate text-right text-sm tabular-nums ${line.unitCost > 0 ? 'text-ink' : 'text-muted'}`} title={unit}>{unit}</span>
                                    <span className={`min-w-0 truncate text-right text-sm tabular-nums ${line.costTotal > 0 ? 'text-ink' : 'text-muted'}`} title={subtotal}>{subtotal}</span>
                                    {canPriceMediaRes && isAdminPricedPieceLine(line) && (
                                      <div className="col-span-4 pt-1">
                                        <MediaResPaidEditor line={line} onSaved={() => setRevision(value => value + 1)} />
                                      </div>
                                    )}
                                  </div>
                                </Fragment>
                              )
                            })}
                          </div>
                          {delivery.notes?.trim() && (
                            <p className="max-w-xl text-sm text-muted" title={delivery.notes}>
                              {delivery.notes}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
                    </div>
                  )
                })}
            </div>
          )}
        </div>
      </div>

      {account && (
        <ProviderDebtHistoryModal
          provider={{ id: account.providerId, name: account.providerName, total: 0, perStore: [], confirmed: true }}
          initialStoreId={account.storeId}
          canManageDebt={canManageDebt}
          payFromShift={canManageDebt && initialStoreId != null}
          onClose={() => setAccount(null)}
          onSettled={() => setRevision(value => value + 1)}
          onOpenVisit={onFocusVisit ? visit => {
            setAccount(null)
            onFocusVisit(visit)
          } : undefined}
        />
      )}
    </div>
  )
}
