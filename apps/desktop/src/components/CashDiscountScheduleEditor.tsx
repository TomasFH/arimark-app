/**
 * Excepciones de descuento efectivo por grupos de días y turno.
 * Misma idea que los horarios del local: un día no puede estar en dos grupos.
 * Sin grupos se ve un solo renglón con su botón, para que no pase desapercibido.
 */
import NumericInput from './NumericInput'
import { formatNumericInputValue, parseNumericInput } from '../lib/numericInput'
import { Button } from './ui'
import {
  WEEKDAY_SHORT_LABELS,
  WEEKDAY_UI_ORDER,
  addDiscountBlock,
  removeDiscountBlock,
  toggleDayInDiscountSchedule,
  updateDiscountBlockSlot,
  type CashDiscountBlock,
  type CashDiscountRule,
  type Weekday,
} from '@carniceria/shared'

interface Props {
  schedule: CashDiscountBlock[]
  onChange: (next: CashDiscountBlock[]) => void
}

const inputClass =
  'w-full rounded-lg border border-line bg-input px-2.5 py-1.5 text-sm text-ink tabular-nums placeholder:text-subtle focus:outline-none focus:border-line-accent'

function numberText(value: number): string {
  return value > 0 ? formatNumericInputValue(String(value)) : ''
}

function dayOwnerIndex(schedule: CashDiscountBlock[], day: Weekday): number {
  return schedule.findIndex(block => block.days.includes(day))
}

function PlusIcon() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <path d="M10 4.5v11M4.5 10h11" />
    </svg>
  )
}

function SlotRow({
  label,
  rule,
  idPrefix,
  onChange,
}: {
  label: string
  rule: CashDiscountRule
  idPrefix: string
  onChange: (next: CashDiscountRule) => void
}) {
  return (
    <>
      <span className="self-center text-sm text-muted">{label}</span>
      <NumericInput
        aria-label={`${label}: ticket desde`}
        id={`${idPrefix}-min`}
        value={numberText(rule.minAmount)}
        onChange={v => onChange({ ...rule, minAmount: parseNumericInput(v) ?? 0 })}
        placeholder="0"
        className={inputClass}
      />
      <NumericInput
        aria-label={`${label}: descuento %`}
        id={`${idPrefix}-pct`}
        value={numberText(rule.percent)}
        onChange={v => onChange({ ...rule, percent: parseNumericInput(v) ?? 0 })}
        placeholder="0"
        className={inputClass}
      />
    </>
  )
}

export default function CashDiscountScheduleEditor({ schedule, onChange }: Props) {
  if (schedule.length === 0) {
    return (
      <div className="mt-3 flex min-w-0 items-center gap-3 rounded-xl border border-line bg-raised px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">Otro descuento algunos días</p>
          <p className="truncate text-xs text-muted">Por ejemplo, más % el sábado a la tarde.</p>
        </div>
        <Button variant="secondary" size="sm" className="shrink-0" onClick={() => onChange(addDiscountBlock([]))}>
          <PlusIcon />
          Agregar días
        </Button>
      </div>
    )
  }

  return (
    <div className="mt-3 space-y-3">
      {schedule.map((block, index) => (
        <div key={index} className="space-y-3 rounded-xl border border-line bg-raised p-3">
          <div className="flex min-w-0 items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
              Días distintos{schedule.length > 1 ? ` ${index + 1}` : ''}
            </p>
            <button
              type="button"
              onClick={() => onChange(removeDiscountBlock(schedule, index))}
              className="shrink-0 rounded text-xs text-muted transition-colors hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-line-accent"
            >
              Quitar
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Días">
            {WEEKDAY_UI_ORDER.map(day => {
              const owner = dayOwnerIndex(schedule, day)
              const selectedHere = owner === index
              const selectedOther = owner >= 0 && owner !== index
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={selectedHere}
                  title={
                    selectedOther
                      ? `Está en el grupo ${owner + 1}. Tocá para pasarlo a este.`
                      : selectedHere
                        ? 'Tocá para que use el descuento general'
                        : 'Usa el descuento general. Tocá para sumarlo a este grupo'
                  }
                  onClick={() => onChange(toggleDayInDiscountSchedule(schedule, index, day))}
                  className={`min-w-[2.5rem] shrink-0 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-line-accent ${
                    selectedHere
                      ? 'bg-accent text-accent-fg'
                      : selectedOther
                        ? 'border border-line bg-panel text-subtle'
                        : 'border border-line-strong bg-panel text-ink hover:bg-hover'
                  }`}
                >
                  {WEEKDAY_SHORT_LABELS[day]}
                </button>
              )
            })}
          </div>

          <div className="grid grid-cols-[calc(4.5rem*var(--letter))_minmax(0,1fr)_calc(5.5rem*var(--letter))] items-center gap-x-2 gap-y-1.5">
            <span />
            <span className="text-xs text-muted">Ticket desde ($)</span>
            <span className="text-xs text-muted">%</span>
            <SlotRow
              label="Mañana"
              idPrefix={`discount-block-${index}-morning`}
              rule={block.morning}
              onChange={next => onChange(updateDiscountBlockSlot(schedule, index, 'morning', next))}
            />
            <SlotRow
              label="Tarde"
              idPrefix={`discount-block-${index}-afternoon`}
              rule={block.afternoon}
              onChange={next => onChange(updateDiscountBlockSlot(schedule, index, 'afternoon', next))}
            />
          </div>
          {block.days.length === 0 && (
            <p className="text-xs text-muted">Marcá los días de este grupo.</p>
          )}
        </div>
      ))}

      <Button variant="ghost" size="sm" onClick={() => onChange(addDiscountBlock(schedule))}>
        <PlusIcon />
        Agregar otro grupo de días
      </Button>
    </div>
  )
}
