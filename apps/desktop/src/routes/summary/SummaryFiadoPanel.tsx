import { formatARS } from '../../lib/datetime'
import { MoneyRow } from './SummaryMoney'

/** Cuántos deudores se muestran en el Resumen. El resto está en Fiados. */
export const SUMMARY_TOP_DEBTORS = 5

export interface SummaryDebtor {
  key: string
  name: string
  storeName: string
  balance: number
}

export function SummaryFiadoPanel({
  previewOn,
  periodLoading,
  onLoadPeriod,
  periodError,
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
  previewOn: boolean
  periodLoading: boolean
  onLoadPeriod: () => void
  periodError: string | null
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
  return (
    <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fill,minmax(320px,1fr))]">
      <section className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-4">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">Fiados y cobranzas</h2>
          {!previewOn && (
            <button
              type="button"
              onClick={onLoadPeriod}
              disabled={periodLoading}
              className="shrink-0 rounded-lg border border-line px-2 py-1 text-xs text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
            >
              {periodLoading ? 'Leyendo…' : 'Ver fiado del período'}
            </button>
          )}
        </div>
        {periodError && (
          <p className="min-w-0 truncate text-sm text-danger" title={periodError}>{periodError}</p>
        )}
        <div className="mt-3 border-t border-line">
          <div className="border-b border-line py-2">
            <MoneyRow
              label="Fiado nuevo"
              amount={newDebt}
              empty={periodIncomplete ? 'incompleta' : 'todavía no llegó'}
            />
          </div>
          <div className="border-b border-line py-2">
            <MoneyRow
              label="Cobros del período"
              amount={collections}
              empty={periodIncomplete ? 'incompleta' : 'pendiente'}
            />
          </div>
          {note && <p className="border-b border-line py-2 text-sm text-ink">{note}</p>}
          <div className="border-b border-line py-2">
            <MoneyRow label="Total de fiados" amount={debtNow} empty="pendiente" />
          </div>
        </div>
      </section>
      {showDebtors && (
        <section className="min-w-0 space-y-2 rounded-xl border border-line bg-panel p-4">
          <div className="flex min-w-0 items-center justify-between gap-3">
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">Los que más deben</h2>
            {onOpenDebts && (
              <button
                type="button"
                onClick={onOpenDebts}
                className="shrink-0 rounded-lg border border-line px-2 py-1 text-xs text-ink hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                Ver todos en Fiados
              </button>
            )}
          </div>
          {debtorsError && (
            <p className="min-w-0 truncate text-sm text-danger" title={debtorsError}>{debtorsError}</p>
          )}
          {!debtorsError && debtors === null && <p className="text-sm text-muted">Leyendo…</p>}
          {!debtorsError && debtors?.length === 0 && <p className="text-sm text-muted">Nadie debe.</p>}
          {debtors && debtors.length > 0 && (
            <ul aria-label="Los que más deben" className="mt-3 border-t border-line">
              {debtors.map(row => (
                <li key={row.key} className="flex min-w-0 items-baseline gap-3 border-b border-line py-2">
                  <span className="min-w-0 flex-1 truncate text-sm text-ink" title={row.name}>{row.name}</span>
                  {showStoreName && (
                    <span className="max-w-[40%] shrink-0 truncate text-xs text-muted" title={row.storeName}>{row.storeName}</span>
                  )}
                  <span className="shrink-0 font-mono text-sm tabular-nums text-ink">{formatARS(row.balance)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
