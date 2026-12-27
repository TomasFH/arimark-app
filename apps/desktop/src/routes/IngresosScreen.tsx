/**
 * Mercadería recibida: las visitas de la semana a la izquierda, por día, y la elegida
 * a la derecha con la cuenta del proveedor y el precio de cada producto.
 * La cajera entra en solo lectura y el proceso principal ya le sacó el monto de la media res.
 * Una semana en pantalla. No precarga las vecinas.
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import {
  formatMerchCostUnit,
  formatKg3,
  formatMerchVisitQty,
  formatWeekRangeLabel,
  isAdminPricedPieceLine,
  isDelanteroLine,
  mondayWeekContaining,
  merchVisitLineChanges,
  mondayWeekRange,
  type MerchVisitLineChange,
  type MerchWeekDelivery,
} from '@carniceria/shared'
import type { MerchIntakeLineSnapshot } from '@carniceria/shared'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import HistoryStoreSelect from '../components/HistoryStoreSelect'
import PiecePriceField, { piecesText, savePiecePrice, type SavePiecePrice } from '../components/PiecePriceField'
import { Button } from '../components/ui'
import VisitRevisionNote, { VisitRevisionBadge } from '../components/VisitRevisionNote'
import ProviderDebtHistoryModal from '../components/ProviderDebtHistoryModal'
import { formatARS, toVisitDayLabel, toVisitTime, utcToLocalYmd } from '../lib/datetime'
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
    ? `${formatARS(line.unitCost)}${line.costUnit ? ` ${formatMerchCostUnit(line.costUnit, line.packLabel)}` : ''}`
    : 'sin precio'
}

/** Renglones de la visita; si se corrigió, con los de antes para tacharlos. */
function visitLineChanges(delivery: MerchWeekDelivery): MerchVisitLineChange[] {
  const before = delivery.revision?.originalLines
  if (!before) return delivery.lines.map(line => ({ kind: 'same', line }))
  return merchVisitLineChanges(before, delivery.lines)
}

/** Medias reses y piezas: además del total, el peso de cada una (lo que más miran los jefes). */
function VisitQty({ line }: { line: MerchIntakeLineSnapshot }) {
  const pieces = line.template === 'pieces_weight' && line.weightsKg.length > 1 && line.weightsKg.length === line.count
  if (!pieces) return <>{formatMerchVisitQty(line) || '—'}</>
  const total = line.weightsKg.reduce((sum, kg) => sum + kg, 0)
  return (
    <>
      <span className="block text-ink">{`${line.count} u · ${formatKg3(total)}`}</span>
      <span className="block text-xs leading-5">
        {line.weightsKg.map(kg => formatKg3(kg).replace(' kg', '')).join(' · ')}
      </span>
    </>
  )
}

/** Renglón como era antes de la corrección: gris y tachado. */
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
        visits: [],
      }
      groups.set(ymd, group)
    }
    group.total += visitCost(row.delivery.lines)
    // Lo que se pagó de verdad: la mercadería y la deuda vieja, como lo cuenta la cajera.
    group.paid += row.delivery.paid
    group.visits.push(row)
  }
  return [...groups.values()].sort((a, b) => b.ymd.localeCompare(a.ymd))
}

/** Alguna media res o delantero sin el precio que cargan los jefes. */
function missingPiecePrice(delivery: MerchWeekDelivery): boolean {
  return !delivery.revision?.voided
    && delivery.lines.some(line => isAdminPricedPieceLine(line) && line.costTotal <= 0)
}

/** Negativo es plata a favor del local. */
function debtText(balance: number): string {
  return balance < 0 ? `A favor ${formatARS(-balance)}` : formatARS(balance)
}

/** Un número de la cuenta de la visita, con su nombre arriba. */
function Figure({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted" title={hint}>{label}</dt>
      <dd className="mt-0.5 min-w-0 break-words text-lg tabular-nums leading-tight">{children}</dd>
    </div>
  )
}

/**
 * Deuda total con el proveedor en el local, guardada al cargar la visita.
 * Las visitas de antes no la tienen. Sin internet se guardó «sin confirmar».
 */
function DebtValue({ balance, confirmed, strong = false }: { balance: number | null; confirmed: boolean; strong?: boolean }) {
  if (balance == null) {
    return <span className="text-subtle" title="Visita cargada antes de que se guardara la deuda">—</span>
  }
  const text = debtText(balance)
  return (
    <>
      <span className={strong ? 'font-semibold text-ink' : 'text-ink'} title={text}>{text}</span>
      {!confirmed && (
        <span className="block text-xs text-warning" title="Se cargó sin internet: el saldo no estaba confirmado">
          sin confirmar
        </span>
      )}
    </>
  )
}

