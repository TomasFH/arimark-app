/**
 * El detalle de cada tipo de mercadería del Resumen (el panel de la derecha).
 * Una tabla por tipo: una fila por ingreso, sin desplegables, para que aguante un mes entero.
 */
import { useState, type ReactNode } from 'react'
import {
  civilYmd,
  formatKg3,
  storeTransferLabel,
  type ChickenVisit,
  type MediaResVisit,
} from '@carniceria/shared'
import PiecePriceField from '../../components/PiecePriceField'
import TransferStatusTag from '../../components/TransferStatusTag'
import { cx } from '../../components/ui'
import { formatARS, toLocalTime } from '../../lib/datetime'
import { PAYMENT_LABELS } from '../../lib/paymentMethod'
import { transferQuantityText } from '../../lib/transferText'
import type { AdminSummaryResult, StoreTransferRow } from '../../types/hw-api'

type CeboEntry = NonNullable<AdminSummaryResult['cebo']>['entries'][number]

export interface SummaryCeboRow {
  storeId: string
  storeName: string
  seboKg: number
  bonesKg: number
  entries: CeboEntry[]
}

/** El título y las filas comparten columnas (subgrid): cada columna toma el ancho de su texto más largo. */
const ROW = 'col-span-full grid grid-cols-subgrid'
const HEAD = cx(ROW, 'px-2 pb-2 text-sm font-medium text-muted')
const LINE = cx(ROW, 'items-center border-t border-line px-2 py-2')

