/**
 * «Más adelante» de Pedidos: un botón con cuántos pedidos hay después de los
 * próximos 7 días y un calendario chico con los días que tienen pedidos.
 * Tocar un día salta a ese día en la lista.
 */
import { useEffect, useRef, useState } from 'react'
import { summaryCalendarDays, summaryMonthName } from '@carniceria/shared'
import { cx } from './ui'
import { todayLocalYmd } from '../lib/datetime'

export interface LaterDay {
  /** Fecha YYYY-MM-DD; es también la clave de la sección en la lista. */
  ymd: string
  count: number
}

type YearMonth = { year: number; month: number }

const WEEKDAYS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[color-mix(in_srgb,var(--accent)_55%,transparent)]'

function monthOf(ymd: string): YearMonth {
  return { year: Number(ymd.slice(0, 4)), month: Number(ymd.slice(5, 7)) }
}

function monthIndex(value: YearMonth): number {
  return value.year * 12 + value.month - 1
}

function fromIndex(index: number): YearMonth {
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

/** «Sáb 19», o «Sáb 9/1» si es de otro mes que el actual. */
function dayLabel(ymd: string): string {
  const weekday = WEEKDAY_SHORT[new Date(`${ymd}T12:00:00.000Z`).getUTCDay()] ?? ''
  const thisMonth = ymd.slice(0, 7) === todayLocalYmd().slice(0, 7)
  return `${weekday} ${Number(ymd.slice(8, 10))}${thisMonth ? '' : `/${Number(ymd.slice(5, 7))}`}`
}

function Arrow({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" aria-hidden>
      <path d={direction === 'left' ? 'M12 5l-5 5 5 5' : 'M8 5l5 5-5 5'} stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function OrdersLaterCalendar({
  days,
  activeYmd,
  onPick,
}: {
  /** Días con pedidos, ordenados. */
  days: LaterDay[]
  /** Día elegido ahora, si es uno de estos. */
  activeYmd: string | null
  onPick: (ymd: string) => void
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const total = days.reduce((sum, day) => sum + day.count, 0)
  const counts = new Map(days.map(day => [day.ymd, day.count]))
  const firstIdx = monthIndex(monthOf(days[0]!.ymd))
  const lastIdx = monthIndex(monthOf(days[days.length - 1]!.ymd))
  const [viewIdx, setViewIdx] = useState(firstIdx)
  const shownIdx = Math.min(Math.max(viewIdx, firstIdx), lastIdx)
  const view = fromIndex(shownIdx)
  const prefix = `${view.year}-${String(view.month).padStart(2, '0')}`
  const grid = summaryCalendarDays(view.year, view.month)
  const monthTitle = `${summaryMonthName(view.month)} ${view.year}`
  const activeCount = activeYmd ? counts.get(activeYmd) : undefined
  const highlighted = open || activeCount != null

  useEffect(() => {
    if (!open) return
    function onPointer(event: PointerEvent): void {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    function onKey(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  function toggle(): void {
    if (!open) setViewIdx(activeYmd ? monthIndex(monthOf(activeYmd)) : firstIdx)
    setOpen(current => !current)
  }

  const navClass = cx(
    'flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-ink',
    'disabled:cursor-not-allowed disabled:text-subtle disabled:hover:bg-transparent',
    FOCUS_RING,
  )

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={activeCount != null}
        onClick={toggle}
        className={cx(
          'flex min-w-24 flex-col items-start gap-px rounded-[10px] border px-3 py-[7px] text-left',
          FOCUS_RING,
          highlighted ? 'border-accent bg-accent-soft' : 'border-line bg-panel hover:bg-hover',
        )}
      >
        <b className="flex items-center gap-1.5 text-sm font-[650] text-ink">
          <svg className="h-3.5 w-3.5 text-muted" viewBox="0 0 20 20" fill="none" aria-hidden>
            <rect x="3.25" y="4.25" width="13.5" height="12.5" rx="2.25" stroke="currentColor" strokeWidth="1.5" />
            <path d="M3.5 8.25h13M7 2.75v3M13 2.75v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          Más adelante
        </b>
        <span className="text-2xs tabular-nums text-muted">
          {activeYmd && activeCount != null
            ? `${dayLabel(activeYmd)} · ${activeCount} pedido${activeCount === 1 ? '' : 's'}`
            : `${total} pedido${total === 1 ? '' : 's'}`}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Días con pedidos más adelante"
          className="absolute right-0 top-[calc(100%+6px)] z-30 w-[calc(18rem*var(--letter))] rounded-xl border border-line bg-panel p-3 shadow-[0_12px_32px_rgba(28,28,30,0.18)]"
        >
          <div className="flex items-center justify-between">
            <button type="button" aria-label="Mes anterior" disabled={shownIdx <= firstIdx} onClick={() => setViewIdx(shownIdx - 1)} className={navClass}>
              <Arrow direction="left" />
            </button>
            <p className="text-sm font-semibold text-ink">{monthTitle}</p>
            <button type="button" aria-label="Mes siguiente" disabled={shownIdx >= lastIdx} onClick={() => setViewIdx(shownIdx + 1)} className={navClass}>
              <Arrow direction="right" />
            </button>
          </div>
          <div className="mt-1 grid grid-cols-7 text-center">
            {WEEKDAYS.map((label, i) => (
              <span key={i} aria-hidden className="py-1 text-2xs font-medium text-muted">{label}</span>
            ))}
            {grid.map(ymd => {
              const inMonth = ymd.startsWith(prefix)
              const count = inMonth ? counts.get(ymd) : undefined
              const day = Number(ymd.slice(8, 10))
              if (!count) {
                return (
                  <span key={ymd} className={cx('flex h-10 items-center justify-center text-sm tabular-nums', inMonth ? 'text-subtle' : 'text-transparent')} aria-hidden>
                    {day}
                  </span>
                )
              }
              return (
                <button
                  key={ymd}
                  type="button"
                  data-later-day={ymd}
                  aria-pressed={ymd === activeYmd}
                  aria-label={`${day} de ${summaryMonthName(view.month).toLowerCase()}, ${count} pedido${count === 1 ? '' : 's'}`}
                  onClick={() => {
                    setOpen(false)
                    onPick(ymd)
                  }}
                  className={cx(
                    'm-0.5 flex h-10 flex-col items-center justify-center rounded-lg leading-tight',
                    FOCUS_RING,
                    ymd === activeYmd ? 'bg-accent text-accent-fg' : 'bg-accent-soft text-ink hover:brightness-95',
                  )}
                >
                  <span className="text-sm font-semibold tabular-nums">{day}</span>
                  <span className={cx('text-2xs tabular-nums', ymd === activeYmd ? 'text-accent-fg' : 'text-muted')}>{count} ped.</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
