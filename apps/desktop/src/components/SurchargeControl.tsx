import { forwardRef } from 'react'
import NumericInput from './NumericInput'
import { formatARS } from '../lib/datetime'

interface Props {
  checked: boolean
  onToggle: (checked: boolean) => void
  percentText: string
  onPercentChange: (value: string) => void
  /** Pesos que suma el % escrito. 0 mientras no hay %. */
  amount: number
  /** En crédito se ve más: el recargo es casi siempre. */
  prominent: boolean
  /** Se quiso cobrar con la casilla tildada y sin %. */
  missing: boolean
}

/**
 * Casilla «Recargo» del cobro. Discreta en todos los medios; más visible en
 * crédito. Al tildarla aparece el % y lo que suma.
 */
const SurchargeControl = forwardRef<HTMLInputElement, Props>(function SurchargeControl(
  { checked, onToggle, percentText, onPercentChange, amount, prominent, missing },
  percentRef,
) {
  const textClass = prominent ? 'text-sm text-ink' : 'text-xs text-muted'
  const boxClass = prominent ? 'h-4 w-4' : 'h-3.5 w-3.5'
  const fieldBorder = missing ? 'border-danger' : 'border-line focus:border-line-accent'
  return (
    <div className={prominent ? 'rounded-xl border border-line bg-raised px-3 py-2' : ''}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <label className="flex cursor-pointer select-none items-center gap-2">
          <input
            type="checkbox"
            checked={checked}
            onChange={e => onToggle(e.target.checked)}
            className={`${boxClass} shrink-0 rounded border-line bg-raised text-accent focus:ring-accent focus:ring-offset-panel`}
          />
          <span className={textClass}>Recargo</span>
        </label>
        {checked && (
          <>
            <NumericInput
              ref={percentRef}
              value={percentText}
              onChange={onPercentChange}
              aria-label="Recargo en porcentaje"
              aria-invalid={missing || undefined}
              className={`w-14 rounded-md border bg-input px-2 py-1 text-right text-xs text-ink focus:outline-none ${fieldBorder}`}
            />
            <span className={textClass}>%</span>
            {amount > 0 && (
              <span className={`${textClass} tabular-nums`}>+{formatARS(amount)}</span>
            )}
          </>
        )}
      </div>
      {missing && <p className="mt-1 text-xs text-danger">Escribí el % del recargo.</p>}
    </div>
  )
})

export default SurchargeControl
