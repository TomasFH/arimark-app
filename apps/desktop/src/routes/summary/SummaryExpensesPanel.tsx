/**
 * Pestaña Gastos del Resumen: arriba el total y una tarjeta por tipo (todas iguales);
 * abajo la lista por fecha y, al costado, en qué se fue la plata con barras.
 * Tocar una tarjeta de tipo filtra la lista y las barras.
 */
import { type ExpenseOrigin, type ExpenseRow, type ExpenseSummaryView } from '@carniceria/shared'
import { cx } from '../../components/ui'
import { formatARS } from '../../lib/datetime'

export type ExpenseGroupBy = 'concepto' | 'proveedor' | 'tipo'

const ORIGIN_LABELS: Record<ExpenseOrigin, string> = {
  Mercadería: 'Mercadería',
  Salario: 'Sueldos',
  Vale: 'Vales',
  Gasto: 'Otros gastos',
}

const ORIGIN_ORDER: ExpenseOrigin[] = ['Mercadería', 'Salario', 'Vale', 'Gasto']

const GROUP_LABELS: Record<ExpenseGroupBy, string> = {
  concepto: 'Concepto',
  proveedor: 'Proveedor',
  tipo: 'Tipo',
}

const EXPENSE_COLS = 'grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto_minmax(0,0.9fr)_fit-content(9rem)]'
const EXPENSE_COLS_ONE_STORE = 'grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto_minmax(0,1.2fr)]'

function dayLabel(ymd: string): string {
  return `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`
}

function countText(count: number): string {
  return `${count} ${count === 1 ? 'gasto' : 'gastos'}`
}

function expenseDays(rows: ExpenseRow[]): { ymd: string; rows: ExpenseRow[]; total: number }[] {
  const days: { ymd: string; rows: ExpenseRow[]; total: number }[] = []
  for (const row of rows) {
    const last = days[days.length - 1]
    if (!last || last.ymd !== row.ymd) days.push({ ymd: row.ymd, rows: [row], total: row.amount })
    else {
      last.rows.push(row)
      last.total += row.amount
    }
  }
  return days
}

/** Grupos de mayor a menor, para las barras. */
export function expenseBars(rows: ExpenseRow[], by: ExpenseGroupBy): { key: string; label: string; amount: number }[] {
  const groups = new Map<string, { key: string; label: string; amount: number }>()
  for (const row of rows) {
    const label = by === 'concepto' ? row.concept : by === 'proveedor' ? row.providerName : ORIGIN_LABELS[row.origin]
    const key = label.trim().toLowerCase().replace(/\s+/g, ' ')
    const current = groups.get(key) ?? { key, label, amount: 0 }
    current.amount += row.amount
    groups.set(key, current)
  }
  return [...groups.values()].sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'es'))
}

function FigureButton({
  label,
  value,
  detail,
  selected,
  onSelect,
}: {
  label: string
  value: string | null
  detail: string
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cx(
        'flex h-24 min-w-0 flex-col justify-center rounded-xl border px-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
        selected ? 'border-line-accent bg-accent-soft' : 'border-line bg-panel hover:bg-hover',
      )}
    >
      <span className="truncate text-xs font-medium text-muted">{label}</span>
      <span
        className={cx('mt-1 truncate text-2xl font-semibold tabular-nums tracking-tight', value == null ? 'text-muted' : 'text-ink')}
        title={value ?? undefined}
      >
        {value ?? '—'}
      </span>
      <span className="truncate text-xs text-muted">{detail}</span>
    </button>
  )
}

