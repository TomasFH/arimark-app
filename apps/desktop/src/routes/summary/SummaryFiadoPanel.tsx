import { PERIOD_FIADO_LIMIT } from '@carniceria/shared'
import { formatARS } from '../../lib/datetime'

/** Cuántos deudores se muestran en el Resumen. El resto está en Fiados. */
export const SUMMARY_TOP_DEBTORS = 5

export interface SummaryDebtor {
  key: string
  name: string
  storeName: string
  balance: number
}

function AccountRow({ label, sign, amount, empty }: {
  label: string
  sign: '+' | '−' | null
  amount: number | null
  empty: string
}) {
  const text = amount == null ? empty : `${sign ? `${sign} ` : ''}${formatARS(amount)}`
  return (
    <div className="flex min-w-0 items-baseline gap-3 border-b border-line py-3">
      <span className="min-w-0 flex-1 truncate text-base text-ink" title={label}>{label}</span>
      <span
        className={amount == null
          ? 'shrink-0 text-base text-muted'
          : 'shrink-0 font-mono text-lg font-semibold tabular-nums text-ink'}
        title={text}
      >
        {text}
      </span>
    </div>
  )
}

function changeLabel(newDebt: number, collections: number): { label: string; amount: number } {
  const diff = newDebt - collections
  if (diff > 0) return { label: 'La deuda subió', amount: diff }
  if (diff < 0) return { label: 'La deuda bajó', amount: -diff }
  return { label: 'La deuda no cambió', amount: 0 }
}

export function SummaryFiadoPanel({
  periodLoading,
  periodError,
  onRetry,
  newDebt,
  collections,
  periodIncomplete,
  note,
  debtNow,
  showDebtors,
  debtors,
  debtorsError,
  showStoreName,
  onOpenDebts,
}: {
  periodLoading: boolean
  periodError: string | null
  onRetry: () => void
  newDebt: number | null
  collections: number | null
  periodIncomplete: boolean
  note: string | null
  debtNow: number | null
  showDebtors: boolean
  /** Null mientras se lee. */
  debtors: SummaryDebtor[] | null
  debtorsError: string | null
  showStoreName: boolean
  onOpenDebts?: () => void
}) {
  const empty = periodLoading ? 'Leyendo…' : periodIncomplete ? 'incompleta' : '—'
  const change = newDebt != null && collections != null ? changeLabel(newDebt, collections) : null
  const topBalance = Math.max(0, ...(debtors ?? []).map(row => row.balance))
  return (
    <div className={showDebtors ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_calc(24rem*var(--letter))]' : 'grid items-start gap-4'}>
      <section aria-label="Fiados y cobranzas" className="min-w-0 rounded-xl border border-line bg-panel p-5">
        <h2 className="text-lg font-semibold text-ink">Fiados y cobranzas</h2>
        <div className="mt-4 min-w-0">
          <p className="text-base text-muted">Total de fiados hoy</p>
          <p
            className={debtNow == null
              ? 'mt-1 text-2xl text-muted'
              : 'mt-1 truncate font-mono text-4xl font-semibold tabular-nums text-ink'}
            title={debtNow == null ? 'pendiente' : formatARS(debtNow)}
          >
            {debtNow == null ? 'pendiente' : formatARS(debtNow)}
          </p>
        </div>
        <h3 className="mt-6 text-base font-semibold text-ink">En el período</h3>
        {periodError && (
          <div className="mt-2 flex min-w-0 items-center gap-3">
            <p className="min-w-0 flex-1 truncate text-base text-danger" title={periodError}>{periodError}</p>
            <button
              type="button"
              onClick={onRetry}
              className="shrink-0 text-base text-ink underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              Reintentar
            </button>
          </div>
        )}
        <div className="mt-2 border-t border-line">
          <AccountRow label="Fiado nuevo" sign="+" amount={newDebt} empty={empty} />
          <AccountRow label="Cobros del período" sign="−" amount={collections} empty={empty} />
          {change && <AccountRow label={change.label} sign={null} amount={change.amount} empty={empty} />}
        </div>
        {periodIncomplete && !periodLoading && (
          <p className="mt-3 text-base text-muted">
            Hay más de {PERIOD_FIADO_LIMIT} movimientos. Elegí un período más corto.
          </p>
        )}
        {note && <p className="mt-3 text-base text-ink">{note}</p>}
      </section>
      {showDebtors && (
        <section aria-label="Los que más deben" className="min-w-0 rounded-xl border border-line bg-panel p-5">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-ink">Los que más deben</h2>
            {onOpenDebts && (
              <button
                type="button"
                onClick={onOpenDebts}
                className="shrink-0 rounded-lg border border-line px-2 py-1 text-sm text-ink hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                Ver todos en Fiados
              </button>
            )}
          </div>
          {debtorsError && (
            <p className="mt-3 min-w-0 truncate text-base text-danger" title={debtorsError}>{debtorsError}</p>
          )}
          {!debtorsError && debtors === null && <p className="mt-3 text-base text-muted">Leyendo…</p>}
          {!debtorsError && debtors?.length === 0 && <p className="mt-3 text-base text-muted">Nadie debe.</p>}
          {debtors && debtors.length > 0 && (
            <ul aria-label="Los que más deben" className="mt-3 space-y-3">
              {debtors.map(row => (
                <li key={row.key} className="min-w-0">
                  <div className="flex min-w-0 items-baseline gap-3">
                    <span className="min-w-0 flex-1 truncate text-base text-ink" title={row.name}>{row.name}</span>
                    <span className="shrink-0 font-mono text-base tabular-nums text-ink">{formatARS(row.balance)}</span>
                  </div>
                  {showStoreName && (
                    <p className="truncate text-sm text-muted" title={row.storeName}>{row.storeName}</p>
                  )}
                  <div aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-hover">
                    <div
                      className="h-full rounded-full bg-[color:var(--text-subtle)]"
                      style={{ width: `${topBalance > 0 ? Math.max(2, (row.balance / topBalance) * 100) : 0}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
