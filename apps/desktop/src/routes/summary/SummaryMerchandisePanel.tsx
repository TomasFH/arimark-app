/**
 * Pestaña Mercadería del Resumen: a la izquierda una tarjeta por tipo, todas del mismo tamaño,
 * con su total; a la derecha la tabla del tipo elegido (como Fiados y Pedidos).
 */
import {
  boxAporteAmount,
  formatKg3,
  mediaResAverageKg,
  mediaResTotals,
  shiftCloseBoxText,
  summaryBoxLabel,
  summaryBoxTally,
  visitMissingPrice,
  type ChickenVisit,
  type MediaResVisit,
  type SummaryMoneyView,
} from '@carniceria/shared'
import type { SavePiecePrice } from '../../components/PiecePriceField'
import { cx } from '../../components/ui'
import { formatARS } from '../../lib/datetime'
import type { StoreTransferRow } from '../../types/hw-api'
import {
  CeboTable,
  ChickenTable,
  DetailFrame,
  PiecesTable,
  TransfersDetail,
  type SummaryCeboRow,
} from './SummaryMerchandiseDetail'

export type { SummaryCeboRow } from './SummaryMerchandiseDetail'

export type MerchandiseKind = 'medias' | 'delantero' | 'pollo' | 'cebo' | 'entre'

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

function withAverage(kg: number, average: number | null): string {
  return average == null ? formatKg3(kg) : `${formatKg3(kg)} · promedio ${formatKg3(average)}`
}

function boxClass(kind: string): string {
  if (kind === 'matched') return 'text-success-ink'
  if (kind === 'difference') return 'text-danger'
  return 'text-muted'
}

interface KindCard {
  kind: MerchandiseKind
  label: string
  /** Null = no hubo en el período: se muestra «—». */
  value: string | null
  detail: string
  /** Entregas a las que les falta el precio. */
  missing?: number
}

function KindButton({
  card,
  selected,
  marked,
  onSelect,
}: {
  card: KindCard
  selected: boolean
  marked: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cx(
        'flex h-full min-h-[calc(6rem*var(--letter))] py-2 w-full min-w-0 flex-col justify-center rounded-xl border px-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        selected ? 'border-line-accent bg-accent-soft' : 'border-line bg-panel hover:bg-hover',
      )}
    >
      <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-muted">
        {marked && <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-ink" />}
        <span className="min-w-0 flex-1 truncate">{card.label}</span>
      </span>
      <span
        className={cx(
          'mt-1 line-clamp-2 text-xl font-semibold leading-tight tabular-nums tracking-tight xl:text-2xl',
          card.value == null ? 'text-muted' : 'text-ink',
        )}
        title={card.value ?? undefined}
      >
        {card.value ?? '—'}
      </span>
      <span className="line-clamp-2 text-xs text-muted" title={card.detail}>{card.detail}</span>
      {(card.missing ?? 0) > 0 && (
        <span className="mt-0.5 text-xs font-medium text-warning">
          {card.missing === 1 ? 'Falta 1 precio' : `Faltan ${card.missing} precios`}
        </span>
      )}
    </button>
  )
}

