/**
 * Período del Resumen: «Día / Semana / Mes» y flechas para ir hacia atrás.
 * Reemplaza la lista de «Hoy, Esta semana, Este mes y el mes anterior».
 */
import {
  summaryPickBackLabel,
  summaryPickCanStep,
  summaryPickConvert,
  summaryPickLabel,
  summaryPickStep,
  type SummaryPeriodKind,
  type SummaryPeriodPick,
} from '@carniceria/shared'
import { cx } from '../../components/ui'

const KIND_LABELS: Record<SummaryPeriodKind, string> = {
  day: 'Día',
  week: 'Semana',
  month: 'Mes',
}

const KINDS: SummaryPeriodKind[] = ['day', 'week', 'month']

function Arrow({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden>
      <path
        d={direction === 'left' ? 'M12 5l-5 5 5 5' : 'M8 5l5 5-5 5'}
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function SummaryPeriodPicker({
  pick,
  onChange,
  caption,
}: {
  pick: SummaryPeriodPick
  onChange: (next: SummaryPeriodPick) => void
  /** Fechas exactas del período, debajo. */
  caption: string
}) {
  const label = summaryPickLabel(pick)
  const canBack = summaryPickCanStep(pick, -1)
  const canNext = summaryPickCanStep(pick, 1)
  const arrowClass = 'flex h-full w-9 shrink-0 items-center justify-center text-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40'

  return (
    <div className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Ver por" className="inline-flex h-9 shrink-0 items-center rounded-lg border border-line bg-app p-0.5">
          {KINDS.map(kind => {
            const active = pick.kind === kind
            return (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => { if (!active) onChange(summaryPickConvert(pick, kind)) }}
                className={cx(
                  'h-full rounded-md px-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                  active ? 'bg-panel font-medium text-ink shadow-sm' : 'text-muted hover:text-ink',
                )}
              >
                {KIND_LABELS[kind]}
              </button>
            )
          })}
        </div>
        <div className="flex h-9 min-w-[12rem] flex-1 items-center overflow-hidden rounded-lg border border-line bg-input">
          <button
            type="button"
            aria-label="Anterior"
            disabled={!canBack}
            onClick={() => onChange(summaryPickStep(pick, -1))}
            className={cx(arrowClass, 'rounded-l-lg')}
          >
            <Arrow direction="left" />
          </button>
          <p className="min-w-0 flex-1 truncate text-center text-sm font-medium text-ink" aria-live="polite" title={label}>
            {label}
          </p>
          <button
            type="button"
            aria-label="Siguiente"
            disabled={!canNext}
            onClick={() => onChange(summaryPickStep(pick, 1))}
            className={cx(arrowClass, 'rounded-r-lg')}
          >
            <Arrow direction="right" />
          </button>
        </div>
      </div>
      <div className="mt-1 flex min-w-0 items-center gap-3 text-xs">
        <p className="min-w-0 truncate text-muted" title={caption}>{caption}</p>
        {pick.offset !== 0 && (
          <button
            type="button"
            onClick={() => onChange({ kind: pick.kind, offset: 0 })}
            className="shrink-0 text-ink underline underline-offset-2 hover:text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            {summaryPickBackLabel(pick.kind)}
          </button>
        )}
      </div>
    </div>
  )
}
