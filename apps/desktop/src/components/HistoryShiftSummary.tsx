/**
 * Parte de arriba del detalle de un turno en el Historial, en una sola tarjeta:
 * qué turno es, lo vendido, cómo dio la caja y los talones. «Ver detalle»
 * despliega ahí mismo cómo se cobró y la caja como una suma.
 */
import { useState, type ReactNode } from 'react'
import { TALON_EXPLAIN_LABELS, shiftCashStatusText, type ShiftCashStatus, type TalonControlSummary } from '@carniceria/shared'
import CashHandoverAuditCard from './CashHandoverAuditCard'
import ShiftCloseCorrection from './ShiftCloseCorrection'
import { ShiftRevisionsList, useShiftRevisions } from './ShiftCorrectionsPanel'
import { Button, CollapseReveal } from './ui'
import { formatARS, toLocalDate, toLocalDateTime, toLocalTime, toVisitDayLabel, utcToLocalYmd } from '../lib/datetime'
import { activePartialTotal, buildShiftCashAccount } from '../lib/shiftCashAccount'
import type { HistoryShiftDetail } from '../types/hw-api'

const SHIFT_TYPE_LABEL = { morning: 'Mañana', evening: 'Tarde' }

interface Props {
  detail: HistoryShiftDetail
  /** Null: turno abierto o cierre sin anotar. */
  cashStatus: ShiftCashStatus | null
  /** Cómo dio al cerrar, si una corrección lo cambió. */
  originalCashStatus: ShiftCashStatus | null
  cashCorrected: boolean
  unknownMethodTotal: number
  unknownNote: string | null
  canCorrectClose: boolean
  correctElsewhere: boolean
  revisionVersion: number
  onOpenTalons: () => void
  onCloseCorrected: () => void
  onOpenVisit?: (visit: { id: string; createdAt: string }) => void
}

