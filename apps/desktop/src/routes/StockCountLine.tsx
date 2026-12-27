import { useRef, useState, type KeyboardEvent } from 'react'
import { countOperation, countTotal, editCountText, type CountOperator, type CountUnit } from '../lib/countAmount'

const FIELD =
  'rounded-lg bg-raised border border-line px-2.5 py-1 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-line-accent'

interface Props {
  id: string
  pluNumber: number
  name: string
  unit: CountUnit
  value: string
  onValue: (value: string) => void
  /** Se contó y no queda nada. */
  empty: boolean
  notes: string
  onNotes: (notes: string) => void
  /** Enter en la cantidad: pasar al siguiente producto. */
  onNext: (field: HTMLInputElement) => void
  /** Fila de por medio, con el otro fondo (como en el Catálogo). */
  striped: boolean
  disabled: boolean
}

/**
 * Un producto del conteo en un solo renglón. La cantidad funciona como una calculadora:
 * «+» y «−» se escriben ahí mismo («12,5+2,3») y nada más cambia de lugar. El total se
 * anota mientras se escribe; Enter o salir del campo solo cierran la cuenta.
 */
export default function StockCountLine({
  id, pluNumber, name, unit, value, onValue, empty, notes, onNotes, onNext, striped, disabled,
}: Props) {
  const fieldRef = useRef<HTMLInputElement>(null)
  /** Cuenta a medio escribir. Null: el campo muestra la cantidad. */
  const [sum, setSum] = useState<string | null>(null)
  const text = sum ?? value
  const operation = countOperation(text)
  const unitLabel = unit === 'kg' ? 'kg' : 'u.'

  function write(next: string) {
    setSum(countOperation(next) ? next : null)
    onValue(countTotal(next, unit))
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      setSum(null)
      onNext(e.currentTarget)
    } else if (e.key === 'Escape' && operation) {
      // Deshace solo esta cuenta; el conteo sigue abierto.
      e.preventDefault()
      e.stopPropagation()
      write(operation.left)
    }
  }

  function press(operator: CountOperator) {
    const field = fieldRef.current
    if (!field) return
    field.focus()
    if (text) write(editCountText(text + operator, text, unit))
    requestAnimationFrame(() => field.setSelectionRange(field.value.length, field.value.length))
  }

  function operatorButton(operator: CountOperator) {
    const verb = operator === '+' ? 'Sumar' : 'Restar'
    return (
      <button
        type="button"
        // El teclado ya tiene + y −: con Tab se va de la cantidad a la nota.
        tabIndex={-1}
        disabled={disabled}
        aria-label={`${verb} a ${name}`}
        title={unit === 'kg' ? `${verb} un peso` : `${verb} unidades`}
        // Sin esto el campo pierde el foco y cierra la cuenta antes del clic.
        onMouseDown={e => e.preventDefault()}
        onClick={() => press(operator)}
        className="flex h-7 w-8 shrink-0 items-center justify-center rounded-lg border border-line-strong text-ink hover:bg-raised active:bg-hover disabled:opacity-50"
      >
        <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden>
          <path d={operator === '+' ? 'M3 8h10M8 3v10' : 'M3 8h10'} />
        </svg>
      </button>
    )
  }

  return (
    <div
      className={`flex min-w-0 items-center gap-2 border-t border-line px-3 py-1 first:border-t-0 hover:bg-hover focus-within:bg-accent-soft focus-within:hover:bg-accent-soft ${
        striped ? 'bg-app' : 'bg-panel'
      }`}
    >
      <span className="w-8 shrink-0 text-xs tabular-nums text-muted">{pluNumber}</span>
      <p className="w-52 min-w-0 truncate text-sm text-ink" title={name}>{name}</p>
      {operatorButton('-')}
      <input
        ref={fieldRef}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        disabled={disabled}
        placeholder="Sin contar"
        aria-label={`${name} (${unit === 'kg' ? 'kilos' : 'unidades'})`}
        data-count-field={id}
        onChange={e => write(editCountText(e.target.value, text, unit))}
        onBlur={() => setSum(null)}
        onKeyDown={onKey}
        className={`${FIELD} w-32 shrink-0 text-center tabular-nums`}
      />
      {operatorButton('+')}
      <span className={`w-24 shrink-0 truncate text-sm tabular-nums ${operation?.right || empty ? 'font-medium text-ink' : 'text-muted'}`}>
        {operation?.right ? `= ${value} ${unitLabel}` : empty ? 'No queda' : unitLabel}
      </span>
      <input
        type="text"
        value={notes}
        maxLength={500}
        disabled={disabled}
        onChange={e => onNotes(e.target.value)}
        aria-label={`Nota de ${name}`}
        placeholder="Nota"
        title={notes || undefined}
        className={`${FIELD} min-w-0 flex-1`}
      />
    </div>
  )
}