export function SummaryMerchandisePanel({
  kind,
  onKind,
  providers,
  providerFilter,
  onProvider,
  visits,
  delantero,
  chicken,
  chickenRows,
  cebo,
  showBoxes,
  money,
  showStore,
  showTransfers,
  pending,
  pendingShown,
  pendingLoading,
  pendingError,
  transferShown,
  transferDetail,
  transferDetailLoading,
  transferDetailError,
  storeName,
  onSavePrice,
}: {
  kind: MerchandiseKind
  onKind: (kind: MerchandiseKind) => void
  providers: string[]
  providerFilter: string | null
  onProvider: (name: string | null) => void
  /** Medias reses, ya filtradas por proveedor. */
  visits: MediaResVisit[]
  delantero: MediaResVisit[]
  chicken: { crates: number; grossKg: number }
  chickenRows: ChickenVisit[]
  cebo: SummaryCeboRow[]
  showBoxes: boolean
  money: SummaryMoneyView
  showStore: boolean
  showTransfers: boolean
  pending: { rows: StoreTransferRow[]; incomplete: boolean } | null
  pendingShown: StoreTransferRow[]
  pendingLoading: boolean
  pendingError: string | null
  transferShown: StoreTransferRow[]
  transferDetail: StoreTransferRow[] | null
  transferDetailLoading: boolean
  transferDetailError: string | null
  storeName: Map<string, string>
  onSavePrice: SavePiecePrice
}) {
  const mediaTotals = mediaResTotals(visits)
  const mediaAverage = mediaResAverageKg(visits)
  const pieceTotals = mediaResTotals(delantero)
  const pieceAverage = mediaResAverageKg(delantero)
  const ceboTotals = cebo.reduce(
    (sum, row) => ({ seboKg: sum.seboKg + row.seboKg, bonesKg: sum.bonesKg + row.bonesKg }),
    { seboKg: 0, bonesKg: 0 },
  )
  const ceboEmpty = ceboTotals.seboKg <= 0 && ceboTotals.bonesKg <= 0
  const pendingKnown = pending != null && !pendingLoading && !pendingError

  const cards: KindCard[] = [
    {
      kind: 'medias',
      label: 'Medias reses',
      value: mediaTotals.count > 0 ? plural(mediaTotals.count, 'media', 'medias') : null,
      detail: mediaTotals.count > 0 ? withAverage(mediaTotals.kg, mediaAverage) : 'Sin medias',
      missing: visits.filter(visitMissingPrice).length,
    },
    {
      kind: 'delantero',
      label: 'Delantero',
      value: pieceTotals.count > 0 ? plural(pieceTotals.count, 'pieza', 'piezas') : null,
      detail: pieceTotals.count > 0 ? withAverage(pieceTotals.kg, pieceAverage) : 'Sin delantero',
      missing: delantero.filter(visitMissingPrice).length,
    },
    {
      kind: 'pollo',
      label: 'Pollo',
      value: chickenRows.length > 0 ? plural(chicken.crates, 'cajón', 'cajones') : null,
      detail: chickenRows.length > 0 ? `${formatKg3(chicken.grossKg)} brutos` : 'Sin pollo',
    },
    {
      kind: 'cebo',
      label: 'Sebo y huesos',
      value: ceboEmpty ? null : `Sebo ${formatKg3(ceboTotals.seboKg)}`,
      detail: ceboEmpty ? 'Sin entregas' : `Huesos ${formatKg3(ceboTotals.bonesKg)}`,
    },
  ]
  if (showTransfers) {
    const moves = transferDetail ? plural(transferShown.length, 'movimiento', 'movimientos') : 'Cargando…'
    cards.push({
      kind: 'entre',
      label: 'Entre locales',
      value: pendingKnown ? plural(pendingShown.length, 'pendiente', 'pendientes') : null,
      detail: pendingError ? 'No se pudo leer' : moves,
    })
  }
  const shown = cards.some(card => card.kind === kind) ? kind : 'medias'

  return (
    <div className="space-y-4">
      <div className="space-y-4">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(calc(8.5rem*var(--letter)),1fr))] gap-3" aria-label="Tipo de mercadería">
          {cards.map(card => (
            <KindButton
              key={card.kind}
              card={card}
              selected={card.kind === shown}
              marked={card.kind === 'entre' && pendingKnown && pendingShown.length > 0}
              onSelect={() => onKind(card.kind)}
            />
          ))}
        </div>

        {shown === 'medias' && (
          <DetailFrame
            title="Medias reses"
            summary={mediaTotals.count > 0 ? `${plural(mediaTotals.count, 'media', 'medias')} · ${withAverage(mediaTotals.kg, mediaAverage)}` : null}
            tools={providers.length > 1 && (
              <label className="w-56 min-w-0 shrink-0">
                <span className="sr-only">Proveedor</span>
                <select
                  aria-label="Proveedor"
                  value={providerFilter ?? ''}
                  onChange={event => onProvider(event.target.value || null)}
                  className="h-9 w-full min-w-0 truncate rounded-lg border border-line bg-input px-2 text-sm text-ink focus:border-line-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <option value="">Todos los proveedores</option>
                  {providers.map(name => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </label>
            )}
          >
            <PiecesTable visits={visits} countLabel="Medias" emptyText="No hay medias en este período." onSavePrice={onSavePrice} />
          </DetailFrame>
        )}
        {shown === 'delantero' && (
          <DetailFrame
            title="Delantero"
            summary={pieceTotals.count > 0 ? `${plural(pieceTotals.count, 'pieza', 'piezas')} · ${withAverage(pieceTotals.kg, pieceAverage)}` : null}
          >
            <PiecesTable visits={delantero} countLabel="Piezas" emptyText="No hay delantero en este período." onSavePrice={onSavePrice} />
          </DetailFrame>
        )}
        {shown === 'pollo' && (
          <DetailFrame
            title="Pollo"
            summary={chickenRows.length > 0 ? `${plural(chicken.crates, 'cajón', 'cajones')} · ${formatKg3(chicken.grossKg)} brutos` : null}
          >
            <ChickenTable rows={chickenRows} />
          </DetailFrame>
        )}
        {shown === 'cebo' && (
          <DetailFrame
            title="Sebo y huesos"
            summary={ceboEmpty ? null : `Sebo ${formatKg3(ceboTotals.seboKg)} · Huesos ${formatKg3(ceboTotals.bonesKg)}`}
          >
            <CeboTable cebo={cebo} showStore={showStore} />
          </DetailFrame>
        )}
        {shown === 'entre' && (
          <DetailFrame title="Entre locales" summary={null}>
            <TransfersDetail
              pending={pending}
              pendingShown={pendingShown}
              pendingLoading={pendingLoading}
              pendingError={pendingError}
              transferShown={transferShown}
              transferDetail={transferDetail}
              transferDetailLoading={transferDetailLoading}
              transferDetailError={transferDetailError}
              storeName={storeName}
            />
          </DetailFrame>
        )}
      </div>

      {showBoxes && (
        <section className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-4">
          <h2 className="text-sm font-semibold text-ink">Cajas</h2>
          {money.boxes.length === 0 ? (
            <p className="text-sm text-muted">No hay turnos cerrados.</p>
          ) : (
            <>
              <p className="text-sm text-muted">
                {summaryBoxTally(money.boxes.map(row => row.box))
                  .map(item => `${item.count} ${item.label}`)
                  .join(' · ')}
              </p>
              <ul className="space-y-1">
                {money.boxes.map(row => {
                  const label = summaryBoxLabel(row, showStore)
                  const status = shiftCloseBoxText(row.box, formatARS)
                  const aporte = boxAporteAmount(row)
                  const detail = aporte == null ? status : `${status} · Aportes ${formatARS(aporte)}`
                  return (
                    <li key={row.id} className="flex min-w-0 items-baseline gap-2 py-1">
                      <span className="min-w-0 flex-1 truncate text-sm text-ink" title={label}>{label}</span>
                      <span className={`shrink-0 text-sm font-medium tabular-nums ${boxClass(row.box.kind)}`}>{detail}</span>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  )
}
