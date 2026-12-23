/**
 * Lista de cuentas de Fiados: una fila por cliente y local.
 * Encabezado fijo, se ordena tocando la columna y se recorre con ↑ y ↓.
 */
import { useRef, type KeyboardEvent } from 'react'
import { formatARS, toLocalDate } from '../../lib/datetime'
import { accountKey, hasCredit, owes, type DebtsSort, type DebtsSortKey } from '../../lib/debtsBoard'
import type { CustomerDebtSummary } from '../../types/hw-api'

function SortArrow({ dir }: { dir: 'asc' | 'desc' }) {
  return (
    <svg className="h-3 w-3 shrink-0" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
      {dir === 'desc'
        ? <path d="M6 2.5v7M3 6.5l3 3 3-3" strokeLinecap="round" strokeLinejoin="round" />
        : <path d="M6 9.5v-7M3 5.5l3-3 3 3" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  )
}

function HeaderCell({
  label,
  sortKey,
  sort,
  onSort,
  align = 'left',
  className = '',
}: {
  label: string
  sortKey: DebtsSortKey
  sort: DebtsSort
  onSort: (key: DebtsSortKey) => void
  align?: 'left' | 'right'
  className?: string
}) {
  const active = sort.key === sortKey
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`sticky top-0 z-[1] border-b border-line bg-panel px-3 py-2 font-medium ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 rounded text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
          align === 'right' ? 'flex-row-reverse' : ''
        } ${active ? 'text-ink' : 'text-muted hover:text-ink'}`}
      >
        {label}
        {active && <SortArrow dir={sort.dir} />}
      </button>
    </th>
  )
}

function BalanceCell({ row }: { row: CustomerDebtSummary }) {
  if (owes(row)) {
    return <span className="font-mono text-sm font-semibold tabular-nums text-ink">{formatARS(row.balance)}</span>
  }
  if (hasCredit(row)) {
    return (
      <span className="font-mono text-sm tabular-nums text-success-ink">
        <span className="mr-1 font-sans text-xs">a favor</span>
        {formatARS(Math.abs(row.balance))}
      </span>
    )
  }
  return <span className="text-xs text-subtle">al día</span>
}

export function DebtsTable({
  rows,
  showStore,
  sort,
  onSort,
  selectedKey,
  onSelect,
  overdueKeys,
}: {
  rows: CustomerDebtSummary[]
  showStore: boolean
  sort: DebtsSort
  onSort: (key: DebtsSortKey) => void
  selectedKey: string | null
  onSelect: (row: CustomerDebtSummary) => void
  overdueKeys: ReadonlySet<string>
}) {
  const bodyRef = useRef<HTMLTableSectionElement>(null)

  // ↑ y ↓ pasan a la fila de al lado y la eligen, como en una planilla.
  function onRowKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const next = rows[index + (event.key === 'ArrowDown' ? 1 : -1)]
    if (!next) return
    onSelect(next)
    const buttons = bodyRef.current?.querySelectorAll<HTMLButtonElement>('button[data-account-row]')
    const target = buttons?.[index + (event.key === 'ArrowDown' ? 1 : -1)]
    target?.focus()
    target?.scrollIntoView?.({ block: 'nearest' })
  }

  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
      <colgroup>
        <col />
        {showStore && <col className="w-32" />}
        <col className="w-[calc(8.5rem*var(--letter))]" />
        <col className="w-[calc(10.5rem*var(--letter))]" />
      </colgroup>
      <thead>
        <tr className="text-left">
          <HeaderCell label="Cliente" sortKey="name" sort={sort} onSort={onSort} className="pl-6" />
          {showStore && (
            <th scope="col" className="sticky top-0 z-[1] border-b border-line bg-panel px-3 py-2 text-xs font-medium text-muted">
              Local
            </th>
          )}
          <HeaderCell label="Último movimiento" sortKey="last" sort={sort} onSort={onSort} />
          <HeaderCell label="Saldo" sortKey="balance" sort={sort} onSort={onSort} align="right" className="pr-6 text-right" />
        </tr>
      </thead>
      <tbody ref={bodyRef}>
        {rows.map((row, index) => {
          const key = accountKey(row)
          const selected = key === selectedKey
          const overdue = overdueKeys.has(key)
          const cell = `border-b border-line px-3 py-2.5 ${selected ? 'bg-accent-soft' : 'group-hover:bg-hover'}`
          return (
            <tr
              key={key}
              aria-selected={selected}
              onClick={() => onSelect(row)}
              className="group cursor-pointer"
            >
              <td className={`${cell} pl-6`}>
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    data-account-row
                    onKeyDown={event => onRowKey(event, index)}
                    onClick={event => { event.stopPropagation(); onSelect(row) }}
                    className={`min-w-0 truncate rounded text-left text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                      selected ? 'font-semibold' : 'font-medium'
                    }`}
                    title={row.customerName}
                  >
                    {row.customerName}
                  </button>
                  {overdue && (
                    <span className="shrink-0 rounded border border-line-strong px-1.5 py-px text-2xs text-danger">
                      Vencida
                    </span>
                  )}
                </div>
              </td>
              {showStore && (
                <td className={`${cell} truncate text-xs text-muted`} title={row.storeName}>
                  {row.storeName}
                </td>
              )}
              <td className={`${cell} text-xs tabular-nums text-muted`}>
                {row.events.length > 0 ? toLocalDate(row.lastEventAt) : '—'}
              </td>
              <td className={`${cell} pr-6 text-right`}>
                <BalanceCell row={row} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
