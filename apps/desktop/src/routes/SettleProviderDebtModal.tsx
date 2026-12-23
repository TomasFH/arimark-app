/**
 * Cajera con turno: paga deuda de un proveedor (este local u otros)
 * sin registrar una visita de mercadería. El efectivo sale de esta caja.
 * Debajo del campo se ve, de entrada, a quién le debe este local. Al escribir se
 * busca entre todos los proveedores con deuda, también de los otros locales.
 * Se maneja con flechas y Enter, como Gastos.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import NumericInput from '../components/NumericInput'
import PaymentReceipt from '../components/PaymentReceipt'
import UnconfirmedBalanceNotice from '../components/UnconfirmedBalanceNotice'
import { ModalCloseButton, ModalLayer } from '../components/ui'
import { formatIntegerWithDots, parseNumericInput } from '../lib/numericInput'
import { formatARS } from '../lib/datetime'
import { isAdminAdjustNote } from '../lib/providerLedgerNotes'
import { previewCompensatedBalances } from '../lib/providerCompensation'
import { namedSuggest } from '../lib/namedSuggest'
import { markedIndex, moveSuggest } from '../lib/suggestKeys'
import type { OwedProviderRow, StoreRow } from '../types/hw-api'

type PickedProvider = Pick<OwedProviderRow, 'id' | 'name'>

interface Props {
  onClose: () => void
  onSaved?: () => void
  /** Proveedor ya elegido, si se abre desde su cuenta. */
  initialProvider?: PickedProvider
  /** Un jefe paga desde su panel con la caja que tiene abierta en un local. */
  fromShift?: { id: string; storeName: string }
}

interface StoreBalance {
  storeId: string
  storeName: string
  balance: number
  amountRaw: string
  lastEventNotes?: string | null
  /** La nube confirmó el saldo. Sin confirmar no se paga. */
  confirmed: boolean
}

interface SettleReceiptLine {
  storeName: string
  paid: number
  remaining: number
  creditUsed: number
}

interface SettleReceipt {
  businessName: string
  providerName: string
  date: string
  usedCredit: boolean
  cashOut: number
  lines: SettleReceiptLine[]
  /** Sin internet: el saldo que queda no está confirmado. */
  unconfirmed: boolean
}

/** border-success/30 cae a currentColor. Mismo aviso que el comprobante de Gastos. */
const successNoticeClass =
  'border-line-strong bg-[color-mix(in_srgb,var(--success)_12%,transparent)]'