export default function HistoryShiftSummary({
  detail,
  cashStatus,
  originalCashStatus,
  cashCorrected,
  unknownMethodTotal,
  unknownNote,
  canCorrectClose,
  correctElsewhere,
  revisionVersion,
  onOpenTalons,
  onCloseCorrected,
  onOpenVisit,
}: Props) {
  const { shift, summary } = detail
  const closed = Boolean(shift.closedAt)
  const talons = detail.talonSummary ?? null
  // Turno abierto: no hay estado, el detalle se ve entero.
  const [showMore, setShowMore] = useState(!closed)
  const [showRevisions, setShowRevisions] = useState(false)
  const revisions = useShiftRevisions(shift.id, revisionVersion)
  const title = shiftTitle(shift)
  const who = `${shift.cashierName} · ${shiftHours(shift.startedAt, shift.closedAt)}`

  return (
    <section aria-label="Resumen del turno" className="overflow-hidden rounded-xl border border-line bg-panel">
      <header className="flex items-center gap-4 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 truncate text-lg font-semibold text-ink" title={toLocalDate(shift.startedAt)}>{title}</h2>
            {!closed && <Tag>Abierto</Tag>}
            {shift.source === 'mobile' && <Tag>Móvil</Tag>}
          </div>
          <p className="truncate text-sm text-muted" title={who}>{who}</p>
          {shift.closedByOther && (
            <p className="break-words text-sm text-warning">Quedó abierto: lo cerró {shift.closedByOther}</p>
          )}
        </div>
        {closed && (
          <Button variant="secondary" className="shrink-0" onClick={onOpenTalons}>
            {!talons ? 'Controlar talones' : talons.inProgress ? 'Seguir controlando' : 'Ver control de talones'}
          </Button>
        )}
      </header>

      <div className={`grid divide-x divide-line border-t border-line ${closed ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <Tile label="Total vendido" value={formatARS(summary.totalRevenue)}>
          {summary.salesCount === 1 ? '1 venta' : `${summary.salesCount} ventas`}
        </Tile>
        {closed
          ? <CashTile status={cashStatus} original={originalCashStatus} corrected={cashCorrected} />
          : <Tile label="Efectivo esperado" value={formatARS(buildShiftCashAccount(summary, shift).expected)}>Hasta ahora</Tile>}
        {closed && <TalonTile summary={talons} />}
      </div>

      {closed && unknownNote && !showMore && (
        <p className="border-t border-line px-4 py-2.5 text-sm text-ink" data-testid="unknown-method-note-short">{unknownNote}</p>
      )}

      {closed && (
        // Las mismas tres columnas de arriba: «Ver detalle» queda debajo de «Caja».
        <div className="grid grid-cols-3 items-center border-t border-line py-1.5">
          <span />
          <div className="flex justify-center">
            <ExpandButton expanded={showMore} onClick={() => setShowMore(value => !value)}>
              {showMore ? 'Ocultar detalle' : 'Ver detalle'}
            </ExpandButton>
          </div>
          {revisions.length > 0 && (
            <div className="flex justify-end px-2">
              <ExpandButton expanded={showRevisions} onClick={() => setShowRevisions(value => !value)}>
                Correcciones ({revisions.length})
              </ExpandButton>
            </div>
          )}
        </div>
      )}

      {revisions.length > 0 && (
        <CollapseReveal open={showRevisions}>
          <div className="border-t border-line px-4 py-3"><ShiftRevisionsList revisions={revisions} /></div>
        </CollapseReveal>
      )}

      <CollapseReveal open={showMore}>
        <>
          <div className="grid grid-cols-2 gap-x-8 border-t border-line px-4 py-3">
            <div className="min-w-0 space-y-5">
              <CollectionBlock summary={summary} unknownMethodTotal={unknownMethodTotal} />
              <AsideBlock summary={summary} sobreAparteTotal={shift.sobreAparteTotal ?? null} />
              {closed && talons && <TalonBlock summary={talons} />}
              {shift.notes && (
                <div>
                  <BlockTitle>Notas</BlockTitle>
                  <p className="break-words py-1 text-sm text-ink">{shift.notes}</p>
                </div>
              )}
            </div>
            <div className="min-w-0 space-y-5">
              <CashBlock
                detail={detail}
                cashStatus={cashStatus}
                unknownNote={unknownNote}
                canCorrectClose={canCorrectClose}
                correctElsewhere={correctElsewhere}
                onCloseCorrected={onCloseCorrected}
              />
              <UnpaidArrivals arrivals={detail.unpaidArrivals ?? []} onOpenVisit={onOpenVisit} />
            </div>
          </div>
          {detail.cashHandover && <CashHandoverAuditCard audit={detail.cashHandover} />}
        </>
      </CollapseReveal>
    </section>
  )
}

function shiftTitle(shift: HistoryShiftDetail['shift']): string {
  return `${toVisitDayLabel(shift.startedAt)} · ${SHIFT_TYPE_LABEL[shift.shiftType]}`
}

/** «08:02 a. m. a 02:05 p. m.». Si cerró otro día, el cierre va con su fecha. */
function shiftHours(startedAt: string, closedAt: string | null): string {
  if (!closedAt) return `desde las ${toLocalTime(startedAt)}`
  const sameDay = utcToLocalYmd(startedAt) === utcToLocalYmd(closedAt)
  return `${toLocalTime(startedAt)} a ${sameDay ? toLocalTime(closedAt) : toLocalDateTime(closedAt)}`
}

function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-xs font-medium text-muted">{children}</span>
  )
}

function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 rounded-md px-2 py-1 text-sm text-ink underline decoration-line-strong underline-offset-4 hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      {children}
    </button>
  )
}

/** Muestra u oculta un bloque: la flecha apunta abajo cerrado y arriba abierto. */
function ExpandButton({ expanded, onClick, children }: { expanded: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-ink hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      {children}
      <svg
        className={`h-4 w-4 shrink-0 text-muted transition-transform duration-200 motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`}
        viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden
      >
        <path d="M5 7.5l5 5 5-5" />
      </svg>
    </button>
  )
}

function Tile({ label, value, tone = 'text-ink', children }: { label: string; value: string; tone?: string; children?: ReactNode }) {
  return (
    <div className="min-w-0 px-4 py-3">
      <p className="text-sm text-muted">{label}</p>
      <p className={`text-xl font-semibold tabular-nums ${tone}`}>{value}</p>
      <div className="text-sm text-muted">{children}</div>
    </div>
  )
}

const CASH_TONE: Record<ShiftCashStatus['kind'], string> = {
  ok: 'text-success-ink',
  short: 'text-danger-ink',
  over: 'text-warning',
}

function CashTile({ status, original, corrected }: {
  status: ShiftCashStatus | null
  original: ShiftCashStatus | null
  corrected: boolean
}) {
  if (!status) return <Tile label="Caja" value="Sin anotar" />
  const changed = original != null && (original.kind !== status.kind || original.difference !== status.difference)
  return (
    <Tile
      label="Caja"
      value={status.kind === 'ok' ? 'Dio bien' : shiftCashStatusText(status, formatARS)}
      tone={CASH_TONE[status.kind]}
    >
      {status.kind === 'ok' && <p>{differenceText(status.difference)}</p>}
      {changed
        ? <p>Al cerrar: {shiftCashStatusText(original, formatARS).toLowerCase()}</p>
        : corrected && <p>Corregido</p>}
    </Tile>
  )
}

/** Positivo = faltó plata, como en la cuenta del cierre. */
function differenceText(difference: number): string {
  if (difference === 0) return 'Sin diferencia'
  return difference > 0 ? `Faltaron ${formatARS(difference)}` : `Sobraron ${formatARS(-difference)}`
}

function TalonTile({ summary }: { summary: TalonControlSummary | null }) {
  if (!summary) return <Tile label="Talones" value="Sin controlar" />
  const reviewed = summary.talonCount === 1 ? '1 revisado' : `${summary.talonCount} revisados`
  // En curso, una venta sin talón es una que falta revisar, no un problema.
  const problems = [
    { count: summary.noSale, text: `${summary.noSale} sin venta`, tone: 'text-danger-ink' },
    { count: summary.doubtful, text: summary.doubtful === 1 ? '1 dudoso' : `${summary.doubtful} dudosos`, tone: 'text-warning' },
    {
      count: summary.inProgress ? 0 : summary.salesWithoutTalon,
      text: summary.salesWithoutTalon === 1 ? '1 venta sin talón' : `${summary.salesWithoutTalon} ventas sin talón`,
      tone: 'text-muted',
    },
  ].filter(problem => problem.count > 0)
  return (
    <Tile label={summary.inProgress ? 'Talones, en curso' : 'Talones'} value={reviewed}>
      {problems.length === 0
        ? 'Sin problemas'
        : problems.map((problem, index) => (
          <span key={problem.text}>
            {index > 0 && ' · '}
            <span className={`whitespace-nowrap ${problem.tone}`}>{problem.text}</span>
          </span>
        ))}
    </Tile>
  )
}

function BlockTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-sm font-semibold text-ink">{children}</h3>
}

function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex min-w-0 items-baseline justify-between gap-3 text-sm ${strong ? 'mt-1 border-t border-line pb-1 pt-1.5 font-semibold text-ink' : 'py-1'}`}>
      <dt className={`min-w-0 ${strong ? '' : 'text-muted'}`}>{label}</dt>
      <dd className="shrink-0 tabular-nums text-ink">{value}</dd>
    </div>
  )
}

