/**
 * Fiados: tablero de cuentas corrientes.
 * A la izquierda, una fila por cliente y local; a la derecha, la ficha del
 * elegido con sus movimientos. De entrada se ve a quién le debe; el buscador
 * encuentra también a los que están al día. Todo sale de esta PC: solo los
 * movimientos más viejos de un cliente se piden a la nube, y a mano.
 *
 * Accesible desde el panel de cajera (botón "Fiados") y desde el Admin Hub.
 */
import { useState, useEffect, useCallback, useRef } from 'react'
import {
  customerDueState,
  DEBT_CANCEL_REASON_MAX,
  isDebtCancelReasonValid,
} from '@carniceria/shared'
import { Button, Modal } from '../components/ui'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import type { CustomerDebtSummary, DebtEventRow, StoreRow } from '../types/hw-api'
import NumericInput from '../components/NumericInput'
import { parseNumericInput, formatIntegerWithDots } from '../lib/numericInput'
import { formatARS } from '../lib/datetime'
import HistoryStoreSelect from '../components/HistoryStoreSelect'
import UnconfirmedBalanceNotice from '../components/UnconfirmedBalanceNotice'
import {
  accountKey,
  DEFAULT_DEBTS_SORT,
  filterCounts,
  nextSort,
  owes,
  sortAccounts,
  visibleAccounts,
  type DebtsFilter,
  type DebtsSort,
} from '../lib/debtsBoard'
import { DebtsTable } from './debts/DebtsTable'
import { DebtAccountPanel } from './debts/DebtAccountPanel'

const PAYMENT_METHOD_LABELS: Record<NonNullable<DebtEventRow['paymentMethod']>, string> = {
  cash: 'Efectivo',
  debit: 'Débito',
  wallet: 'Billetera Virtual',
  credit: 'Crédito',
}

// ---------------------------------------------------------------------------
// Modal: registrar pago
// ---------------------------------------------------------------------------

interface PaymentModalProps {
  summary: CustomerDebtSummary
  onConfirm: (amount: number, paymentMethod: NonNullable<DebtEventRow['paymentMethod']>, notes?: string) => void
  onClose: () => void
  loading: boolean
  error: string | null
}

