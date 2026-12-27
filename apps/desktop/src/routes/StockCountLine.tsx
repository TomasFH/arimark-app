import type { KeyboardEvent } from 'react'
import DecimalInput from '../components/DecimalInput'
import NumericInput from '../components/NumericInput'

const FIELD =
  'rounded-lg bg-raised border border-line px-2.5 py-1 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent'

interface Props {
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
  onApplyDelta: () => void
  onCancelDelta: () => void
  /** Enter en la cantidad: pasar al siguiente producto. */
  onNext: (field: HTMLInputElement) => void
  disabled: boolean
}

/** Un producto del conteo en un solo renglón: cantidad, nota y sumar o restar un peso. */
export default function StockCountLine({
  pluNumber, name, unit, value, onValue, empty, notes, onNotes,
  adjusting, onToggleAdjust, delta, onDelta, onApplyDelta, onCancelDelta, onNext, disabled,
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
    'data-count-field': true,
    onKeyDown: onValueKey,
    className: `${FIELD} w-28 text-right tabular-nums`,
  }
  const deltaProps = {
    value: delta,
    onChange: onDelta,
    autoFocus: true,
    disabled,
    'aria-label': adjusting === 'add' ? 'Cuánto sumar' : 'Cuánto restar',
    onKeyDown: onDeltaKey,
    className: `${FIELD} w-28 text-right tabular-nums`,
  }

  return (
    <div className="px-3 py-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="w-8 shrink-0 text-xs tabular-nums text-muted">{pluNumber}</span>
        <p className="min-w-0 flex-1 truncate text-sm text-ink" title={name}>{name}</p>
        {empty && (
          <span className="shrink-0 rounded-md border border-line-strong bg-raised px-1.5 py-0.5 text-2xs font-medium text-ink">
            No queda
          </span>
        )}
        {adjustButton('subtract')}
        {isKg ? <DecimalInput {...valueProps} maxDecimals={3} weightMode /> : <NumericInput {...valueProps} />}
        {adjustButton('add')}
        <span className="w-5 shrink-0 text-xs text-muted">{unitLabel}</span>
        <input
          type="text"
          value={notes}
          maxLength={500}
          disabled={disabled}
          onChange={e => onNotes(e.target.value)}
          aria-label={`Nota de ${name}`}
          placeholder="Nota"
          title={notes || undefined}
          className={`${FIELD} w-44 shrink-0`}
        />
      </div>
      {adjusting && (
        <div className="flex items-center justify-end gap-2 py-1.5">
          <span className="text-sm text-muted">{adjusting === 'add' ? 'Sumar' : 'Restar'}</span>
          {isKg ? <DecimalInput {...deltaProps} maxDecimals={3} weightMode /> : <NumericInput {...deltaProps} />}
          <span className="text-xs text-muted">{unitLabel}</span>
          <button
            type="button"
            disabled={disabled}
            onClick={onApplyDelta}
            className="shrink-0 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)] disabled:opacity-50"
          >
            Aplicar
          </button>
        </div>
      )}
    </div>
  )
}
