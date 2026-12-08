/**
 * Barra de «Editar precios» para subir o bajar varios precios de una vez.
 *
 * Solo arma el ajuste y lo valida. La cuenta vive en `@carniceria/shared` (priceAdjust)
 * y el que la aplica sobre los productos tildados es el Catálogo.
 */
import { useRef, useState } from 'react'
import type {
  PriceAdjustDirection,
  PriceAdjustMode,
  PriceAdjustment,
  PriceRoundDirection,
  PriceRoundStep,
} from '@carniceria/shared'
import NumericInput from '../NumericInput'
import { Button } from '../ui'
import { formatNumericInputValue, parseNumericInput } from '../../lib/numericInput'

export interface BulkCategoryShortcut {
  key: string
  label: string
  count: number
  allSelected: boolean
}

interface BulkPriceBarProps {
  selectedCount: number
  categories: BulkCategoryShortcut[]
  onToggleCategory: (key: string) => void
  onClearSelection: () => void
  onApply: (adjustment: PriceAdjustment) => void
}

const ROUND_STEPS: Array<{ value: PriceRoundStep; label: string }> = [
  { value: 100, label: 'a $100' },
  { value: 500, label: 'a $500' },
  { value: 1, label: 'sin redondear' },
]

const ROUND_DIRECTIONS: Array<{ value: PriceRoundDirection; label: string }> = [
  { value: 'up', label: 'para arriba' },
  { value: 'down', label: 'para abajo' },
  { value: 'nearest', label: 'al más cercano' },
]

const QUICK_VALUES: Record<PriceAdjustMode, number[]> = {
  amount: [500, 1000],
  percent: [5, 10],
}

const SELECT_FIELD =
  'h-8 rounded-lg border border-line-strong bg-input px-2 text-xs text-ink focus:outline-none focus:border-line-accent'

export default function BulkPriceBar({
  selectedCount,
  categories,
  onToggleCategory,
  onClearSelection,
  onApply,
}: BulkPriceBarProps) {
  const [direction, setDirection] = useState<PriceAdjustDirection>('up')
  const [mode, setMode] = useState<PriceAdjustMode>('amount')
  const [valueRaw, setValueRaw] = useState('')
  const [roundTo, setRoundTo] = useState<PriceRoundStep>(100)
  const [roundDir, setRoundDir] = useState<PriceRoundDirection>('up')
  const [error, setError] = useState<{ field: 'value' | 'selection'; message: string } | null>(null)
  const valueRef = useRef<HTMLInputElement>(null)

  function handleApply() {
    if (selectedCount === 0) {
      setError({ field: 'selection', message: 'Tildá al menos un producto en la lista o usá un atajo.' })
      return
    }
    const value = parseNumericInput(valueRaw)
    if (value === null || value <= 0) {
      setError({ field: 'value', message: mode === 'amount' ? 'Escribí cuántos pesos.' : 'Escribí el porcentaje.' })
      valueRef.current?.focus()
      return
    }
    if (mode === 'percent' && direction === 'down' && value >= 100) {
      setError({ field: 'value', message: 'Para bajar, el porcentaje tiene que ser menor a 100.' })
      valueRef.current?.focus()
      return
    }
    setError(null)
    onApply({ direction, mode, value, roundTo, roundDir })
  }

  const valueInvalid = error?.field === 'value'

  return (
    <div className="space-y-3 rounded-xl border border-line bg-panel px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted">Tildar:</span>
        {categories.map(c => (
          <Button
            key={c.key}
            size="sm"
            variant={c.allSelected ? 'primary' : 'secondary'}
            aria-pressed={c.allSelected}
            disabled={c.count === 0}
            onClick={() => { onToggleCategory(c.key); setError(null) }}
            title={c.count === 0 ? 'No hay productos de esta categoría' : `${c.count} productos`}
          >
            {c.label}
          </Button>
        ))}
        <span className="ml-auto text-xs text-muted tabular-nums">
          {selectedCount === 1 ? '1 tildado' : `${selectedCount} tildados`}
        </span>
        {selectedCount > 0 && (
          <Button size="sm" variant="ghost" onClick={onClearSelection}>
            Destildar todo
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex gap-1" role="group" aria-label="Subir o bajar">
          {(['up', 'down'] as const).map(d => (
            <Button
              key={d}
              size="sm"
              variant={direction === d ? 'primary' : 'secondary'}
              aria-pressed={direction === d}
              onClick={() => { setDirection(d); setError(null) }}
            >
              {d === 'up' ? 'Subir' : 'Bajar'}
            </Button>
          ))}
        </div>
        <div className="flex gap-1" role="group" aria-label="Pesos o porcentaje">
          {(['amount', 'percent'] as const).map(m => (
            <Button
              key={m}
              size="sm"
              variant={mode === m ? 'primary' : 'secondary'}
              aria-pressed={mode === m}
              onClick={() => { setMode(m); setValueRaw(''); setError(null) }}
            >
              {m === 'amount' ? '$' : '%'}
            </Button>
          ))}
        </div>
        <NumericInput
          ref={valueRef}
          value={valueRaw}
          onChange={v => { setValueRaw(v); if (valueInvalid) setError(null) }}
          aria-label={mode === 'amount' ? 'Pesos' : 'Porcentaje'}
          aria-invalid={valueInvalid}
          placeholder={mode === 'amount' ? '1.000' : '10'}
          className={`h-8 w-24 rounded-lg border bg-input px-2 text-right text-sm text-ink focus:outline-none ${
            valueInvalid ? 'border-danger' : 'border-line-strong focus:border-line-accent'
          }`}
        />
        {QUICK_VALUES[mode].map(v => (
          <Button
            key={v}
            size="sm"
            variant="ghost"
            onClick={() => { setValueRaw(formatNumericInputValue(String(v))); setError(null) }}
          >
            {mode === 'amount' ? `$${v.toLocaleString('es-AR')}` : `${v} %`}
          </Button>
        ))}
        <span className="text-xs text-muted">Redondear</span>
        <select
          aria-label="Redondear a"
          value={roundTo}
          onChange={e => setRoundTo(Number(e.target.value) as PriceRoundStep)}
          className={SELECT_FIELD}
        >
          {ROUND_STEPS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <select
          aria-label="Hacia dónde redondear"
          value={roundDir}
          onChange={e => setRoundDir(e.target.value as PriceRoundDirection)}
          className={SELECT_FIELD}
        >
          {ROUND_DIRECTIONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
        <Button size="sm" className="ml-auto" onClick={handleApply}>
          Aplicar
        </Button>
      </div>

      {error && (
        <p role="alert" className="text-xs text-danger">{error.message}</p>
      )}
    </div>
  )
}