function ExpenseList({ rows, showStore }: { rows: ExpenseRow[]; showStore: boolean }) {
  return (
    <div className={cx('grid gap-x-4', showStore ? EXPENSE_COLS : EXPENSE_COLS_ONE_STORE)} role="table">
      <div className="col-span-full grid grid-cols-subgrid items-end px-2 pb-2 text-sm font-medium text-muted" role="row">
        <span>Concepto</span>
        <span>Proveedor</span>
        <span className="text-right">Monto</span>
        <span>Nota</span>
        {showStore && <span>Local</span>}
      </div>
      {expenseDays(rows).map(day => (
        <div key={day.ymd} className="col-span-full grid grid-cols-subgrid">
          <p className="col-span-full grid grid-cols-subgrid items-baseline border-t border-line bg-app/60 px-2 py-1.5 text-sm font-semibold tabular-nums text-muted">
            <span className="col-span-2">{dayLabel(day.ymd)}</span>
            <span className="whitespace-nowrap text-right">{formatARS(day.total)}</span>
          </p>
          {day.rows.map(row => {
            const note = row.notes ?? ''
            return (
              <div
                key={row.id}
                role="row"
                className="col-span-full grid grid-cols-subgrid items-center border-t border-line px-2 py-2"
              >
                <span className="line-clamp-2 min-w-0 text-base leading-snug text-ink" title={row.concept}>{row.concept}</span>
                <span className="line-clamp-2 min-w-0 text-base leading-snug text-muted" title={row.providerName}>{row.providerName}</span>
                <span className="whitespace-nowrap text-right text-base font-medium tabular-nums text-ink">{formatARS(row.amount)}</span>
                <span className="line-clamp-2 min-w-0 text-base leading-snug text-muted" title={note}>{note}</span>
                {showStore && (
                  <span className="line-clamp-2 min-w-0 text-base leading-snug text-muted" title={row.storeName}>{row.storeName}</span>
                )}
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function ExpenseBars({
  rows,
  groupBy,
  onGroupBy,
}: {
  rows: ExpenseRow[]
  groupBy: ExpenseGroupBy
  onGroupBy: (by: ExpenseGroupBy) => void
}) {
  const bars = expenseBars(rows, groupBy)
  const top = bars[0]?.amount ?? 0
  return (
    <section aria-labelledby="summary-expense-bars" className="min-w-0 rounded-xl border border-line bg-panel p-4">
      <div className="mb-3 flex min-w-0 items-center gap-2">
        <h3 id="summary-expense-bars" className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">En qué se fue</h3>
        <div role="group" aria-label="Agrupar por" className="flex shrink-0 rounded-lg border border-line p-0.5">
          {(Object.keys(GROUP_LABELS) as ExpenseGroupBy[]).map(by => (
            <button
              key={by}
              type="button"
              aria-pressed={groupBy === by}
              onClick={() => onGroupBy(by)}
              className={cx(
                'rounded-md px-2 py-0.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                groupBy === by ? 'bg-hover font-semibold text-ink' : 'text-muted hover:text-ink',
              )}
            >
              {GROUP_LABELS[by]}
            </button>
          ))}
        </div>
      </div>
      {bars.length === 0 ? (
        <p className="text-base text-muted">Sin gastos.</p>
      ) : (
        <ul className="space-y-3">
          {bars.map(bar => (
            <li key={bar.key} className="min-w-0">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-base text-ink" title={bar.label}>{bar.label}</span>
                <span className="shrink-0 text-base font-medium tabular-nums text-ink">{formatARS(bar.amount)}</span>
              </div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-hover" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-[color:var(--text-subtle)]"
                  style={{ width: `${top > 0 ? Math.max(2, Math.round((bar.amount / top) * 100)) : 0}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function SummaryExpensesPanel({
  total,
  origin,
  onOrigin,
  groupBy,
  onGroupBy,
  loading,
  error,
  onRetry,
  detail,
  showStore,
}: {
  /** Gastos de las fichas (el mismo número de la pestaña Resumen). */
  total: number | null
  origin: ExpenseOrigin | null
  onOrigin: (origin: ExpenseOrigin | null) => void
  groupBy: ExpenseGroupBy
  onGroupBy: (by: ExpenseGroupBy) => void
  loading: boolean
  error: string | null
  onRetry: () => void
  detail: ExpenseSummaryView
  showStore: boolean
}) {
  const amountByOrigin = new Map(detail.byOrigin.map(item => [item.origin, item.amount]))
  const countByOrigin = new Map<ExpenseOrigin, number>()
  for (const row of detail.rows) countByOrigin.set(row.origin, (countByOrigin.get(row.origin) ?? 0) + 1)
  const rows = origin ? detail.rows.filter(row => row.origin === origin) : detail.rows

  return (
    <div className="space-y-4">
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
        <FigureButton
          label="Total de gastos"
          value={total == null ? null : formatARS(total)}
          detail={countText(detail.rows.length)}
          selected={origin == null}
          onSelect={() => onOrigin(null)}
        />
        {ORIGIN_ORDER.map(item => {
          const amount = amountByOrigin.get(item)
          return (
            <FigureButton
              key={item}
              label={ORIGIN_LABELS[item]}
              value={amount == null ? null : formatARS(amount)}
              detail={countText(countByOrigin.get(item) ?? 0)}
              selected={origin === item}
              onSelect={() => onOrigin(origin === item ? null : item)}
            />
          )
        })}
      </div>

      {error && (
        <div className="flex min-w-0 items-center gap-3">
          <p className="min-w-0 flex-1 truncate text-base text-danger" title={error}>{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 text-base text-ink underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            Reintentar
          </button>
        </div>
      )}
      {detail.gap && (
        <p className="min-w-0 truncate text-base text-muted" title={`${formatARS(detail.gap.difference)}. ${detail.gap.cause}`}>
          {`Diferencia ${formatARS(detail.gap.difference)}. ${detail.gap.cause}`}
        </p>
      )}

      <div className="grid items-start gap-4 grid-cols-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="summary-expense-list" className="min-w-0 rounded-xl border border-line bg-panel p-4">
          <div className="mb-3 flex min-w-0 items-baseline gap-2">
            <h2 id="summary-expense-list" className="min-w-0 flex-1 truncate text-base font-semibold text-ink">
              {origin ? ORIGIN_LABELS[origin] : 'Detalle de gastos'}
            </h2>
            {loading && <span className="shrink-0 text-sm text-muted">Leyendo gastos…</span>}
          </div>
          {rows.length === 0 ? (
            origin
              ? <p className="py-6 text-center text-base text-muted">No hay gastos de este tipo.</p>
              : loading || detail.gap ? null : <p className="py-6 text-center text-base text-muted">No hay gastos en este período.</p>
          ) : (
            <ExpenseList rows={rows} showStore={showStore} />
          )}
        </section>
        <div className="xl:sticky xl:top-0">
          <ExpenseBars rows={rows} groupBy={groupBy} onGroupBy={onGroupBy} />
        </div>
      </div>
    </div>
  )
}
