/**
 * Período del Resumen: flechas para ir de a uno y, en el medio, el calendario.
 *
 * En el calendario se elige «Día / Semana / Mes» (arranca en lo que se está
 * viendo) y al pasar el mouse por un día se pinta todo lo que abarca. Tocar el
 * día elige ese período. Los días que todavía no pasaron no se eligen.
 *
 * Sin parpadeo: las casillas van pegadas (sin huecos entre días ni entre
 * filas) y el resaltado se borra solo al salir del calendario, no al pasar de
 * una casilla a otra. Un día que no se puede elegir deja el resaltado como estaba.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  SUMMARY_PICK_MIN_OFFSET,
  addDaysYmd,
  civilYmd,
  summaryCalendarDays,
  summaryMonthName,
  summaryPeriodSpanOf,
  summaryPickBackLabel,
  summaryPickCalendarMonth,
  summaryPickCanStep,
  summaryPickDates,
  summaryPickFromYmd,
  summaryPickLabel,
  summaryPickMonth,
  summaryPickStep,
  type SummaryPeriodKind,
  type SummaryPeriodPick,
} from '@carniceria/shared'
import { cx } from '../../components/ui'

const KINDS: Array<{ kind: SummaryPeriodKind; label: string }> = [
  { kind: 'day', label: 'Día' },
  { kind: 'week', label: 'Semana' },
  { kind: 'month', label: 'Mes' },
]

const WEEKDAY_HEADERS = [
  ['L', 'Lunes'], ['M', 'Martes'], ['M', 'Miércoles'], ['J', 'Jueves'],
  ['V', 'Viernes'], ['S', 'Sábado'], ['D', 'Domingo'],
] as const

const WEEKDAY_BY_UTC = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'] as const

const HINTS: Record<SummaryPeriodKind, string> = {
  day: 'Tocá un día para ver ese día.',
  week: 'Tocá un día para ver su semana.',
  month: 'Tocá un día para ver su mes.',
}

const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color-mix(in_srgb,var(--accent)_55%,transparent)]'

type YearMonth = { year: number; month: number }

function monthOf(ymd: string): YearMonth {
  return { year: Number(ymd.slice(0, 4)), month: Number(ymd.slice(5, 7)) }
}

function monthKey(value: YearMonth): number {
  return value.year * 12 + value.month - 1
}

function monthPrefix(value: YearMonth): string {
  return `${value.year}-${String(value.month).padStart(2, '0')}`
}

function shiftMonth(value: YearMonth, delta: number): YearMonth {
  const idx = monthKey(value) + delta
  return { year: Math.floor(idx / 12), month: ((idx % 12) + 12) % 12 + 1 }
}

function shortDate(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`
}

function longDate(ymd: string): string {
  const weekday = WEEKDAY_BY_UTC[new Date(`${ymd}T12:00:00.000Z`).getUTCDay()] ?? ''
  const month = summaryMonthName(Number(ymd.slice(5, 7))).toLowerCase()
  return `${weekday} ${Number(ymd.slice(8, 10))} de ${month} de ${ymd.slice(0, 4)}`
}

/** El mismo día del mes, un mes antes o después (el 31 pasa al último día). */
function sameDayOtherMonth(ymd: string, delta: number): string {
  const target = shiftMonth(monthOf(ymd), delta)
  const lastDay = summaryPeriodSpanOf('month', `${monthPrefix(target)}-01`).endYmd
  const day = `${monthPrefix(target)}-${ymd.slice(8, 10)}`
  return day > lastDay ? lastDay : day
}

function inSpan(ymd: string | undefined, span: { startYmd: string; endYmd: string }): boolean {
  return ymd != null && ymd >= span.startYmd && ymd <= span.endYmd
}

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

