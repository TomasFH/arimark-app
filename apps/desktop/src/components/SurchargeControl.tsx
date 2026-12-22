import { forwardRef } from 'react'
import NumericInput from './NumericInput'
import { cx } from './ui'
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
  const fieldBorder = missing ? 'border-danger' : 'border-line focus:border-line-accent'
  return (
    <div className={cx('rounded-lg border px-3', checked ? 'border-accent bg-accent-soft' : 'border-line bg-panel', prominent && 'bg-raised')}>
      <div className="flex min-h-[2.125rem] min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink">
        <label className="flex min-h-[2.125rem] cursor-pointer select-none items-center gap-2 font-medium">
          <input
            type="checkbox"
            checked={checked}
            onChange={e => onToggle(e.target.checked)}
            className="h-4 w-4 shrink-0 accent-accent"
          />
          <span>Recargo</span>
        </label>
        {checked && (
          <>
            <NumericInput
              ref={percentRef}
              value={percentText}
              onChange={onPercentChange}
              aria-label="Recargo en porcentaje"
              aria-invalid={missing || undefined}
              className={`w-[calc(3rem*var(--letter))] rounded-md border bg-input px-2 py-0.5 text-right text-sm text-ink focus:outline-none ${fieldBorder}`}
            />
            <span>%</span>
            {amount > 0 && (
              <span className="tabular-nums">+{formatARS(amount)}</span>
            )}
          </>
        )}
      </div>
      {missing && <p className="pb-1.5 text-xs text-danger">Escribí el % del recargo.</p>}
    </div>
  )
})

export default SurchargeControl