function CollectionBlock({ summary, unknownMethodTotal }: { summary: HistoryShiftDetail['summary']; unknownMethodTotal: number }) {
  const lines = [
    { label: 'Efectivo', amount: summary.totalCashSales },
    { label: 'Débito', amount: summary.totalDebitSales },
    { label: 'Billetera virtual', amount: summary.totalWalletSales },
    { label: 'Crédito', amount: summary.totalCreditSales },
    { label: `Fiados (${summary.debtsCount})`, amount: summary.debtsCount > 0 ? summary.totalDebts : 0 },
    { label: 'Sin saber el medio', amount: unknownMethodTotal },
  ].filter(line => line.amount > 0)
  if (lines.length === 0) return null
  // Turnos viejos pueden no traer todos los medios: un total que no cierra confunde.
  const addsUp = Math.round(lines.reduce((sum, line) => sum + line.amount, 0)) === Math.round(summary.totalRevenue)
  return (
    <div>
      <div className="flex min-h-8 items-center"><BlockTitle>Cómo se cobró</BlockTitle></div>
      <dl>
        {lines.map(line => <Line key={line.label} label={line.label} value={formatARS(line.amount)} />)}
        {addsUp && <Line strong label="Total vendido" value={formatARS(summary.totalRevenue)} />}
      </dl>
    </div>
  )
}