function WeekButton({ label, next = false, disabled, onClick }: { label: string; next?: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <Button variant="secondary" size="sm" className="!px-2" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
      <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" aria-hidden>
        <path d={next ? 'M8 5l5 5-5 5' : 'M12 5l-5 5 5 5'} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </Button>
  )
}

/** Una visita de la lista: quién, cuánto entró y, abajo, la hora y el local. */
function VisitListRow({ row, active, showStore, warnMissing, onSelect, rowRef }: {
  row: VisitRow
  active: boolean
  showStore: boolean
  warnMissing: boolean
  onSelect: () => void
  rowRef?: Ref<HTMLButtonElement>
}) {
  const { providerName, delivery } = row
  const total = visitCost(delivery.lines)
  const voided = delivery.revision?.voided === true
  const missing = warnMissing && missingPiecePrice(delivery)
  const time = toVisitTime(delivery.createdAt)
  return (
    <li>
      <button
        ref={rowRef}
        type="button"
        aria-current={active ? 'true' : undefined}
        onClick={onSelect}
        className={`block w-full min-w-0 border-l-4 px-4 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
          active ? 'border-accent bg-hover' : 'border-transparent hover:bg-hover'
        }`}
      >
        <span className="flex min-w-0 items-baseline gap-3">
          <span className={`line-clamp-2 min-w-0 flex-1 break-words text-sm font-medium ${voided ? 'text-muted line-through' : 'text-ink'}`} title={providerName}>
            {providerName}
          </span>
          {missing ? (
            <span className="shrink-0 rounded bg-warning-soft px-1.5 py-0.5 text-xs font-semibold text-warning">Falta el precio</span>
          ) : (
            <span className={`shrink-0 text-sm tabular-nums ${voided ? 'text-subtle line-through' : total > 0 ? 'font-semibold text-ink' : 'text-muted'}`}>
              {priceText(total)}
            </span>
          )}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-xs text-muted">
            {showStore ? `${time} · ${delivery.storeName}` : time}
          </span>
          {delivery.revision && <VisitRevisionBadge revision={delivery.revision} />}
        </span>
      </button>
    </li>
  )
}

