/**
 * Renglón de un movimiento del turno, igual en todas las pestañas (Gastos,
 * Aportes, Efectivo por digital, Señas, Vales, Entregas parciales): hora a la
 * izquierda, nombre en negrita, un dato y el importe a la derecha. Al tocarlo
 * se abre el detalle y los dos forman un solo bloque gris.
 *
 * Abierto, el dato de abajo del nombre se lee entero ahí mismo. El detalle solo
 * suma lo que el renglón no dice: nunca repite el nombre, la nota ni el importe.
 */
import type { ReactNode } from 'react'
import { formatARS, toLocalTime } from '../lib/datetime'
import { Chevron } from './ActionIcons'
import { CollapseReveal } from './ui'

export type MovementBadgeTone = 'neutral' | 'success' | 'warning' | 'danger'

const BADGE_TONE: Record<MovementBadgeTone, string> = {
  neutral: 'border-line-strong bg-raised text-muted',
  success: 'border-success/30 bg-success/10 text-success-ink',
  warning: 'border-warning/30 bg-warning-soft text-warning',
  danger: 'border-danger/40 bg-danger/10 text-danger-ink',
}

export function MovementBadge({ tone = 'neutral', className, children }: { tone?: MovementBadgeTone; className?: string; children: ReactNode }) {
  return (
    <span className={`shrink-0 rounded border px-1.5 py-0.5 text-2xs ${className ?? BADGE_TONE[tone]}`}>{children}</span>
  )
}

/** Arriba de la lista: qué hacer y cuánto suma. */
export function MovementHeader({ hint, total }: { hint: string; total: number }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3">
      <p className="text-xs text-muted">{hint}</p>
      <p className="shrink-0 text-sm text-ink">
        <span className="text-muted">Total </span>
        <span className="font-bold tabular-nums">{formatARS(total)}</span>
      </p>
    </div>
  )
}

export function DetailRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 gap-2">
      <span className="w-[calc(6.5rem*var(--letter))] shrink-0 text-xs text-muted">{label}</span>
      <span className="min-w-0 flex-1 break-words text-xs text-ink">{value}</span>
    </div>
  )
}

/** «Anulado por Ana · 10:20: lo cargué dos veces». */
export function VoidedNote({ word = 'Anulado', by, at, reason }: { word?: string; by?: string | null; at?: string | null; reason?: string | null }) {
  return (
    <p className="break-words text-xs text-muted">
      {word}{by ? ` por ${by}` : ''}{at ? ` · ${toLocalTime(at)}` : ''}{reason ? `: ${reason}` : ''}
    </p>
  )
}

/** Al pie del detalle: quién lo cargó y, a la derecha, los botones. */
export function MovementFooter({ by, children }: { by?: string | null; children?: ReactNode }) {
  if (!by && !children) return null
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <p className="min-w-0 break-words text-xs text-muted">{by && `Registrado por ${by}`}</p>
      {children && <div className="flex flex-wrap justify-end gap-2">{children}</div>}
    </div>
  )
}

/** Renglón del detalle con un importe o una cantidad a la derecha. */
export function DetailAmount({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-xs">
      <span className="min-w-0 break-words text-muted">{label}</span>
      <span className="shrink-0 tabular-nums text-ink">{value}</span>
    </div>
  )
}

interface Props {
  time: string
  title: string
  subtitle?: string | null
  /** El detalle ya lo cuenta mejor (los productos de un vale, con su precio). */
  hideSubtitleWhenOpen?: boolean
  badge?: ReactNode
  amount: number
  /** Anulado: gris y tachado. */
  struck?: boolean
  open: boolean
  onToggle: () => void
  /** Letra más chica, para las ventanas angostas («Plata en la caja»). */
  dense?: boolean
  children: ReactNode
}

export default function MovementRow({ time, title, subtitle, hideSubtitleWhenOpen = false, badge, amount, struck = false, open, onToggle, dense = false, children }: Props) {
  const text = struck ? 'text-muted line-through' : 'text-ink'
  return (
    <li>
      <div className={`-mx-2 my-0.5 rounded-lg px-2 transition-colors ${open ? 'bg-hover' : 'hover:bg-hover'}`}>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className={`flex w-full items-center rounded-lg text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${dense ? 'gap-2 py-2' : 'gap-3 py-2.5'}`}
        >
          <span className={`shrink-0 whitespace-nowrap text-xs tabular-nums text-muted ${dense ? '' : 'w-[calc(4.5rem*var(--letter))]'}`}>{time}</span>
          <span className="min-w-0 flex-1">
            <span className={`block font-medium ${open ? 'break-words' : 'truncate'} ${dense ? 'text-xs' : 'text-sm'} ${text}`} title={title}>{title}</span>
            {subtitle && !(open && hideSubtitleWhenOpen) && (
              <span className={`block text-xs text-muted ${open ? 'break-words' : 'truncate'} ${struck ? 'line-through' : ''}`} title={subtitle}>{subtitle}</span>
            )}
          </span>
          {badge}
          <span className={`shrink-0 tabular-nums ${dense ? 'text-xs' : 'text-sm font-semibold'} ${text}`}>{formatARS(amount)}</span>
          <Chevron open={open} />
        </button>
        <CollapseReveal open={open}>
          <div className="space-y-3 pb-3 pt-1 text-sm">{children}</div>
        </CollapseReveal>
      </div>
    </li>
  )
}
