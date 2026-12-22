/**
 * Pestaña Gastos del Resumen: arriba el total y una tarjeta por tipo (todas iguales);
 * abajo la lista por fecha y, al costado, en qué se fue la plata con barras.
 * Tocar una tarjeta de tipo filtra la lista y las barras.
 */
import { useState } from 'react'
import { expenseGroupKey, type ExpenseOrigin, type ExpenseRow, type ExpenseSummaryView } from '@carniceria/shared'
import { NoteText, cx } from '../../components/ui'
import { formatARS } from '../../lib/datetime'

const ORIGIN_LABELS: Record<ExpenseOrigin, string> = {
  Mercadería: 'Mercadería',
  Salario: 'Sueldos',
  Vale: 'Vales',
  Gasto: 'Otros gastos',
}

const ORIGIN_ORDER: ExpenseOrigin[] = ['Mercadería', 'Salario', 'Vale', 'Gasto']

/** Los renglones de «En qué se fue» que se ven sin tocar «Ver todos». */
const SPENDING_VISIBLE = 10

const PANEL = 'flex max-h-full min-w-0 flex-col rounded-xl border border-line bg-panel p-4'
const PANEL_SCROLL = 'xl:-mr-2 xl:min-h-0 xl:overflow-y-auto xl:overscroll-contain xl:pr-2 xl:[scrollbar-gutter:stable]'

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

export interface ExpenseSpending {
  key: string
  label: string
  /** Qué fue, debajo del nombre. Null si el nombre ya lo dice. */
  detail: string | null
  amount: number
}

function spendingOf(row: ExpenseRow, byPerson: boolean): { key: string; label: string; detail: string | null } {
  if (row.origin === 'Salario' || row.origin === 'Vale') {
    const person = row.concept.replace(/^[^:]*:\s*/, '') || row.concept
    return byPerson
      ? { key: `persona:${expenseGroupKey(person)}`, label: person, detail: null }
      : { key: `tipo:${row.origin}`, label: ORIGIN_LABELS[row.origin], detail: person }
  }
  if (row.providerName !== 'Sin proveedor') {
    return {
      key: `proveedor:${expenseGroupKey(row.providerName)}`,
      label: row.providerName,
      detail: row.origin === 'Mercadería' ? 'Mercadería' : row.concept,
    }
  }
  if (row.origin === 'Mercadería') return { key: 'mercaderia', label: 'Mercadería sin proveedor', detail: null }
  return { key: `concepto:${expenseGroupKey(row.concept)}`, label: row.concept, detail: null }
}

/**
 * En qué se fue la plata, de mayor a menor. Cada gasto entra en un solo renglón,
 * así la suma da el total: el proveedor si tiene; si no, el concepto. Los sueldos
 * y los vales van juntos, salvo al mirar solo ese tipo, que se ve cada persona.
 */
export function expenseSpending(rows: ExpenseRow[], origin: ExpenseOrigin | null): ExpenseSpending[] {
  const groups = new Map<string, { key: string; label: string; amount: number; details: Map<string, string> }>()
  for (const row of rows) {
    const { key, label, detail } = spendingOf(row, origin != null)
    const group = groups.get(key) ?? { key, label, amount: 0, details: new Map<string, string>() }
    group.amount += row.amount
    if (detail) group.details.set(expenseGroupKey(detail), detail)
    groups.set(key, group)
  }
  return [...groups.values()]
    .map(({ key, label, amount, details }) => ({ key, label, amount, detail: [...details.values()].join(', ') || null }))
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label, 'es'))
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
      <div className="col-span-full grid grid-cols-subgrid items-end bg-panel px-2 pb-2 text-sm xl:sticky xl:top-0 xl:z-10 font-medium text-muted" role="row">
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
                <NoteText text={note} className="text-base text-muted" />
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

function ExpenseBars({ rows, origin }: { rows: ExpenseRow[]; origin: ExpenseOrigin | null }) {
  const [all, setAll] = useState(false)
  const bars = expenseSpending(rows, origin)
  const top = bars[0]?.amount ?? 0
  const shown = all ? bars : bars.slice(0, SPENDING_VISIBLE)
  return (
    <section aria-labelledby="summary-expense-bars" className={PANEL}>
      <h3 id="summary-expense-bars" className="mb-3 shrink-0 truncate text-base font-semibold text-ink">En qué se fue</h3>
      {bars.length === 0 ? (
        <p className="text-base text-muted">Sin gastos.</p>
      ) : (
        <ul className={cx('space-y-3', PANEL_SCROLL)}>
          {shown.map(bar => (
            <li key={bar.key} className="min-w-0">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-base text-ink" title={bar.label}>{bar.label}</span>
                <span className="shrink-0 text-base font-medium tabular-nums text-ink">{formatARS(bar.amount)}</span>
              </div>
              {bar.detail && <p className="truncate text-sm text-muted" title={bar.detail}>{bar.detail}</p>}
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
      {bars.length > SPENDING_VISIBLE && (
        <button
          type="button"
          onClick={() => setAll(value => !value)}
          className="mt-3 shrink-0 self-start rounded text-sm text-ink underline underline-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          {all ? 'Ver menos' : `Ver todos (${bars.length})`}
        </button>
      )}
    </section>
  )
}

export function SummaryExpensesPanel({
  total,
  origin,
  onOrigin,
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
    // En pantalla ancha las tarjetas quedan fijas y cada panel se desplaza solo.
    // En angosta los paneles van uno abajo del otro y se desplaza todo junto.
    <div className="space-y-4 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col">
      <div className="grid shrink-0 gap-3 [grid-template-columns:repeat(auto-fit,minmax(170px,1fr))]">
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

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:min-h-[18rem] xl:flex-1 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[minmax(0,1fr)]">
        <section aria-labelledby="summary-expense-list" className={PANEL}>
          <div className="mb-3 flex min-w-0 shrink-0 items-baseline gap-2">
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
            <div key={origin ?? 'todos'} className={PANEL_SCROLL}>
              <ExpenseList rows={rows} showStore={showStore} />
            </div>
          )}
        </section>
        <ExpenseBars key={origin ?? 'todos'} rows={rows} origin={origin} />
      </div>
    </div>
  )
}