export default function SettleProviderDebtModal({ onClose, onSaved, initialProvider, fromShift }: Props) {
  const cashFrom = fromShift ? `la caja de ${fromShift.storeName}` : 'esta caja'
  const [providers, setProviders] = useState<OwedProviderRow[]>([])
  const [providersLoaded, setProvidersLoaded] = useState(false)
  const [stores, setStores] = useState<StoreRow[]>([])
  const [providerInput, setProviderInput] = useState(initialProvider?.name ?? '')
  const [selected, setSelected] = useState<PickedProvider | null>(initialProvider ?? null)
  const [highlight, setHighlight] = useState(0)
  const providerInputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [rows, setRows] = useState<StoreBalance[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [useCredit, setUseCredit] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [businessName, setBusinessName] = useState('')
  const [receipt, setReceipt] = useState<SettleReceipt | null>(null)

  const loadOwed = useCallback(() => {
    void window.hw.listOwedProviders()
      .then(r => { if (r.ok) setProviders(r.data) })
      .finally(() => setProvidersLoaded(true))
  }, [])

  useEffect(() => {
    loadOwed()
    if (!initialProvider) providerInputRef.current?.focus()
    void window.hw.getStores().then(r => {
      if (r.ok) setStores(r.data.filter(s => !s.archivedAt))
    })
    void window.hw.getInitStatus().then(r => {
      if (r.ok) setBusinessName(r.data.businessName)
    })
  }, [])

  // `silent`: vuelve a leer sin borrar lo escrito (cuando cambia un saldo o vuelve internet).
  const loadBalances = useCallback(async (provider: PickedProvider, storeList: StoreRow[], silent = false) => {
    if (!silent) setLoading(true)
    setError(null)
    try {
      const results = await Promise.all(
        storeList.map(async s => {
          const r = await window.hw.getProviderDebt({ providerId: provider.id, storeId: s.id })
          return {
            storeId: s.id,
            storeName: s.name,
            balance: r.ok && r.data ? r.data.balance : 0,
            amountRaw: '',
            lastEventNotes: r.ok && r.data ? r.data.lastEventNotes : null,
            confirmed: r.ok ? (r.data?.confirmed ?? true) : false,
          }
        }),
      )
      setRows(prev => silent
        ? results.map(row => ({ ...row, amountRaw: prev.find(p => p.storeId === row.storeId)?.amountRaw ?? '' }))
        : results)
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!selected || stores.length === 0) return
    void loadBalances(selected, stores)
  }, [selected, stores, loadBalances])

  // Cuando llega un saldo nuevo de la nube (o vuelve internet), se actualiza solo.
  useEffect(() => {
    return window.hw.onDebtSyncUpdated(() => {
      loadOwed()
      if (selected && stores.length > 0) void loadBalances(selected, stores, true)
    })
  }, [selected, stores, loadBalances, loadOwed])

  const searching = providerInput.trim().length > 0
  // Sin escribir: solo lo de este local. Escribiendo: todos los locales.
  const ownOwed = providers.filter(p => p.ownDebt > 0)
  const filtered = searching ? namedSuggest(providers, providerInput, p => p.name).listed : ownOwed
  // La lista está a la vista mientras no se eligió un proveedor.
  const listOpen = !selected && filtered.length > 0
  const marked = markedIndex(highlight, filtered.length)

  // Con las flechas, el marcado queda a la vista aunque la lista sea larga.
  useEffect(() => {
    if (!listOpen) return
    const item = listRef.current?.querySelector<HTMLElement>('[data-suggest-marked="true"]')
    item?.scrollIntoView?.({ block: 'nearest' })
  }, [listOpen, marked])

  function changeProviderInput(value: string) {
    setProviderInput(value)
    setRows([])
    setUseCredit(false)
    const exact = namedSuggest(providers, value, p => p.name).exact
    if (exact) {
      selectProvider(exact)
      return
    }
    setSelected(null)
    setHighlight(0)
  }

  function selectProvider(p: PickedProvider) {
    setSelected(p)
    setProviderInput(p.name)
    setUseCredit(false)
    setError(null)
  }

  const anyDebt = rows.some(r => r.balance > 0)
  const unconfirmed = rows.some(r => !r.confirmed)
  const listUnconfirmed = providers.some(p => !p.confirmed)
  const creditRows = rows.filter(r => r.balance < 0)
  // Compensar entre locales mueve saldos según lo que dice la nube: sin confirmar, no.
  const hasMixed = anyDebt && creditRows.length > 0 && !unconfirmed
  const creditTotal = creditRows.reduce((s, r) => s + Math.abs(r.balance), 0)
  const applyCredit = useCredit && hasMixed

  const effectiveByStore = useMemo(() => {
    const byStore: Record<string, number> = {}
    for (const r of rows) byStore[r.storeId] = r.balance
    return applyCredit ? previewCompensatedBalances(byStore) : byStore
  }, [rows, applyCredit])

  function remainingOf(storeId: string): number {
    return Math.max(0, effectiveByStore[storeId] ?? 0)
  }

  // Sin internet el saldo puede estar corrido: se paga lo que se escribe, sin tope.
  function payCapOf(r: StoreBalance): number {
    return r.confirmed ? remainingOf(r.storeId) : Number.POSITIVE_INFINITY
  }

  function setAmount(storeId: string, raw: string) {
    setRows(prev => prev.map(r => r.storeId === storeId ? { ...r, amountRaw: raw } : r))
    setError(null)
  }

  function fillStore(storeId: string, amount: number) {
    setAmount(storeId, amount > 0 ? formatIntegerWithDots(String(Math.round(amount))) : '')
  }

  function fillAllDebts() {
    setRows(prev => prev.map(r => {
      const rem = remainingOf(r.storeId)
      return rem > 0
        ? { ...r, amountRaw: formatIntegerWithDots(String(Math.round(rem))) }
        : { ...r, amountRaw: '' }
    }))
    setError(null)
  }

  function toggleCredit(next: boolean) {
    setUseCredit(next)
    setError(null)
    const byStore: Record<string, number> = {}
    for (const r of rows) byStore[r.storeId] = r.balance
    const preview = next && hasMixed ? previewCompensatedBalances(byStore) : byStore
    setRows(prev => prev.map(r => {
      const oldRem = remainingOf(r.storeId)
      const newRem = Math.max(0, preview[r.storeId] ?? 0)
      const typed = parseNumericInput(r.amountRaw) ?? 0
      if (typed <= 0) return r
      if (oldRem > 0 && typed >= oldRem) {
        return { ...r, amountRaw: newRem > 0 ? formatIntegerWithDots(String(Math.round(newRem))) : '' }
      }
      if (typed > newRem) {
        return { ...r, amountRaw: newRem > 0 ? formatIntegerWithDots(String(Math.round(newRem))) : '' }
      }
      return r
    }))
  }

  const allocations = useMemo(
    () => rows
      .map(r => {
        const typed = parseNumericInput(r.amountRaw) ?? 0
        const capped = Math.min(typed, payCapOf(r))
        return { storeId: r.storeId, storeName: r.storeName, amount: capped }
      })
      .filter(a => a.amount > 0),
    // remainingOf depends on effectiveByStore
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, effectiveByStore],
  )
  const total = allocations.reduce((s, a) => s + a.amount, 0)
  const remainingTotal = rows.reduce((s, r) => s + remainingOf(r.storeId), 0)

  async function handleSubmit() {
    if (!selected) { setError('Elegí un proveedor.'); return }
    if (total <= 0 && !applyCredit) {
      setError('Indicá cuánto se paga en al menos un local.')
      return
    }
    setSaving(true)
    setError(null)

    if (applyCredit) {
      const comp = await window.hw.compensateProviderStores({ providerId: selected.id })
      if (!comp.ok) {
        setSaving(false)
        setError(comp.error ?? 'No se pudo compensar.')
        return
      }
    }

    if (total > 0) {
      const r = await window.hw.payProviderFromShift({
        providerId: selected.id,
        allocations: allocations.map(a => ({ storeId: a.storeId, amount: a.amount })),
        notes: applyCredit ? 'Saldar deuda (con compensación)' : 'Saldar deuda',
        ...(fromShift ? { shiftId: fromShift.id } : {}),
      })
      if (!r.ok) {
        setSaving(false)
        setError(r.error ?? 'No se pudo registrar el pago.')
        return
      }
    }

    const lines: SettleReceiptLine[] = rows.map(r => {
      const paid = allocations.find(a => a.storeId === r.storeId)?.amount ?? 0
      const effective = effectiveByStore[r.storeId] ?? r.balance
      const after = effective - paid
      const debtReduced = Math.max(0, r.balance) - Math.max(0, effective)
      const creditConsumed = Math.max(0, -r.balance) - Math.max(0, -effective)
      return { storeName: r.storeName, paid, remaining: after, creditUsed: debtReduced + creditConsumed }
    }).filter(l => l.paid > 0 || l.creditUsed > 0 || l.remaining !== 0)

    setSaving(false)
    onSaved?.()
    setReceipt({
      businessName,
      providerName: selected.name,
      date: new Date().toISOString(),
      usedCredit: applyCredit,
      cashOut: total,
      unconfirmed,
      lines: lines.length > 0 ? lines : rows.map(r => ({
        storeName: r.storeName,
        paid: 0,
        remaining: effectiveByStore[r.storeId] ?? r.balance,
        creditUsed: 0,
      })),
    })
  }

  if (receipt) {
    const leftover = receipt.lines.reduce((s, l) => s + Math.max(0, l.remaining), 0)
    const leftoverCredit = receipt.lines.reduce((s, l) => s + Math.max(0, -l.remaining), 0)
    const isSettled = leftover === 0 && leftoverCredit === 0
    return (
      <PaymentReceipt
        businessName={receipt.businessName || 'Nombre del negocio'}
        date={receipt.date}
        providerName={receipt.providerName}
        concept="Saldar deuda"
        onClose={() => { onClose() }}
        resultClassName={
          receipt.unconfirmed
            ? 'border border-warning/30 bg-warning-soft'
            : leftover > 0
            ? 'border border-warning/30 bg-warning-soft'
            : `border ${successNoticeClass}`
        }
        result={
          receipt.unconfirmed ? (
            <>
              <p className="text-xs font-semibold text-warning uppercase tracking-wide">Pago guardado</p>
              <p className="text-sm font-medium text-warning mt-1">El saldo se confirma cuando vuelva internet.</p>
            </>
          ) : leftover > 0 ? (
            <>
              <p className="text-xs font-semibold text-warning uppercase tracking-wide">Deuda restante</p>
              <p className="text-2xl font-bold text-warning mt-1">{formatARS(leftover)}</p>
              <p className="text-2xs text-warning mt-0.5">suma de los locales que aún deben</p>
            </>
          ) : leftoverCredit > 0 ? (
            <>
              <p className="text-xs font-semibold text-success-ink uppercase tracking-wide">Sin deuda</p>
              <p className="text-2xl font-bold text-success-ink mt-1">A favor {formatARS(leftoverCredit)}</p>
            </>
          ) : (
            <>
              <p className="text-xs font-semibold text-success-ink uppercase tracking-wide">Saldado ✓</p>
              <p className="text-2xl font-bold text-success-ink mt-1">Sin deuda</p>
            </>
          )
        }
      >
        <div className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-muted">Sale de {cashFrom}</span>
            <span className="font-bold text-ink">{formatARS(receipt.cashOut)}</span>
          </div>
          {receipt.usedCredit && (
            <div className="flex justify-between text-success-ink">
              <span>Compensación entre locales</span>
              <span className="font-semibold">Aplicada</span>
            </div>
          )}
          {receipt.lines.map(l => (
            <div key={l.storeName} className="border-t border-line pt-2 space-y-0.5">
              <p className="min-w-0 text-xs text-muted truncate" title={l.storeName}>{l.storeName}</p>
              {l.creditUsed > 0 && (
                <div className="flex justify-between text-success-ink">
                  <span>Saldo a favor usado</span>
                  <span>− {formatARS(l.creditUsed)}</span>
                </div>
              )}
              {l.paid > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted">Pagado</span>
                  <span className="font-semibold text-ink">{formatARS(l.paid)}</span>
                </div>
              )}
              {!receipt.unconfirmed && <div className="flex justify-between">
                <span className="text-muted">Saldo del local</span>
                <span className={`font-semibold ${l.remaining > 0 ? 'text-warning' : 'text-success-ink'}`}>
                  {l.remaining > 0
                    ? formatARS(l.remaining)
                    : l.remaining < 0
                      ? `A favor ${formatARS(-l.remaining)}`
                      : 'Sin deuda'}
                </span>
              </div>}
            </div>
          ))}
          {isSettled && receipt.usedCredit && (
            <p className="text-2xs text-success-ink pt-1">
              Se usó saldo a favor de otro local. No hace falta anotarlo de nuevo.
            </p>
          )}
        </div>
      </PaymentReceipt>
    )
  }

  const canSubmit = !saving && selected && (total > 0 || applyCredit)

  return (
    <ModalLayer
      onClose={onClose}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-overlay p-0 sm:p-4"
    >
      <div className="relative z-10 bg-panel rounded-t-2xl sm:rounded-2xl w-full sm:max-w-lg min-h-[70vh] sm:min-h-[32rem] shadow-xl flex flex-col max-h-[90vh] border border-line">
        <div className="flex items-center gap-3 px-4 py-4 border-b border-line shrink-0">
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold">Saldar deuda</h2>
            <p className="text-xs text-muted">El efectivo sale de {cashFrom}. No hace falta una visita.</p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        <div className="shrink-0 px-4 pt-4 pb-2">
          <label htmlFor="settle-provider" className="text-sm text-muted">Proveedor</label>
          <input
            id="settle-provider"
            ref={providerInputRef}
            type="text"
            value={providerInput}
            maxLength={100}
            autoComplete="off"
            onChange={e => changeProviderInput(e.target.value)}
            onKeyDownCapture={event => {
              // La lista no se cierra: Escape cierra la ventana, como siempre.
              if (event.key === 'Escape') return
              moveSuggest(
                event,
                listOpen,
                filtered.length,
                highlight,
                setHighlight,
                () => {},
                () => {},
                index => {
                  const provider = filtered[index]
                  if (provider) selectProvider(provider)
                },
              )
            }}
            placeholder="Nombre del proveedor…"
            className="mt-1 w-full rounded-lg border border-line bg-input px-3 py-2 text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
          />
          {providersLoaded && providers.length === 0 && !selected && (
            <p className="mt-1 text-2xs text-muted">No se le debe nada a ningún proveedor.</p>
          )}
          {!selected && listUnconfirmed && <UnconfirmedBalanceNotice className="mt-2" />}
          {providersLoaded && providers.length > 0 && !selected && providerInput.trim() && filtered.length === 0 && (
            <p className="mt-1 text-2xs text-muted">A ese proveedor no se le debe nada.</p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-4 min-h-0">
          {listOpen && (
            <div className="space-y-1">
              <p className="text-xs text-muted">{searching ? 'Se les debe (todos los locales)' : 'Este local les debe'}</p>
              <ul
                ref={listRef}
                aria-label="Proveedores con deuda"
                className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-raised"
              >
                {filtered.map((p, index) => (
                  <li
                    key={p.id}
                    data-suggest-marked={index === marked ? 'true' : undefined}
                    onMouseDown={e => { e.preventDefault(); selectProvider(p) }}
                    onMouseEnter={() => setHighlight(index)}
                    className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-sm ${index === marked ? 'bg-accent-soft' : 'hover:bg-hover'}`}
                  >
                    <span className="min-w-0 flex-1 truncate text-ink" title={p.name}>{p.name}</span>
                    <span className="min-w-0 shrink-0 text-right text-xs tabular-nums text-muted">
                      {p.ownDebt > 0 && (
                        <span className="block" title={`Este local le debe ${formatARS(p.ownDebt)}`}>{formatARS(p.ownDebt)}</span>
                      )}
                      {searching && p.others.map(other => (
                        <span
                          key={other.storeId}
                          className="block max-w-[calc(14rem*var(--letter))] truncate text-subtle"
                          title={`${other.storeName} le debe ${formatARS(other.debt)}`}
                        >
                          {other.storeName} · {formatARS(other.debt)}
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {providersLoaded && providers.length > 0 && ownOwed.length === 0 && !searching && !selected && (
            <div className="rounded-xl border border-line-strong bg-hover px-4 py-6 text-center">
              <p className="text-sm font-semibold text-ink">Este local no le debe a ningún proveedor.</p>
              <p className="mt-1 text-xs text-muted">Para pagar una deuda de otro local, escribí el nombre del proveedor arriba.</p>
            </div>
          )}

          {loading && <p className="text-sm text-muted">Consultando saldos…</p>}

          {!loading && selected && rows.length > 0 && (
            <div className="space-y-2">
              {hasMixed && (
                <label className={`flex items-start gap-2 cursor-pointer select-none rounded-xl border px-3 py-2 ${successNoticeClass}`}>
                  <input
                    type="checkbox"
                    checked={useCredit}
                    onChange={e => toggleCredit(e.target.checked)}
                    className="mt-0.5 rounded border-line bg-raised text-accent focus:ring-accent focus:ring-offset-panel"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-success-ink">Usar saldo a favor de otros locales</span>
                    <span className="block text-2xs text-muted mt-0.5">
                      Opcional. Aplica {formatARS(creditTotal)} de {creditRows.map(r => r.storeName).join(', ')} contra la deuda. No sale efectivo. Podés desmarcarlo.
                    </span>
                  </span>
                </label>
              )}
              {anyDebt && remainingTotal > 0 && (
                <button
                  type="button"
                  onClick={fillAllDebts}
                  className="w-full py-2 rounded-lg border border-line bg-hover text-success-ink text-xs font-medium hover:border-line-strong"
                >
                  Pagar todo (todos los locales)
                </button>
              )}
              {rows.map(r => {
                const originalDebt = Math.max(0, r.balance)
                const originalCredit = Math.max(0, -r.balance)
                const effective = effectiveByStore[r.storeId] ?? r.balance
                const debt = Math.max(0, effective)
                const credit = Math.max(0, -effective)
                return (
                  <div key={r.storeId} className="rounded-xl border border-line bg-hover px-3 py-2 space-y-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <p className="min-w-0 flex-1 truncate text-sm text-ink" title={r.storeName}>
                        {r.storeName}
                      </p>
                      <p
                        className={`shrink-0 text-xs font-semibold ${
                          debt > 0 ? 'text-warning' : credit > 0 ? 'text-success-ink' : 'text-muted'
                        }`}
                      >
                        {debt > 0
                          ? formatARS(debt)
                          : credit > 0
                            ? `A favor ${formatARS(credit)}`
                            : 'Sin deuda'}
                      </p>
                    </div>
                    {applyCredit && originalDebt > debt && (
                      <p className="text-2xs text-success-ink">
                        Resta pagar {formatARS(debt)}
                        {originalDebt > 0 ? ` (era ${formatARS(originalDebt)})` : ''}
                      </p>
                    )}
                    {applyCredit && originalCredit > 0 && credit === 0 && originalDebt === 0 && (
                      <p className="text-2xs text-success-ink">
                        Se usa el saldo a favor de {formatARS(originalCredit)}
                      </p>
                    )}
                    {isAdminAdjustNote(r.lastEventNotes) && (
                      <p className="text-2xs text-muted min-w-0" title={r.lastEventNotes ?? undefined}>
                        {r.lastEventNotes}
                      </p>
                    )}
                    {(debt > 0 || !r.confirmed) && (
                      <div className="flex items-center gap-2">
                        <NumericInput
                          value={r.amountRaw}
                          onChange={v => setAmount(r.storeId, v)}
                          placeholder="0"
                          className="min-w-0 flex-1 rounded-lg border border-line bg-input px-3 py-2 text-ink text-sm focus:outline-none focus:border-success/40"
                        />
                        {debt > 0 && (
                          <button
                            type="button"
                            onClick={() => fillStore(r.storeId, debt)}
                            className="shrink-0 px-2 py-2 rounded-lg border border-line text-xs text-ink hover:bg-hover"
                          >
                            Todo
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          {selected && !loading && !anyDebt && !unconfirmed && rows.length > 0 && (
            <p className="text-sm text-muted">
              Este proveedor no tiene deuda pendiente. Si trajo mercadería, usá Gastos.
            </p>
          )}

          {!loading && selected && remainingTotal >= 0 && (anyDebt || applyCredit || (unconfirmed && total > 0)) && (
            <div className="space-y-1 border-t border-line pt-3 text-sm">
              {!unconfirmed && <div className="flex items-center justify-between">
                <span className="text-muted">Queda debiendo</span>
                <span className={`font-bold ${remainingTotal > total ? 'text-warning' : 'text-success-ink'}`}>
                  {formatARS(Math.max(0, remainingTotal - total))}
                </span>
              </div>}
              {total > 0 && (
                <div className="flex items-center justify-between">
                  <span className="text-muted">Sale de {cashFrom}</span>
                  <span className="font-bold text-ink">{formatARS(total)}</span>
                </div>
              )}
            </div>
          )}

          {!loading && selected && rows.length > 0 && unconfirmed && <UnconfirmedBalanceNotice paymentSaved />}

          {error && <p className="text-sm text-danger">{error}</p>}
        </div>

        <div className="shrink-0 flex gap-2 px-4 py-3 border-t border-line">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="flex-1 py-2.5 rounded-xl border border-line text-ink hover:bg-hover text-sm disabled:opacity-40"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={!canSubmit}
            className="flex-1 py-2.5 rounded-xl bg-accent text-accent-fg hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)] font-semibold text-sm disabled:opacity-40"
          >
            {saving ? 'Registrando…' : total > 0 ? 'Registrar pago' : 'Confirmar'}
          </button>
        </div>
      </div>
    </ModalLayer>
  )
}