/** Plata del turno que no entra en la cuenta de la caja. */
function AsideBlock({ summary, sobreAparteTotal }: { summary: HistoryShiftDetail['summary']; sobreAparteTotal: number | null }) {
  return (
    <div>
      <BlockTitle>Aparte de la caja</BlockTitle>
      <dl>
        <Line label="Efectivo por digital" value={sobreAparteTotal == null ? 'sin dato' : formatARS(sobreAparteTotal)} />
        {summary.digitalDeposits > 0 && <Line label="Señas digitales" value={formatARS(summary.digitalDeposits)} />}
      </dl>
    </div>
  )
}

function CashBlock({ detail, cashStatus, unknownNote, canCorrectClose, correctElsewhere, onCloseCorrected }: {
  detail: HistoryShiftDetail
  cashStatus: ShiftCashStatus | null
  unknownNote: string | null
  canCorrectClose: boolean
  correctElsewhere: boolean
  onCloseCorrected: () => void
}) {
  const { shift, summary } = detail
  const [editingClose, setEditingClose] = useState(false)
  const account = buildShiftCashAccount(summary, shift)
  const partialTotal = activePartialTotal(shift.partialDeliveries)
  return (
    <div>
      <div className="flex min-h-8 min-w-0 items-center justify-between gap-3">
        <BlockTitle>La caja</BlockTitle>
        {canCorrectClose && (
          <Button
            size="sm"
            variant="secondary"
            className="shrink-0"
            onClick={() => setEditingClose(true)}
          >
            Corregir cierre
          </Button>
        )}
      </div>
      {canCorrectClose && (
        <ShiftCloseCorrection
          key={`${shift.id}:${shift.cashLeft ?? ''}:${shift.deliveredAmount ?? ''}:${shift.closingCash ?? ''}`}
          open={editingClose}
          shiftTitle={shiftTitle(shift)}
          cashLeft={shift.cashLeft ?? null}
          withdrawn={shift.deliveredAmount != null ? shift.deliveredAmount - partialTotal : null}
          onSubmit={async (patch, reason) => {
            // «Se retiró» es lo del cierre; las entregas parciales se vuelven a sumar.
            const withPartials = patch.withdrawn !== undefined && partialTotal > 0
              ? { ...patch, withdrawn: patch.withdrawn + partialTotal }
              : patch
            const r = await window.hw.correctShiftClose({ shiftId: shift.id, ...withPartials, reason })
            if (!r.ok) throw new Error(r.error ?? 'No se pudo corregir.')
            onCloseCorrected()
          }}
          onClose={() => setEditingClose(false)}
        />
      )}
      <dl>
        {account.movements.map((line, index) => (
          <Line key={`${line.label}-${index}`} label={line.label} value={index === 0 ? formatARS(line.amount ?? 0) : signedARS(line.amount ?? 0)} />
        ))}
        <Line strong label="Efectivo esperado" value={formatARS(account.expected)} />
        {account.counted.map(line => (
          <Line key={line.label} label={line.label} value={line.amount == null ? 'sin anotar' : formatARS(line.amount)} />
        ))}
        {cashStatus && (
          <Line
            strong
            label={cashStatus.difference === 0 ? 'Diferencia' : cashStatus.difference > 0 ? 'Faltaron' : 'Sobraron'}
            value={formatARS(Math.abs(cashStatus.difference))}
          />
        )}
        {account.deliveredTotal != null && <Line label="Entregado en total" value={formatARS(account.deliveredTotal)} />}
      </dl>
      {unknownNote && <p className="mt-2 text-sm text-ink" data-testid="unknown-method-note">{unknownNote}</p>}
      {correctElsewhere && (
        <p className="mt-2 text-sm text-muted" data-testid="correct-elsewhere-note">
          Este turno se corrige desde la PC donde se abrió.
        </p>
      )}
    </div>
  )
}

function signedARS(amount: number): string {
  return `${amount < 0 ? '−' : '+'} ${formatARS(Math.abs(amount))}`
}