export function dayLabel(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`
}

function mediaResPriceText(cost: number | null | undefined): string {
  return cost != null && cost > 0 ? formatARS(cost) : 'sin precio'
}

/**
 * Los kilos de cada pieza, en columnas parejas que bajan de renglón. Van en gris
 * y con fondo propio: son el detalle, y no se tienen que confundir con el total.
 */
function PieceWeights({ visit }: { visit: MediaResVisit }) {
  if (visit.pieces.length === 0) return <span className="text-sm text-muted">—</span>
  return (
    <span className="grid grid-cols-[repeat(auto-fill,minmax(calc(2.75rem*var(--letter)),1fr))] gap-x-2 rounded-md bg-app px-2 py-1 text-sm leading-6 tabular-nums text-muted">
      {visit.pieces.map((piece, index) => (
        <span key={index}>{formatKg3(piece.kg).replace(' kg', '')}</span>
      ))}
    </span>
  )
}

/** 0 kg se muestra como «—»: en esa entrega no hubo de ese tipo. */
function ceboKgText(kg: number): string {
  return kg > 0 ? formatKg3(kg) : '—'
}

export function DetailFrame({
  title,
  summary,
  tools,
  children,
}: {
  title: string
  summary: string | null
  tools?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="min-w-0 rounded-xl border border-line bg-panel p-4">
      <div className="mb-4 flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold text-ink">{title}</h2>
          {summary && <p className="truncate text-sm text-muted" title={summary}>{summary}</p>}
        </div>
        {tools}
      </div>
      {children}
    </section>
  )
}

function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-sm text-muted">{text}</p>
}

/** El precio de la entrega. Los jefes lo cargan ahí mismo; con datos de prueba solo se ve. */
function PiecePrice({ visit, countLabel, onPriced }: {
  visit: MediaResVisit
  countLabel: string
  onPriced?: (lineId: string, costTotal: number) => void
}) {
  const lines = visit.prices ?? []
  if (!onPriced || lines.length === 0) {
    return (
      <span className={cx('text-base tabular-nums', visit.cost != null && visit.cost > 0 ? 'text-ink' : 'text-muted')}>
        {mediaResPriceText(visit.cost)}
      </span>
    )
  }
  return (
    <span className="flex flex-col items-end gap-1 text-base">
      {lines.map(line => {
        const unit = line.count === 1 ? countLabel.slice(0, -1) : countLabel
        const name = `${line.count} ${unit.toLowerCase()} de ${visit.providerName}, ${dayLabel(visit.ymd)}`
        return (
          <span key={line.lineId} className="flex max-w-full items-center gap-2">
            {/* Con más de un renglón hay que saber de cuáles es cada precio. */}
            {lines.length > 1 && <span className="text-sm text-muted">{line.count} u</span>}
            <PiecePriceField lineId={line.lineId} cost={line.cost} label={name} onSaved={onPriced} />
          </span>
        )
      })}
    </span>
  )
}

/** Medias reses y delantero: una fila por ingreso, con el peso de cada pieza. */
export function PiecesTable({
  visits,
  countLabel,
  emptyText,
  onPriced,
}: {
  visits: MediaResVisit[]
  countLabel: string
  emptyText: string
  /** Sin esto (datos de prueba) el precio no se puede cargar. */
  onPriced?: (lineId: string, costTotal: number) => void
}) {
  if (visits.length === 0) return <Empty text={emptyText} />
  const rows = [...visits].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return (
    <div
      className="grid grid-cols-[auto_minmax(calc(6rem*var(--letter)),1.3fr)_minmax(calc(6rem*var(--letter)),1fr)_auto_minmax(calc(9rem*var(--letter)),calc(17rem*var(--letter)))_auto_auto] gap-x-4 xl:gap-x-7"
    >
      <div className={HEAD}>
        <span>Día</span>
        <span>Proveedor</span>
        <span>Recibido por</span>
        <span className="text-center">{countLabel}</span>
        <span className="px-2">Peso de cada una (kg)</span>
        <span className="text-right">Kilos</span>
        <span className="text-right">Precio</span>
      </div>
      <ul className={ROW}>
        {rows.map(visit => {
          return (
            <li key={visit.id} className={LINE}>
              <span className="text-base font-medium tabular-nums text-ink">{dayLabel(visit.ymd)}</span>
              <span className="line-clamp-2 min-w-0 text-base leading-snug text-ink" title={visit.providerName}>{visit.providerName}</span>
              <span className="line-clamp-2 min-w-0 text-base leading-snug text-muted" title={visit.receivedByName}>{visit.receivedByName}</span>
              <span className="text-center text-base tabular-nums text-ink">{visit.count}</span>
              <span className="min-w-0"><PieceWeights visit={visit} /></span>
              <span className="whitespace-nowrap text-right text-base font-medium tabular-nums text-ink">{formatKg3(visit.kg)}</span>
              <span className="flex justify-end"><PiecePrice visit={visit} countLabel={countLabel} onPriced={onPriced} /></span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function ChickenTable({ rows }: { rows: ChickenVisit[] }) {
  if (rows.length === 0) return <Empty text="No hay pollo en este período." />
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] gap-x-4">
      <div className={HEAD}>
        <span>Día</span>
        <span>Proveedor</span>
        <span>Local</span>
        <span className="text-right">Cajones</span>
        <span className="text-right">Kilos brutos</span>
      </div>
      <ul className={ROW}>
        {rows.map(visit => {
          const storeLabel = visit.storeName?.trim() ?? ''
          return (
            <li key={visit.id} className={LINE}>
              <span className="text-base font-medium tabular-nums text-ink">{dayLabel(visit.ymd)}</span>
              <span className="min-w-0 truncate text-base text-ink" title={visit.providerName}>{visit.providerName}</span>
              <span className="text-base text-muted" title={storeLabel}>{storeLabel}</span>
              <span className="text-right text-base tabular-nums text-ink">{visit.crates}</span>
              <span className="text-right text-base font-medium tabular-nums text-ink">{formatKg3(visit.grossKg)}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Sebo y huesos: una fila por entrega; al tocarla, quién la cargó, el cobro y la nota. */
export function CeboTable({ cebo, showStore }: { cebo: SummaryCeboRow[]; showStore: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const deliveries = cebo
    .flatMap(row => row.entries.map(entry => ({ ...entry, storeName: row.storeName })))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  if (deliveries.length === 0) return <Empty text="No hay sebo ni huesos en este período." />
  const storesWithEntries = cebo.filter(row => row.entries.length > 0)
  return (
    <div
      className={cx(
        'grid gap-x-4',
        showStore ? 'grid-cols-[auto_minmax(0,1fr)_auto_auto]' : 'grid-cols-[minmax(0,1fr)_auto_auto]',
      )}
    >
      <div className={HEAD}>
        <span>Día</span>
        {showStore && <span>Local</span>}
        <span className="text-right">Sebo</span>
        <span className="text-right">Huesos</span>
      </div>
      <ul className={ROW}>
        {deliveries.map(entry => {
          const isOpen = open === entry.id
          const loaded = `${entry.createdByName ? `Cargó ${entry.createdByName}` : 'Cargado'} · ${toLocalTime(entry.createdAt)}`
          const charged = entry.amount != null && entry.paymentMethod
            ? `Cobrado ${formatARS(entry.amount)} · ${PAYMENT_LABELS[entry.paymentMethod]}`
            : null
          return (
            <li key={entry.id} className={cx(ROW, 'border-t border-line')}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : entry.id)}
                className={cx(
                  ROW,
                  'items-center px-2 py-2.5 text-left hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                )}
              >
                <span className="text-base font-medium tabular-nums text-ink">{dayLabel(civilYmd(new Date(entry.createdAt)))}</span>
                {showStore && (
                  <span className="min-w-0 truncate text-base text-muted" title={entry.storeName}>{entry.storeName}</span>
                )}
                <span className="text-right text-base tabular-nums text-ink">{ceboKgText(entry.seboKg)}</span>
                <span className="text-right text-base tabular-nums text-ink">{ceboKgText(entry.bonesKg)}</span>
              </button>
              {isOpen && (
                <div className="col-span-full min-w-0 space-y-1 px-2 pb-2.5">
                  <p className="truncate text-base text-muted" title={loaded}>{loaded}</p>
                  {charged && <p className="truncate text-base text-ink" title={charged}>{charged}</p>}
                  {entry.notes && <p className="truncate text-base text-muted" title={entry.notes}>{entry.notes}</p>}
                </div>
              )}
            </li>
          )
        })}
        {showStore && storesWithEntries.length > 1 && storesWithEntries.map(row => (
          <li key={`total-${row.storeId}`} className={LINE}>
            <span className="text-base text-muted">Total</span>
            <span className="min-w-0 truncate text-base text-muted" title={row.storeName}>{row.storeName}</span>
            <span className="text-right text-base tabular-nums text-muted">{formatKg3(row.seboKg)}</span>
            <span className="text-right text-base tabular-nums text-muted">{formatKg3(row.bonesKg)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function SubTitle({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 text-sm font-semibold text-ink">{children}</h3>
}

/** Entre locales: lo que sigue pendiente y, abajo, los movimientos del período. */
export function TransfersDetail({
  pending,
  pendingShown,
  pendingLoading,
  pendingError,
  transferShown,
  transferDetail,
  transferDetailLoading,
  transferDetailError,
  storeName,
}: {
  pending: { rows: StoreTransferRow[]; incomplete: boolean } | null
  pendingShown: StoreTransferRow[]
  pendingLoading: boolean
  pendingError: string | null
  transferShown: StoreTransferRow[]
  transferDetail: StoreTransferRow[] | null
  transferDetailLoading: boolean
  transferDetailError: string | null
  storeName: Map<string, string>
}) {
  const nameOf = (id: string): string => storeName.get(id) ?? id
  return (
    <div className="space-y-6">
      <section aria-labelledby="summary-transfers-pending">
        <SubTitle><span id="summary-transfers-pending">Pendiente entre locales</span></SubTitle>
        {pendingError && <p className="truncate text-base text-danger" title={pendingError}>{pendingError}</p>}
        {pendingLoading && !pendingError && <p className="text-base text-muted">Cargando…</p>}
        {pending && !pendingLoading && !pendingError && pendingShown.length === 0 && (
          <p className="text-base text-muted">No hay mercadería pendiente.</p>
        )}
        {pendingShown.length > 0 && (
          <div className="grid grid-cols-[minmax(0,1.4fr)_auto_minmax(0,1.6fr)_auto_auto] gap-x-4">
            <ul className={ROW}>
              {pendingShown.map(row => {
                const route = `${nameOf(row.fromStoreId)} → ${nameOf(row.toStoreId)}`
                return (
                  <li key={row.id} className={LINE}>
                    <span className="min-w-0 truncate text-base font-medium text-ink" title={row.productName}>{row.productName}</span>
                    <span className="text-right text-base tabular-nums text-ink">{transferQuantityText(row.quantity, row.unit)}</span>
                    <span className="min-w-0 truncate text-base text-muted" title={route}>{route}</span>
                    <span className="text-right text-base tabular-nums text-ink">
                      {row.estimatedValue != null ? `Valor estimado ${formatARS(row.estimatedValue)}` : ''}
                    </span>
                    <TransferStatusTag label={storeTransferLabel(row)} />
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        {pending?.incomplete && <p className="mt-2 text-base text-muted">incompleta</p>}
      </section>

      <section aria-labelledby="summary-transfers-detail">
        <SubTitle><span id="summary-transfers-detail">Detalle de transferencias</span></SubTitle>
        {transferDetailError && (
          <p className="truncate text-base text-danger" title={transferDetailError}>{transferDetailError}</p>
        )}
        {transferDetailLoading && !transferDetailError && <p className="text-base text-muted">Cargando…</p>}
        {transferDetail && !transferDetailLoading && !transferDetailError && transferShown.length === 0 && (
          <p className="text-base text-muted">No hay movimientos en este período.</p>
        )}
        {transferShown.length > 0 && (
          <div className="grid grid-cols-[auto_minmax(0,1.4fr)_auto_minmax(0,1.6fr)_auto_auto] gap-x-4">
            <div className={HEAD}>
              <span>Día</span>
              <span>Producto</span>
              <span className="text-right">Cantidad</span>
              <span>Recorrido</span>
              <span className="text-right">Valor estimado</span>
              <span>Estado</span>
            </div>
            <ul className={ROW}>
              {transferShown.map(row => {
                const route = `${nameOf(row.fromStoreId)} → ${nameOf(row.toStoreId)}`
                const received = row.hasDifference && row.receivedQuantity != null
                  ? `Recibida ${transferQuantityText(row.receivedQuantity, row.unit)}`
                  : null
                return (
                  <li key={row.id} className={cx(LINE, row.status === 'cancelled' && 'line-through')}>
                    <span className="text-base font-medium tabular-nums text-ink">{dayLabel(civilYmd(new Date(row.occurredAt)))}</span>
                    <span className="min-w-0 truncate text-base text-ink" title={row.productName}>{row.productName}</span>
                    <span className="text-right text-base tabular-nums text-ink">
                      {transferQuantityText(row.quantity, row.unit)}
                      {received && <span className="block text-sm text-muted">{received}</span>}
                    </span>
                    <span className="min-w-0 truncate text-base text-muted" title={route}>{route}</span>
                    <span className="text-right text-base tabular-nums text-ink">
                      {row.estimatedValue != null ? formatARS(row.estimatedValue) : '—'}
                    </span>
                    <TransferStatusTag label={storeTransferLabel(row)} />
                  </li>
                )
              })}
            </ul>
          </div>
        )}
      </section>
    </div>
  )
}
