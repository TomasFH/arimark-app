import { useRef, type KeyboardEvent } from 'react'
import NumericInput from './NumericInput'
import { billRowsHaveInput, type BillField, type BillRowState } from '../lib/billCountUi'
import { formatBillDenomination } from '@carniceria/shared'

function fmt(n: number) {
  return `$${n.toLocaleString('es-AR')}`
}

interface Props {
  rows: BillRowState[]
  onUpdate: (denomination: number, field: BillField, value: string) => void
  countedTotal: number
  expectedTotal?: number
  showExpectedDiff?: boolean
  title?: string
  subtitle?: string
  /** 2 donde hay ancho, para que entren todos los billetes sin bajar. */
  columns?: 1 | 2
  /** Arranca con el cursor en el primer billete. */
  autoFocus?: boolean
  className?: string
}

const FIELD =
  'rounded-lg border bg-app px-2 py-1.5 text-sm tabular-nums text-ink placeholder:text-muted focus:outline-none'

/** Contador de billetes: cantidad y monto a la vista; escribir uno completa el otro. */
export default function BillCountGrid({
  rows,
  onUpdate,
  countedTotal,
  expectedTotal,
  showExpectedDiff = false,
  title = 'Conteo de billetes',
  subtitle,
  columns = 1,
  autoFocus = false,
  className,
}: Props) {
  const gridRef = useRef<HTMLDivElement>(null)
  const diff = expectedTotal != null ? countedTotal - expectedTotal : 0
  const twoColumns = columns === 2

  /** Enter y las flechas pasan al mismo campo del billete siguiente (o anterior). */
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === 'Enter' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    const field = (event.target as HTMLElement).dataset['billField']
    if (step === 0 || !field) return
    event.preventDefault()
    const inputs = Array.from(gridRef.current?.querySelectorAll<HTMLInputElement>(`[data-bill-field="${field}"]`) ?? [])
    const next = inputs[inputs.indexOf(event.target as HTMLInputElement) + step]
    next?.focus()
    next?.select()
  }

  return (
    <div className={`bg-raised rounded-xl border border-line ${twoColumns ? 'space-y-3 p-4' : 'space-y-4 p-5'}${className ? ` ${className}` : ''}`}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 truncate text-xs text-muted" title={subtitle}>{subtitle}</p>}
        <p className="mt-0.5 text-xs text-muted">Escribí la cantidad o el monto. Podés sumar: 10+2.</p>
      </div>

      <div
        ref={gridRef}
        onKeyDown={handleKeyDown}
        data-bill-columns={columns}
        className={twoColumns ? 'grid grid-cols-2 gap-x-5 gap-y-1.5' : 'grid grid-cols-1 gap-1.5'}
      >
        {rows.map((row, index) => {
          const bill = formatBillDenomination(row.denomination)
          return (
            <div key={row.denomination} className="min-w-0 space-y-0.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="w-16 shrink-0 whitespace-nowrap text-right text-sm font-medium tabular-nums text-ink">
                  {bill}
                </span>
                <span className="shrink-0 text-xs text-muted">×</span>
                <NumericInput
                  allowSum
                  autoFocus={autoFocus && index === 0}
                  data-bill-field="quantity"
                  aria-label={`Cantidad de billetes de ${bill}`}
                  value={row.quantity}
                  onChange={v => onUpdate(row.denomination, 'quantity', v)}
                  placeholder="0"
                  className={`${FIELD} ${twoColumns ? 'w-14 lg:w-20' : 'w-20'} shrink-0 border-line-strong text-center focus:border-line-accent`}
                />
                <span className="shrink-0 text-xs text-muted">=</span>
                <div className="relative min-w-0 flex-1">
                  <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-sm text-muted">$</span>
                  <NumericInput
                    allowSum
                    data-bill-field="total"
                    aria-label={`Monto en billetes de ${bill}`}
                    aria-invalid={row.totalError ? true : undefined}
                    value={row.total}
                    onChange={v => onUpdate(row.denomination, 'total', v)}
                    placeholder="0"
                    className={`${FIELD} w-full pl-5 text-right ${row.totalError ? 'border-danger' : 'border-line-strong focus:border-line-accent'}`}
                  />
                </div>
              </div>
              {row.totalError && <p className="text-right text-xs text-danger-ink">{row.totalError}</p>}
            </div>
          )
        })}
      </div>

      <div className="pt-2 border-t border-line space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-muted">Total contado en caja</span>
          <span className="font-semibold text-ink">{fmt(countedTotal)}</span>
        </div>
        {showExpectedDiff && expectedTotal != null && billRowsHaveInput(rows) && (
          <div className={`rounded-lg px-4 py-2.5 text-sm font-semibold ${
            diff === 0
              ? 'bg-success/15 text-success-ink'
              : diff > 0
                ? 'bg-warning-soft text-warning'
                : 'bg-danger-soft text-danger-ink'
          }`}
          >
            {diff === 0
              ? '✓ Caja cuadrada'
              : diff > 0
                ? `▲ Sobrante: ${fmt(diff)} (hay más efectivo del esperado en caja)`
                : `▼ Faltante: ${fmt(Math.abs(diff))} (hay menos efectivo del esperado en caja)`}
          </div>
        )}
      </div>
    </div>
  )
}