function UnpaidArrivals({ arrivals, onOpenVisit }: {
  arrivals: NonNullable<HistoryShiftDetail['unpaidArrivals']>
  onOpenVisit?: Props['onOpenVisit']
}) {
  if (arrivals.length === 0) return null
  return (
    <div className="space-y-2">
      <div>
        <BlockTitle>Entró y no se pagó acá</BlockTitle>
        <p className="text-sm text-muted">Media res y delantero. No entra en la caja.</p>
      </div>
      {arrivals.map(arrival => {
        const provider = arrival.providerName?.trim() || 'Sin proveedor'
        return (
          <div key={arrival.intakeId}>
            <div className="flex min-w-0 items-baseline gap-2 text-sm">
              <p className="min-w-0 flex-1 truncate text-ink" title={provider}>{provider}</p>
              <span className="shrink-0 text-muted">{toLocalTime(arrival.createdAt)}</span>
            </div>
            <dl>
              {arrival.lines.map((line, index) => (
                <Line key={`${arrival.intakeId}-${index}`} label={line.name} value={line.quantityLabel || '—'} />
              ))}
            </dl>
            {onOpenVisit && (
              <div className="-ml-2">
                <LinkButton onClick={() => onOpenVisit({ id: arrival.intakeId, createdAt: arrival.createdAt })}>Ver visita</LinkButton>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

type TalonProblemRow = TalonControlSummary['problems'][number]

const TALON_PROBLEM_TITLE: Record<TalonProblemRow['kind'], string> = {
  no_sale: 'Talones sin venta',
  doubtful: 'Dudosos sin resolver',
  no_talon: 'Ventas sin talón',
  explained: 'Talones explicados',
}

/** Lo que se lee de cada renglón del control en el Historial. */
function talonProblemText(row: TalonProblemRow): string {
  if (row.kind === 'no_talon') return `Venta de las ${toLocalTime(row.at)}`
  if (row.kind === 'explained') {
    return [
      row.reason ? TALON_EXPLAIN_LABELS[row.reason] : 'Explicado',
      row.note,
      row.byName,
    ].filter(Boolean).join(' · ')
  }
  return `Escaneado a las ${toLocalTime(row.at)}`
}

function TalonBlock({ summary }: { summary: TalonControlSummary }) {
  const inProgress = summary.inProgress === true
  const explained = summary.explained ?? 0
  // Mientras está en curso, una venta sin talón es una que falta revisar, no un problema.
  const kinds = (inProgress ? (['no_sale', 'doubtful', 'explained'] as const) : (['no_sale', 'doubtful', 'explained', 'no_talon'] as const))
    .map(kind => ({ kind, rows: summary.problems.filter(p => p.kind === kind) }))
    .filter(group => group.rows.length > 0)
  const countsKnown = !inProgress || summary.green + summary.doubtful + summary.noSale + explained === summary.talonCount
  const when = `${toLocalDate(summary.doneAt)}, ${toLocalTime(summary.doneAt)}`
  return (
    <div data-testid="talon-control-card">
      <BlockTitle>Control de talones</BlockTitle>
      <p className="text-sm text-muted">
        {inProgress ? `En curso: ${summary.doneByName} · último cambio ${when}` : `Lo hizo ${summary.doneByName} · ${when}`}
      </p>
      <dl>
        <Line label="Talones" value={String(summary.talonCount)} />
        {countsKnown && (
          <>
            <Line label="Verdes" value={String(summary.green)} />
            <Line label="Dudosos" value={String(summary.doubtful)} />
            <Line label="Sin venta" value={String(summary.noSale)} />
            {explained > 0 && <Line label="Explicados" value={String(explained)} />}
            <Line label={inProgress ? 'Ventas por revisar' : 'Ventas sin talón'} value={String(summary.salesWithoutTalon)} />
          </>
        )}
      </dl>
      {kinds.map(group => (
        <details key={group.kind} className="py-1 text-sm">
          <summary className="cursor-pointer text-ink">{TALON_PROBLEM_TITLE[group.kind]} ({group.rows.length})</summary>
          <ul className="mt-1 space-y-1 pl-4">
            {group.rows.map((row, index) => (
              <li key={`${group.kind}-${index}`} className="flex min-w-0 gap-3 text-muted">
                <span className="shrink-0 tabular-nums text-ink">{formatARS(row.amount)}</span>
                <span className="min-w-0 truncate" title={talonProblemText(row)}>{talonProblemText(row)}</span>
                {!inProgress && row.manual && <span className="shrink-0 text-warning">cargada a mano</span>}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  )
}