/** La visita elegida: quién la recibió, la cuenta del proveedor y los productos. */
function VisitDetail({ row, canPriceMediaRes, onAccount, onSavePrice }: {
  row: VisitRow
  canPriceMediaRes: boolean
  onAccount: (() => void) | null
  onSavePrice: SavePiecePrice
}) {
  const { providerName, delivery } = row
  const total = visitCost(delivery.lines)
  const originalTotal = delivery.revision?.originalTotal
  const beforeTotal = originalTotal != null && originalTotal !== total ? originalTotal : null
  const caption = `${toVisitDayLabel(delivery.createdAt)} · ${toVisitTime(delivery.createdAt)} · ${delivery.storeName} · Recibió ${delivery.createdByName}`
  const canPrice = canPriceMediaRes && !delivery.revision?.voided
  const pricedByOwners = canPrice && delivery.lines.some(isAdminPricedPieceLine)
  return (
    <>
      <div className="flex shrink-0 items-start gap-4 border-b border-line px-5 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 break-words text-lg font-semibold text-ink" title={providerName}>{providerName}</h2>
          <p className="break-words text-sm text-muted">{caption}</p>
        </div>
        {onAccount && (
          <Button variant="secondary" size="sm" className="shrink-0" aria-label={`Ver cuenta de ${providerName}`} onClick={onAccount}>
            Ver cuenta
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4 [scrollbar-gutter:stable]">
        {delivery.revision && <VisitRevisionNote revision={delivery.revision} />}

        <div>
          {/* De a pares: si no entran las cuatro en un renglón, quedan dos y dos. */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(calc(14rem*var(--letter)),1fr))] gap-x-4 gap-y-3">
            <dl className="grid min-w-0 grid-cols-2 gap-x-4">
              <Figure label="Deuda anterior" hint="Deuda con el proveedor antes de la visita">
                <DebtValue balance={delivery.debtBefore} confirmed={delivery.debtConfirmed} />
              </Figure>
              <Figure label="Entró" hint="Mercadería que entró">
                {beforeTotal != null && (
                  <span className="block text-xs text-subtle line-through" title={`Antes: ${formatARS(beforeTotal)}`}>
                    {formatARS(beforeTotal)}
                  </span>
                )}
                <span className={total > 0 ? 'text-ink' : 'text-muted'}>
                  {delivery.revision?.voided ? 'Anulada' : priceText(total)}
                </span>
              </Figure>
            </dl>
            <dl className="grid min-w-0 grid-cols-2 gap-x-4">
              <Figure label="Se pagó" hint="Todo lo que se le pagó, también lo que fue a deuda vieja">
                <span className="text-ink" title={formatARS(delivery.paid)}>{formatARS(delivery.paid)}</span>
              </Figure>
              <Figure label="Deuda que queda" hint="Deuda con el proveedor después de la visita">
                <DebtValue balance={delivery.debtAfter} confirmed={delivery.debtConfirmed} strong />
              </Figure>
            </dl>
          </div>
          {delivery.oldDebtSettled > 0 && (
            <p className="mt-2 text-sm text-muted">
              De lo pagado, <span className="font-semibold tabular-nums text-ink">{formatARS(delivery.oldDebtSettled)}</span> fue a deuda vieja.
            </p>
          )}
        </div>

        <div className="grid w-full min-w-0 grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(min-content,0.8fr)] gap-x-5">
          <div className="col-span-4 grid grid-cols-subgrid pb-1.5 text-xs text-muted">
            <span>Producto</span>
            <span>Cantidad</span>
            <span className="text-right">Precio</span>
            <span className="text-right">Subtotal</span>
          </div>
          {visitLineChanges(delivery).map(change => {
            if (change.kind === 'removed') {
              return <StruckVisitLine key={`antes-${change.before.id}`} line={change.before} />
            }
            const line = change.line
            const byOwners = canPrice && isAdminPricedPieceLine(line)
            return (
              <Fragment key={line.id}>
                {change.kind === 'changed' && <StruckVisitLine line={change.before} />}
                <div className="col-span-4 grid grid-cols-subgrid items-baseline border-t border-line py-2">
                  <span className="min-w-0 break-words text-sm text-ink">{line.rubroName}</span>
                  <span className="min-w-0 break-words text-sm tabular-nums text-muted"><VisitQty line={line} /></span>
                  <span className={`min-w-0 break-words text-right text-sm tabular-nums ${line.unitCost > 0 ? 'text-ink' : 'text-muted'}`}>
                    {byOwners && line.unitCost <= 0 ? '—' : unitPriceText(line)}
                  </span>
                  <span className={`text-right text-sm tabular-nums ${line.costTotal > 0 ? 'text-ink' : 'text-muted'}`}>
                    {byOwners
                      ? (
                        <PiecePriceField
                          lineId={line.id}
                          cost={line.costTotal}
                          providerName={providerName}
                          pieces={piecesText(isDelanteroLine(line) ? 'delantero' : 'media_res', line.count)}
                          day={toVisitDayLabel(delivery.createdAt)}
                          kg={line.netKg}
                          onSave={onSavePrice}
                        />
                      )
                      : priceText(line.costTotal)}
                  </span>
                </div>
              </Fragment>
            )
          })}
        </div>
        {pricedByOwners && (
          <p className="text-xs text-muted">Las medias reses y el delantero los pagan los jefes: no salen de la caja.</p>
        )}
        {delivery.notes?.trim() && (
          <p className="max-w-xl whitespace-pre-line break-words text-sm text-muted">{delivery.notes}</p>
        )}
      </div>
    </>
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
  /** Sin elección (o si ya no está en la lista) se muestra la visita más nueva. */
  const [selectedId, setSelectedId] = useState<string | null>(focusVisitId)
  const focusRowRef = useRef<HTMLButtonElement>(null)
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
    setSelectedId(focusVisitId)
  }, [weekOffset, storeIdFilter, focusVisitId])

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

  /** El precio recién guardado se ve sin volver a leer la semana de la nube. */
  function applyPrice(lineId: string, costTotal: number) {
    setBook(current => current && {
      ...current,
      providers: current.providers.map(provider => ({
        ...provider,
        deliveries: provider.deliveries.map(delivery => ({
          ...delivery,
          lines: delivery.lines.map(line => (line.id === lineId
            ? { ...line, costTotal, unitCost: 0, costUnit: null, moneyRole: costTotal > 0 ? 'informed' as const : 'none' as const }
            : line)),
        })),
      })),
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
  const selected = visits.find(row => row.delivery.id === selectedId) ?? visits[0] ?? null
  const showStore = storeIdFilter === 'all' && stores.length > 1

  // «Ver visita» puede caer en un día que quedó más abajo en la lista.
  const focusLoaded = focusVisitId != null && visits.some(row => row.delivery.id === focusVisitId)
  useEffect(() => {
    if (focusLoaded) focusRowRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [focusLoaded, focusVisitId])

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-app text-ink">
      <AdminSectionHeader
        title="Mercadería recibida"
        subtitle="Qué entró y cuánto costó"
        onBack={onBack}
        onLogout={onLogout}
        actions={stores.length > 0 && (
          <div className="w-[calc(13rem*var(--letter))]">
            <label className="sr-only" htmlFor="ingresos-store">Local</label>
            <HistoryStoreSelect id="ingresos-store" stores={stores} value={storeIdFilter} onChange={setStoreIdFilter} />
          </div>
        )}
      />

      <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col px-4 py-4">
        {book?.warning && (
          <p className="mb-3 shrink-0 rounded-xl border border-line bg-panel px-4 py-3 text-sm text-ink">{book.warning}</p>
        )}
        <div className="flex min-h-0 flex-1 gap-4">
          <aside className="flex min-h-0 w-[clamp(21rem*var(--letter),34%,30rem*var(--letter))] shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-panel" aria-label="Visitas de la semana">
            <div className="shrink-0 space-y-2 border-b border-line p-3">
              <div className="flex min-w-0 items-center gap-2">
                <WeekButton label="Semana anterior" disabled={weekOffset <= MIN_WEEK_OFFSET} onClick={() => changeWeek(weekOffset - 1)} />
                <p className="min-w-0 flex-1 text-center text-sm text-ink">
                  {weekTitle}
                  {weekOffset === 0 && <span className="text-muted"> (actual)</span>}
                </p>
                <WeekButton label="Semana siguiente" next disabled={weekOffset === 0} onClick={() => changeWeek(weekOffset + 1)} />
              </div>
              <label className="sr-only" htmlFor="ingresos-provider">Proveedor</label>
              <select
                id="ingresos-provider"
                value={providerFilter}
                onChange={event => setProviderFilter(event.target.value)}
                className="h-9 w-full rounded-lg border border-line bg-input px-2 text-sm text-ink focus:border-line-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <option value="all">Todos los proveedores</option>
                {(book?.providers ?? []).map(provider => {
                  const key = providerKey(provider.providerId, provider.providerName)
                  return (
                    <option key={key} value={key}>{provider.providerName}</option>
                  )
                })}
              </select>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
              {error && <p className="px-4 py-8 text-center text-sm text-danger-ink">{error}</p>}
              {loading && !book && !error && <p className="px-4 py-8 text-center text-sm text-muted">Cargando…</p>}
              {book && !error && visits.length === 0 && (
                <p className="px-4 py-8 text-center text-sm text-muted">No hay visitas en esta semana.</p>
              )}
              {!error && dayGroups.map(day => (
                <section key={day.ymd} aria-label={day.label}>
                  <div className="sticky top-0 z-10 border-y border-line bg-app px-4 py-2">
                    <h3 className="text-sm font-semibold text-ink">{day.label}</h3>
                    <p className="text-xs tabular-nums text-muted">
                      {`Entró ${formatARS(day.total)} · Se pagó ${formatARS(day.paid)}`}
                    </p>
                  </div>
                  <ul className="divide-y divide-line">
                    {day.visits.map(row => (
                      <VisitListRow
                        key={row.delivery.id}
                        row={row}
                        active={row === selected}
                        showStore={showStore}
                        warnMissing={canPriceMediaRes}
                        onSelect={() => setSelectedId(row.delivery.id)}
                        rowRef={row.delivery.id === focusVisitId ? focusRowRef : undefined}
                      />
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </aside>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-panel" aria-label="Visita elegida">
            {selected && !error ? (
              <VisitDetail
                key={selected.delivery.id}
                row={selected}
                canPriceMediaRes={canPriceMediaRes}
                onAccount={selected.providerId ? () => setAccount({
                  providerId: selected.providerId!,
                  providerName: selected.providerName,
                  storeId: storeIdFilter === 'all' ? sessionStoreId : storeIdFilter,
                }) : null}
                onSavePrice={(lineId, amount) => savePiecePrice(lineId, amount, applyPrice)}
              />
            ) : (
              <p className="m-auto px-6 text-sm text-muted">Acá se ve la visita que elijas.</p>
            )}
          </section>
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