function DebtPaymentModal({ summary, onConfirm, onClose, loading, error }: PaymentModalProps) {
  const [amountRaw, setAmountRaw] = useState(formatIntegerWithDots(String(Math.round(summary.balance))))
  const [notes, setNotes] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<NonNullable<DebtEventRow['paymentMethod']> | null>(null)

  const amount = parseNumericInput(amountRaw) ?? 0
  const isValid = amount > 0 && amount <= summary.balance + 0.01 && paymentMethod !== null

  return (
    <Modal
      open
      onClose={loading ? () => {} : onClose}
      closeOnOverlay={!loading}
      size="sm"
      title="Registrar pago"
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose} disabled={loading}>Cancelar</Button>
          <Button
            loading={loading}
            disabled={!isValid}
            onClick={() => {
              if (!paymentMethod) return
              onConfirm(amount, paymentMethod, notes.trim() || undefined)
            }}
          >
            Confirmar
          </Button>
        </>
      }
    >
        <p className="truncate text-lg font-bold text-ink" title={summary.customerName}>{summary.customerName}</p>
        <p className="mb-4 text-xs text-muted">Saldo: {formatARS(summary.balance)}</p>
        {summary.confirmed === false && <UnconfirmedBalanceNotice className="-mt-2 mb-4" />}

        <div className="space-y-4">
        <div>
          <label className="mb-1 block text-xs text-muted">Monto cobrado</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">$</span>
            <NumericInput
              value={amountRaw}
              onChange={setAmountRaw}
              autoFocus
              className="w-full rounded-lg border border-line bg-input py-2.5 pl-7 pr-3 text-ink focus:border-line-accent focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setAmountRaw(formatIntegerWithDots(String(Math.round(summary.balance))))}
            className="mt-1 text-xs text-muted transition-colors hover:text-ink"
          >
            Paga el total · {formatARS(summary.balance)}
          </button>
        </div>

        <div>
          <p className="mb-1.5 block text-xs text-muted">Medio de pago *</p>
          <div className="grid grid-cols-2 gap-2">
            {(['cash', 'debit', 'wallet', 'credit'] as const).map(method => (
              <button
                key={method}
                type="button"
                onClick={() => setPaymentMethod(method)}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                  paymentMethod === method
                    ? 'border-line-accent bg-accent-soft text-ink'
                    : 'border-line bg-panel text-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                {PAYMENT_METHOD_LABELS[method]}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs text-muted">Notas <span className="text-subtle">(opcional)</span></label>
          <input
            type="text"
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="ej. pagó mitad en efectivo…"
            maxLength={500}
            className="w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
          />
        </div>

        {error && <p className="rounded border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}
        </div>
    </Modal>
  )
}

// ---------------------------------------------------------------------------
// Modal: alta de cliente con saldo inicial (sin venta)
// ---------------------------------------------------------------------------

interface CreateCustomerModalProps {
  isAdmin: boolean
  storeIdFilter: string
  storeName: string | null
  onClose: () => void
  onCreated: (initialDebt: number) => void
}

function CreateCustomerModal({
  isAdmin,
  storeIdFilter,
  storeName,
  onClose,
  onCreated,
}: CreateCustomerModalProps) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [dni, setDni] = useState('')
  const [debtInput, setDebtInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const debt = parseNumericInput(debtInput) ?? 0
  const canSubmit = name.trim().length > 0 && !saving

  async function handleSubmit() {
    if (!name.trim()) {
      setError('El nombre es obligatorio.')
      return
    }
    setSaving(true)
    setError(null)
    const res = await window.hw.createCustomerWithInitialDebt({
      name: name.trim(),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(dni.trim() ? { dni: dni.trim() } : {}),
      ...(debt > 0 ? { initialDebt: debt } : { initialDebt: 0 }),
      ...(isAdmin && storeIdFilter !== 'all' ? { storeId: storeIdFilter } : {}),
    })
    setSaving(false)
    if (!res.ok) {
      setError(res.error ?? 'No se pudo crear el cliente.')
      return
    }
    onCreated(debt)
  }

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      closeOnOverlay={!saving}
      size="sm"
      title="Nuevo cliente"
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button loading={saving} disabled={!canSubmit} onClick={() => { void handleSubmit() }}>
            Crear
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {isAdmin && (
          <p className="text-xs text-muted">
            {storeIdFilter === 'all'
              ? 'El cliente queda en el local de esta sesión.'
              : `Local: ${storeName ?? 'el que estás viendo'}`}
          </p>
        )}
        <div>
          <label className="mb-1 block text-xs text-muted" htmlFor="new-customer-name">Nombre *</label>
          <input
            id="new-customer-name"
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Juan García"
            maxLength={100}
            required
            autoFocus
            className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted" htmlFor="new-customer-phone">Teléfono</label>
          <input
            id="new-customer-phone"
            type="text"
            inputMode="tel"
            value={phone}
            onChange={e => setPhone(e.target.value)}
            placeholder="11-1234-5678"
            maxLength={30}
            className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted" htmlFor="new-customer-dni">DNI</label>
          <input
            id="new-customer-dni"
            type="text"
            inputMode="numeric"
            value={dni}
            onChange={e => setDni(e.target.value)}
            placeholder="12345678"
            maxLength={20}
            className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs text-muted" htmlFor="new-customer-debt">Deuda inicial ($)</label>
          <NumericInput
            id="new-customer-debt"
            value={debtInput}
            onChange={setDebtInput}
            placeholder="0"
            className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
          />
          <p className="mt-1 text-xs text-muted">Vacío o 0: solo crea el cliente, sin deuda.</p>
        </div>
        {error && (
          <p className="rounded border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>
        )}
      </div>
    </Modal>
  )
}


// ---------------------------------------------------------------------------
// Pantalla principal: tablero con la lista a la izquierda y la ficha a la derecha
// ---------------------------------------------------------------------------

interface Props {
  onBack?: () => void
  onLogout?: () => void
  isAdmin?: boolean
  /** Local con el que abre (por ejemplo, el elegido en el Resumen). */
  initialStoreId?: string
}

const FILTER_LABELS: Record<DebtsFilter, string> = {
  owe: 'Deben',
  credit: 'A favor',
  all: 'Todos',
}

export default function DebtsScreen({ onBack, onLogout, isAdmin = false, initialStoreId = 'all' }: Props) {
  const [accounts, setAccounts] = useState<CustomerDebtSummary[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<DebtsFilter>('owe')
  const [sort, setSort] = useState<DebtsSort>(DEFAULT_DEBTS_SORT)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [storeIdFilter, setStoreIdFilter] = useState<string>(initialStoreId)
  const [availableStores, setAvailableStores] = useState<StoreRow[]>([])

  // Estado para modal de pago
  const [payTarget, setPayTarget] = useState<CustomerDebtSummary | null>(null)
  const [payLoading, setPayLoading] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)

  // Estado para modal de cancelación
  const [cancelTarget, setCancelTarget] = useState<CustomerDebtSummary | null>(null)
  const [cancelLoading, setCancelLoading] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelConfirm, setCancelConfirm] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelReasonMissing, setCancelReasonMissing] = useState(false)
  const cancelReasonRef = useRef<HTMLInputElement>(null)

  function askCancelConfirm() {
    if (!isDebtCancelReasonValid(cancelReason)) {
      setCancelReasonMissing(true)
      cancelReasonRef.current?.focus()
      return
    }
    setCancelConfirm(true)
  }

  const [showCreate, setShowCreate] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  // Cargar locales al montar (solo admin)
  useEffect(() => {
    if (!isAdmin) return
    window.hw.getStores().then(r => {
      if (r.ok) setAvailableStores(r.data)
    })
  }, [isAdmin])

  const loadAccounts = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoadingList(true)
    setListError(null)
    const res = await window.hw.getDebts({
      ...(isAdmin ? { storeIdFilter } : {}),
      includeSettled: true,
    })
    setLoadingList(false)
    if (res.ok) setAccounts(res.data)
    else setListError(res.error ?? 'No se pudieron cargar los fiados.')
  }, [isAdmin, storeIdFilter])

  useEffect(() => { void loadAccounts() }, [loadAccounts])

  useEffect(() => {
    return window.hw.onDebtSyncUpdated(() => { void loadAccounts({ silent: true }) })
  }, [loadAccounts])

  async function handlePayment(
    amount: number,
    paymentMethod: NonNullable<DebtEventRow['paymentMethod']>,
    notes?: string,
  ) {
    if (!payTarget) return
    setPayLoading(true)
    setPayError(null)
    const res = await window.hw.addDebtPayment({
      customerId: payTarget.customerId,
      amount,
      paymentMethod,
      notes,
      storeId: payTarget.storeId,
    })
    setPayLoading(false)
    if (!res.ok) {
      setPayError(res.error ?? 'Error al registrar el pago.')
      return
    }
    setPayTarget(null)
    void loadAccounts({ silent: true })
  }

  async function handleCancelDebt() {
    if (!cancelTarget) return
    setCancelLoading(true)
    setCancelError(null)
    const res = await window.hw.cancelDebt({
      customerId: cancelTarget.customerId,
      storeId: cancelTarget.storeId,
      reason: cancelReason.trim(),
    })
    setCancelLoading(false)
    if (!res.ok) {
      setCancelError(res.error ?? 'Error al cancelar la deuda.')
      return
    }
    setCancelTarget(null)
    setCancelConfirm(false)
    setCancelReason('')
    void loadAccounts({ silent: true })
  }

  const dueNow = new Date()
  const overdueAccounts = accounts.filter(account => owes(account) && customerDueState({
    events: account.events,
    openingBalance: account.openingBalance,
    balance: account.balance,
    now: dueNow,
  }).overdue)
  const overdueKeys = new Set(overdueAccounts.map(accountKey))

  const counts = filterCounts(accounts)
  const searching = search.trim().length > 0
  const rows = sortAccounts(visibleAccounts(accounts, filter, search), sort)
  const selected = accounts.find(account => accountKey(account) === selectedKey) ?? null
  const showStore = isAdmin && storeIdFilter === 'all'

  const subtitle = counts.owe === 0
    ? 'Nadie debe'
    : `${counts.owe} ${counts.owe === 1 ? 'cuenta debe' : 'cuentas deben'}`

  return (
    <div className="flex h-full flex-1 flex-col bg-app text-ink">
      <AdminSectionHeader
        title="Fiados / Cuentas corrientes"
        subtitle={loadingList ? undefined : subtitle}
        onBack={onBack}
        onLogout={onLogout}
        actions={
          <>
            {isAdmin && availableStores.length > 0 && (
              <div className="w-52 shrink-0">
                <HistoryStoreSelect
                  stores={availableStores}
                  value={storeIdFilter}
                  onChange={v => { setStoreIdFilter(v); setSelectedKey(null) }}
                />
              </div>
            )}
            <Button size="sm" onClick={() => { setShowCreate(true); setNotice(null) }}>
              Nuevo cliente
            </Button>
          </>
        }
      />

      {notice && (
        <div className="border-b border-line bg-panel px-6 py-2.5">
          <p className="text-xs text-ink">{notice}</p>
        </div>
      )}

      {overdueAccounts.length > 0 && (
        <div className="border-b border-line bg-panel px-6 py-2.5">
          <p className="min-w-0 truncate text-xs text-muted" title={overdueAccounts.map(a => a.customerName).join(', ')}>
            <span className="font-medium text-danger">
              {overdueAccounts.length} {overdueAccounts.length === 1 ? 'deuda vencida' : 'deudas vencidas'}:
            </span>{' '}
            {overdueAccounts.map(a => a.customerName).join(', ')}
          </p>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(24rem,34rem)]">
        {/* Lista */}
        <div className="flex min-h-0 flex-col border-line bg-panel lg:border-r">
          <div className="shrink-0 space-y-3 border-b border-line px-6 py-4">
            <div className="relative">
              <svg
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                aria-label="Buscar cliente"
                placeholder="Buscar por nombre, teléfono o DNI"
                className="w-full rounded-lg border border-line bg-input py-2 pl-9 pr-3 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
              />
            </div>
            {accounts.some(account => account.confirmed === false) && <UnconfirmedBalanceNotice />}
            {searching ? (
              <p className="text-xs text-muted" aria-live="polite">
                {rows.length === 1 ? '1 cliente' : `${rows.length} clientes`}, también los que están al día
              </p>
            ) : (
              <div role="radiogroup" aria-label="Qué cuentas mostrar" className="inline-flex rounded-lg border border-line bg-app p-0.5">
                {(Object.keys(FILTER_LABELS) as DebtsFilter[]).map(id => {
                  const active = filter === id
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setFilter(id)}
                      className={`rounded-md px-3 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        active ? 'bg-panel font-medium text-ink shadow-sm' : 'text-muted hover:text-ink'
                      }`}
                    >
                      {FILTER_LABELS[id]} <span className="tabular-nums text-subtle">{counts[id]}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loadingList && <p className="px-6 py-8 text-sm text-muted">Cargando…</p>}
            {listError && <p className="px-6 py-8 text-sm text-danger">{listError}</p>}
            {!loadingList && !listError && rows.length === 0 && (
              <div className="px-6 py-10">
                {searching ? (
                  <p className="text-sm text-muted">
                    Nadie se llama «<span className="text-ink">{search.trim()}</span>». Si es un cliente nuevo, cargalo con «Nuevo cliente».
                  </p>
                ) : filter === 'owe' ? (
                  <p className="text-sm text-muted">Nadie debe. Los clientes al día están en «Todos».</p>
                ) : filter === 'credit' ? (
                  <p className="text-sm text-muted">Nadie tiene saldo a favor.</p>
                ) : (
                  <p className="text-sm text-muted">Todavía no hay clientes. Se cargan al fiar o con «Nuevo cliente».</p>
                )}
              </div>
            )}
            {!loadingList && !listError && rows.length > 0 && (
              <DebtsTable
                rows={rows}
                showStore={showStore}
                sort={sort}
                onSort={key => setSort(prev => nextSort(prev, key))}
                selectedKey={selectedKey}
                onSelect={row => setSelectedKey(accountKey(row))}
                overdueKeys={overdueKeys}
              />
            )}
          </div>
        </div>

        {/* Ficha */}
        <div className="flex min-h-0 flex-col border-t border-line bg-panel lg:border-t-0">
          {selected ? (
            <DebtAccountPanel
              key={accountKey(selected)}
              account={selected}
              showStore={isAdmin}
              canReadOlder={isAdmin}
              onPayment={() => { setPayTarget(selected); setPayError(null) }}
              onCancel={() => {
                setCancelTarget(selected)
                setCancelConfirm(false)
                setCancelError(null)
                setCancelReason('')
                setCancelReasonMissing(false)
              }}
            />
          ) : (
            <div className="flex flex-1 flex-col justify-center px-10 py-12">
              <p className="text-sm font-medium text-ink">Elegí un cliente de la lista</p>
              <p className="mt-1 max-w-xs text-sm text-muted">
                Acá se ven su saldo y cada movimiento, con quién lo hizo y por qué. Con ↑ y ↓ pasás de uno a otro.
              </p>
            </div>
          )}
        </div>
      </div>

      {showCreate && (
        <CreateCustomerModal
          isAdmin={isAdmin}
          storeIdFilter={storeIdFilter}
          storeName={availableStores.find(s => s.id === storeIdFilter)?.name ?? null}
          onClose={() => setShowCreate(false)}
          onCreated={initialDebt => {
            setShowCreate(false)
            setNotice(
              initialDebt > 0
                ? 'Cliente creado con deuda inicial.'
                : 'Cliente creado. Como no debe, está en «Todos».',
            )
            void loadAccounts({ silent: true })
          }}
        />
      )}

      {/* Modal de pago */}
      {payTarget && (
        <DebtPaymentModal
          summary={payTarget}
          onConfirm={handlePayment}
          onClose={() => setPayTarget(null)}
          loading={payLoading}
          error={payError}
        />
      )}

      {/* Modal de cancelación con doble confirmación */}
      {cancelTarget && (
        <Modal
          open
          onClose={cancelLoading ? () => {} : () => setCancelTarget(null)}
          closeOnOverlay={!cancelLoading}
          size="sm"
          title="Cancelar deuda"
          footer={
            !cancelConfirm ? (
              <>
                <Button variant="secondary" className="mr-auto" onClick={() => setCancelTarget(null)} disabled={cancelLoading}>
                  Volver sin cancelar
                </Button>
                <Button variant="danger" onClick={askCancelConfirm}>
                  Cancelar la deuda
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" className="mr-auto" onClick={() => setCancelConfirm(false)} disabled={cancelLoading}>
                  No, volver
                </Button>
                <Button variant="danger" loading={cancelLoading} onClick={() => void handleCancelDebt()}>
                  Sí, cancelar
                </Button>
              </>
            )
          }
        >
            <p className="text-sm text-ink">
              ¿Cancelar la deuda de <strong>{cancelTarget.customerName}</strong> por{' '}
              <strong className="text-amber-600">{formatARS(cancelTarget.balance)}</strong>?
            </p>
            <p className="mt-2 text-xs text-muted">
              El saldo quedará en cero. La acción quedará registrada en el historial y no borrará los eventos anteriores.
            </p>
            <div className="mt-3">
              <label htmlFor="cancel-debt-reason" className="mb-1 block text-xs text-muted">
                Motivo <span className="text-danger">(obligatorio)</span>
              </label>
              <input
                id="cancel-debt-reason"
                ref={cancelReasonRef}
                type="text"
                value={cancelReason}
                onChange={e => {
                  setCancelReason(e.target.value)
                  if (cancelReasonMissing) setCancelReasonMissing(false)
                }}
                disabled={cancelConfirm || cancelLoading}
                aria-invalid={cancelReasonMissing}
                placeholder="ej. se acordó con el cliente, error de carga…"
                maxLength={DEBT_CANCEL_REASON_MAX}
                className={`w-full rounded-lg border bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none disabled:opacity-60 ${
                  cancelReasonMissing ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent'
                }`}
              />
              <p className={`mt-1 text-[11px] ${cancelReasonMissing ? 'text-danger' : 'text-subtle'}`}>
                Contá por qué se cancela la deuda.
              </p>
            </div>
            {cancelConfirm && (
              <p className="mt-3 text-center text-xs font-medium text-danger">¿Confirmás? Esta acción no se puede revertir.</p>
            )}
            {cancelError && <p className="mt-3 text-xs text-danger">{cancelError}</p>}
        </Modal>
      )}
    </div>
  )
}