function CalendarIcon() {
  return (
    <svg className="h-4 w-4 shrink-0 text-muted" viewBox="0 0 20 20" fill="none" aria-hidden>
      <rect x="3.25" y="4.25" width="13.5" height="12.5" rx="2.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3.5 8.25h13M7 2.75v3M13 2.75v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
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
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogId = useId()
  const label = summaryPickLabel(pick)
  const canBack = summaryPickCanStep(pick, -1)
  const canNext = summaryPickCanStep(pick, 1)
  const arrowClass = cx(
    'flex h-full w-9 shrink-0 items-center justify-center text-muted hover:bg-hover hover:text-ink',
    'disabled:cursor-not-allowed disabled:text-subtle disabled:hover:bg-transparent',
    FOCUS_RING,
  )

  useEffect(() => {
    if (!open) return
    function onPointer(event: PointerEvent): void {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  function choose(next: SummaryPeriodPick): void {
    onChange(next)
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div ref={rootRef} className="relative z-20 min-w-0">
      <div className="relative">
        <div className="flex h-9 min-w-0 items-center overflow-hidden rounded-lg border border-line bg-input">
          <button
            type="button"
            aria-label="Anterior"
            disabled={!canBack}
            onClick={() => onChange(summaryPickStep(pick, -1))}
            className={arrowClass}
          >
            <Arrow direction="left" />
          </button>
          <button
            ref={triggerRef}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls={open ? dialogId : undefined}
            onClick={() => setOpen(current => !current)}
            title="Elegir en el calendario"
            className={cx(
              'flex h-full min-w-0 flex-1 items-center justify-center gap-2 border-x border-line px-3 text-sm font-medium text-ink hover:bg-hover',
              FOCUS_RING,
              open && 'bg-hover',
            )}
          >
            <CalendarIcon />
            <span className="min-w-0 truncate" aria-live="polite">{label}</span>
            <span className="sr-only">, elegir en el calendario</span>
          </button>
          <button
            type="button"
            aria-label="Siguiente"
            disabled={!canNext}
            onClick={() => onChange(summaryPickStep(pick, 1))}
            className={arrowClass}
          >
            <Arrow direction="right" />
          </button>
        </div>
        {open && <PeriodCalendar id={dialogId} pick={pick} onPick={choose} />}
      </div>
      <div className="mt-1 flex min-w-0 items-center gap-3 text-xs">
        <p className="min-w-0 truncate text-muted" title={caption}>{caption}</p>
        {pick.offset !== 0 && (
          <button
            type="button"
            onClick={() => onChange({ kind: pick.kind, offset: 0 })}
            className="shrink-0 rounded text-ink underline underline-offset-2 hover:text-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-[color-mix(in_srgb,var(--accent)_55%,transparent)]"
          >
            {summaryPickBackLabel(pick.kind)}
          </button>
        )}
      </div>
    </div>
  )
}

function PeriodCalendar({
  id,
  pick,
  onPick,
}: {
  id: string
  pick: SummaryPeriodPick
  onPick: (next: SummaryPeriodPick) => void
}) {
  const now = new Date()
  const todayYmd = civilYmd(now)
  const committed = summaryPickDates(pick, now)
  const [kind, setKind] = useState<SummaryPeriodKind>(pick.kind)
  const [view, setView] = useState<YearMonth>(() => summaryPickCalendarMonth(pick, now))
  const [hover, setHover] = useState<string | null>(null)
  const [focusYmd, setFocusYmd] = useState(() => (committed.endYmd < todayYmd ? committed.endYmd : todayYmd))
  const cellRefs = useRef(new Map<string, HTMLButtonElement>())
  const focusPending = useRef(true)

  const floor = summaryPickMonth(SUMMARY_PICK_MIN_OFFSET.month, now)
  const canPrevMonth = monthKey(view) > monthKey(floor)
  const canNextMonth = monthKey(view) < monthKey(monthOf(todayYmd))
  const prefix = monthPrefix(view)
  const days = summaryCalendarDays(view.year, view.month)
  const selectable = new Set(days.filter(ymd => summaryPickFromYmd(kind, ymd, now) != null))
  // Casilla a la que se llega con Tab: la del foco si está en este mes; si no, el último día que se puede elegir.
  const tabYmd = focusYmd.startsWith(prefix) && selectable.has(focusYmd)
    ? focusYmd
    : [...selectable].filter(ymd => ymd.startsWith(prefix)).pop() ?? days[0]
  const previewing = hover != null
  const span = hover ? summaryPeriodSpanOf(kind, hover) : committed
  const hoverPick = hover ? summaryPickFromYmd(kind, hover, now) : null
  const monthTitle = `${summaryMonthName(view.month)} ${view.year}`

  useEffect(() => {
    if (!focusPending.current) return
    focusPending.current = false
    cellRefs.current.get(focusYmd)?.focus()
  }, [focusYmd, view])

  function footerText(): string {
    if (!hover || !hoverPick) return HINTS[kind]
    const name = summaryPickLabel(hoverPick, now)
    if (kind === 'day') return name
    const range = summaryPeriodSpanOf(kind, hover)
    return `${name} · ${shortDate(range.startYmd)} al ${shortDate(range.endYmd)}`
  }

  function moveTo(target: string): void {
    const next = target > todayYmd ? todayYmd : target
    if (summaryPickFromYmd('day', next, now) == null) return
    const nextMonth = monthOf(next)
    if (monthKey(nextMonth) !== monthKey(view)) setView(nextMonth)
    focusPending.current = true
    setFocusYmd(next)
    setHover(summaryPickFromYmd(kind, next, now) ? next : null)
  }

  function onCellKey(event: ReactKeyboardEvent<HTMLButtonElement>, ymd: string): void {
    const steps: Record<string, () => string> = {
      ArrowLeft: () => addDaysYmd(ymd, -1),
      ArrowRight: () => addDaysYmd(ymd, 1),
      ArrowUp: () => addDaysYmd(ymd, -7),
      ArrowDown: () => addDaysYmd(ymd, 7),
      PageUp: () => sameDayOtherMonth(ymd, -1),
      PageDown: () => sameDayOtherMonth(ymd, 1),
    }
    const step = steps[event.key]
    if (!step) return
    event.preventDefault()
    moveTo(step())
  }

  return (
    <div
      id={id}
      role="dialog"
      aria-label="Elegir período"
      className="absolute left-1/2 top-[calc(100%+6px)] w-[20rem] -translate-x-1/2 rounded-xl border border-line bg-panel p-3 shadow-[0_12px_32px_rgba(28,28,30,0.18)]"
    >
      <div role="radiogroup" aria-label="Ver por" className="grid h-9 grid-cols-3 rounded-lg border border-line bg-app p-0.5">
        {KINDS.map(option => {
          const active = kind === option.kind
          return (
            <button
              key={option.kind}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setKind(option.kind)}
              className={cx(
                'rounded-md text-sm',
                FOCUS_RING,
                active ? 'bg-panel font-medium text-ink shadow-sm' : 'text-muted hover:text-ink',
              )}
            >
              {option.label}
            </button>
          )
        })}
      </div>

      <div className="mt-3 flex items-center justify-between">
        <button
          type="button"
          aria-label="Mes anterior"
          disabled={!canPrevMonth}
          onClick={() => setView(current => shiftMonth(current, -1))}
          className={cx('flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:text-subtle disabled:hover:bg-transparent', FOCUS_RING)}
        >
          <Arrow direction="left" />
        </button>
        <p className="text-sm font-semibold text-ink">{monthTitle}</p>
        <button
          type="button"
          aria-label="Mes siguiente"
          disabled={!canNextMonth}
          onClick={() => setView(current => shiftMonth(current, 1))}
          className={cx('flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-ink disabled:cursor-not-allowed disabled:text-subtle disabled:hover:bg-transparent', FOCUS_RING)}
        >
          <Arrow direction="right" />
        </button>
      </div>

      <div
        role="grid"
        aria-label={monthTitle}
        className="mt-1"
        onMouseLeave={event => {
          // Solo al salir del calendario: pasar de un día a otro no borra lo pintado.
          const next = event.relatedTarget
          if (next instanceof Node && event.currentTarget.contains(next)) return
          setHover(null)
        }}
      >
        <div role="row" className="grid grid-cols-7">
          {WEEKDAY_HEADERS.map(([short, full]) => (
            <span key={full} role="columnheader" aria-label={full} className="py-1 text-center text-[11px] font-medium text-muted">
              {short}
            </span>
          ))}
        </div>
        {Array.from({ length: 6 }, (_, row) => (
          <div key={row} role="row" className="grid grid-cols-7">
            {days.slice(row * 7, row * 7 + 7).map((ymd, col) => {
              const index = row * 7 + col
              const inRange = inSpan(ymd, span)
              const joinLeft = inRange && col > 0 && inSpan(days[index - 1], span)
              const joinRight = inRange && col < 6 && inSpan(days[index + 1], span)
              const future = ymd > todayYmd
              const outside = !ymd.startsWith(prefix)
              const canPick = selectable.has(ymd)
              const edge = inRange && !future && (ymd === span.startYmd || ymd === span.endYmd)
              const solid = edge && !previewing
              const isToday = ymd === todayYmd
              return (
                <div
                  key={ymd}
                  role="gridcell"
                  aria-selected={inSpan(ymd, committed)}
                  data-range={inRange ? (previewing ? 'preview' : 'selected') : undefined}
                >
                  <button
                    ref={node => {
                      if (node) cellRefs.current.set(ymd, node)
                      else cellRefs.current.delete(ymd)
                    }}
                    type="button"
                    tabIndex={ymd === tabYmd ? 0 : -1}
                    aria-disabled={!canPick}
                    aria-current={isToday ? 'date' : undefined}
                    aria-label={`${longDate(ymd)}${future ? ', todavía no pasó' : ''}`}
                    onMouseEnter={() => { if (canPick) setHover(ymd) }}
                    onClick={() => {
                      const next = summaryPickFromYmd(kind, ymd, now)
                      if (next) onPick(next)
                    }}
                    onKeyDown={event => onCellKey(event, ymd)}
                    className={cx(
                      'group relative flex h-9 w-full items-center justify-center focus:outline-none',
                      canPick ? 'cursor-pointer' : 'cursor-not-allowed',
                    )}
                  >
                    {inRange && (
                      <span
                        aria-hidden
                        className={cx(
                          'pointer-events-none absolute inset-y-[3px] bg-accent-soft',
                          joinLeft ? 'left-0' : edge ? 'left-1/2' : 'left-0 rounded-l-full',
                          joinRight ? 'right-0' : edge ? 'right-1/2' : 'right-0 rounded-r-full',
                        )}
                      />
                    )}
                    <span
                      className={cx(
                        'relative flex h-8 w-8 items-center justify-center rounded-full text-sm tabular-nums',
                        'group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-offset-1 group-focus-visible:outline-[color-mix(in_srgb,var(--accent)_60%,transparent)]',
                        future ? 'text-subtle' : outside ? 'text-muted' : 'text-ink',
                        isToday && !solid && 'font-semibold',
                        solid && 'bg-accent font-semibold text-accent-fg',
                        edge && previewing && 'bg-panel font-semibold ring-2 ring-inset ring-accent',
                      )}
                    >
                      {Number(ymd.slice(8, 10))}
                      {isToday && (
                        <span
                          aria-hidden
                          className={cx(
                            'absolute bottom-[3px] left-1/2 h-1 w-1 -translate-x-1/2 rounded-full',
                            solid ? 'bg-accent-fg' : 'bg-accent',
                          )}
                        />
                      )}
                    </span>
                  </button>
                </div>
              )
            })}
          </div>
        ))}
      </div>

      <p className="mt-2 min-h-[1rem] text-center text-xs text-muted">{footerText()}</p>
    </div>
  )
}
