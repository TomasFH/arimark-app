import type { KeyboardEvent } from 'react'
import DecimalInput from '../components/DecimalInput'
import NumericInput from '../components/NumericInput'

const FIELD =
  'rounded-lg bg-raised border border-line px-2.5 py-1 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent'

interface Props {
  id: string
  pluNumber: number
  name: string
  unit: 'kg' | 'unit'
  value: string
  onValue: (value: string) => void
  /** Se contó y no queda nada. */
  empty: boolean
  notes: string
  onNotes: (notes: string) => void
  adjusting: 'add' | 'subtract' | null
  onToggleAdjust: (direction: 'add' | 'subtract') => void
  delta: string
  onDelta: (value: string) => void
  /** Cómo quedaría la cantidad al aplicar. Null si todavía no hay nada escrito. */
  deltaResult: string | null
  onApplyDelta: () => void
  onCancelDelta: () => void
  /** Enter en la cantidad: pasar al siguiente producto. */
  onNext: (field: HTMLInputElement) => void
  /** Fila de por medio, con el otro fondo (como en el Catálogo). */
  striped: boolean
  disabled: boolean
}

/** Un producto del conteo en un solo renglón: cantidad, nota y sumar o restar un peso. */
export default function StockCountLine({
  id, pluNumber, name, unit, value, onValue, empty, notes, onNotes,
  adjusting, onToggleAdjust, delta, onDelta, deltaResult, onApplyDelta, onCancelDelta, onNext, striped, disabled,
}: Props) {
  const isKg = unit === 'kg'
  const unitLabel = isKg ? 'kg' : 'u.'

  function onValueKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    onNext(e.currentTarget)
  }

  function onDeltaKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      onApplyDelta()
    }
    if (e.key === 'Escape') onCancelDelta()
  }

  function adjustButton(direction: 'add' | 'subtract') {
    const verb = direction === 'add' ? 'Sumar' : 'Restar'
    return (
      <button
        type="button"
        disabled={disabled}
        aria-pressed={adjusting === direction}
        aria-label={`${verb} a ${name}`}
        title={isKg ? `${verb} un peso` : `${verb} unidades`}
        onClick={() => onToggleAdjust(direction)}
        className={`h-7 w-8 shrink-0 rounded-lg border text-ink hover:bg-raised disabled:opacity-50 ${
          adjusting === direction ? 'border-success/40 bg-raised text-success-ink' : 'border-line-strong'
        }`}
      >
        {direction === 'add' ? '+' : '−'}
      </button>
    )
  }

  const valueProps = {
    value,
    onChange: onValue,
    disabled,
    placeholder: 'Sin contar',
    'aria-label': `${name} (${isKg ? 'kilos' : 'unidades'})`,
    'data-count-field': id,
    onKeyDown: onValueKey,
    className: `${FIELD} w-28 text-center tabular-nums`,
  }
  const deltaProps = {
    value: delta,
    onChange: onDelta,
    autoFocus: true,
    disabled,
    'aria-label': adjusting === 'add' ? 'Cuánto sumar' : 'Cuánto restar',
    onKeyDown: onDeltaKey,
    className: `${FIELD} w-20 shrink-0 text-center tabular-nums`,
  }

  return (
    <div
      className={`flex min-w-0 items-center gap-2 border-t border-line px-3 py-1 first:border-t-0 focus-within:bg-accent-soft hover:bg-hover ${
        striped ? 'bg-app' : 'bg-panel'
      }`}
    >
      <span className="w-8 shrink-0 text-xs tabular-nums text-muted">{pluNumber}</span>
      <p className="w-52 min-w-0 truncate text-sm text-ink" title={name}>{name}</p>
      {adjustButton('subtract')}
      {isKg ? <DecimalInput {...valueProps} maxDecimals={3} weightMode /> : <NumericInput {...valueProps} />}
      {adjustButton('add')}
      <span className={`w-16 shrink-0 text-xs ${empty ? 'font-medium text-ink' : 'text-muted'}`}>
        {empty ? 'No queda' : unitLabel}
      </span>
      {/* Sumar o restar ocupa el lugar de la nota: la fila no cambia de alto. */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {adjusting ? (
          <>
            <span className="shrink-0 text-sm font-medium text-ink">{adjusting === 'add' ? 'Sumar' : 'Restar'}</span>
            {isKg ? <DecimalInput {...deltaProps} maxDecimals={3} weightMode /> : <NumericInput {...deltaProps} />}
            <span className="min-w-0 flex-1 truncate text-sm tabular-nums text-ink">
              {deltaResult !== null && `= ${deltaResult}`}
            </span>
            <button
              type="button"
              disabled={disabled}
              onClick={onApplyDelta}
              className="shrink-0 rounded-lg bg-accent px-3 py-1 text-sm font-medium text-accent-fg hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)] disabled:opacity-50"
            >
              Listo
            </button>
          </>
        ) : (
          <input
            type="text"
            value={notes}
            maxLength={500}
            disabled={disabled}
            onChange={e => onNotes(e.target.value)}
            aria-label={`Nota de ${name}`}
            placeholder="Nota"
            title={notes || undefined}
            className={`${FIELD} w-full min-w-0`}
          />
        )}
      </div>
    </div>
  )
}
