/**
 * Pantalla de deudas pendientes.
 * Muestra las cuentas con saldo de cada cliente en un local.
 * El saldo sale del corte más los eventos posteriores. Un saldo negativo
 * es saldo a favor y se muestra. Cero no entra en la lista.
 *
 * Accesible desde el panel de cajera (botón "📒 Fiados") y desde el Admin Hub.
 */
import { useState, useEffect, useCallback, useRef } from 'react'
import {
  civilDayFromStoredDue,
  customerDueState,
  DEBT_CANCEL_REASON_MAX,
  dueRelativeLabel,
  isDebtCancelReasonValid,
} from '@carniceria/shared'
import { formatARS, formatYmd } from '../lib/datetime'
import { ActionMenu, Button, Modal } from '../components/ui'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import type { CustomerDebtSummary, DebtEventRow, StoreRow } from '../types/hw-api'
import NumericInput from '../components/NumericInput'
import { parseNumericInput, formatIntegerWithDots } from '../lib/numericInput'
import HistoryStoreSelect from '../components/HistoryStoreSelect'

/** Un movimiento viejo de una cajera que esta PC no conoce. */
const UNKNOWN_AUTHOR = 'Usuario desconocido'

const PAYMENT_METHOD_LABELS: Record<NonNullable<DebtEventRow['paymentMethod']>, string> = {
  cash: 'Efectivo',
  debit: 'Débito',
  wallet: 'Billetera Virtual',
  credit: 'Crédito',
}

// ---------------------------------------------------------------------------
// Sub-componente: ledger de eventos de un cliente
// ---------------------------------------------------------------------------

function DebtLedger({
  events,
  openingBalance,
  labeledEventIds,
  now,
}: {
  events: DebtEventRow[]
  openingBalance: number
  labeledEventIds: ReadonlySet<string>
  now: Date
}) {
  const eventLabels: Record<DebtEventRow['eventType'], string> = {
    created: 'Deuda registrada',
    partial_payment: 'Pago parcial',
    paid: 'Pago total',
    cancelled: 'Deuda cancelada',
    reopened: 'Deuda reabierta',
  }
  const eventColors: Record<DebtEventRow['eventType'], string> = {
    created: 'text-muted',
    partial_payment: 'text-ink',
    paid: 'text-success',
    cancelled: 'text-subtle',
    reopened: 'text-muted',
  }

  return (
    <ul className="mt-2 divide-y divide-line text-xs">
      {[...events].reverse().map(e => (
        <li key={e.id} className="flex items-start justify-between gap-2 py-2">
          <div className="flex-1 min-w-0">
            <span className={`font-medium ${eventColors[e.eventType]}`}>
              {eventLabels[e.eventType]}
            </span>
            {e.paymentMethod && (
              <span className="ml-1.5 text-muted">
                · {PAYMENT_METHOD_LABELS[e.paymentMethod]}
              </span>
            )}
            {e.notes && (
              <span className="ml-1.5 text-muted truncate" title={e.notes}>— {e.notes}</span>
            )}
            {labeledEventIds.has(e.id) && civilDayFromStoredDue(e.dueDate) && (
              <span className="ml-1.5 text-amber-600/70">
                · vence {dueRelativeLabel(civilDayFromStoredDue(e.dueDate)!, now)}
              </span>
            )}
            <span className="block truncate text-subtle text-[10px]" title={e.createdByName ?? UNKNOWN_AUTHOR}>
              {new Date(e.createdAt).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })}
              {` · ${e.createdByName ?? UNKNOWN_AUTHOR}`}
            </span>
          </div>
          <span className={`shrink-0 font-semibold font-mono ${e.amount > 0 ? 'text-danger' : 'text-success'}`}>
            {e.amount > 0 ? '+' : ''}{formatARS(Math.abs(e.amount))}
          </span>
        </li>
      ))}
      {openingBalance !== 0 && (
        <li className="flex items-start justify-between gap-2 py-2">
          <span className="font-medium text-muted">Deuda anterior</span>
          <span className={`shrink-0 font-mono font-semibold ${openingBalance > 0 ? 'text-danger' : 'text-success'}`}>
            {openingBalance > 0 ? '+' : ''}{formatARS(Math.abs(openingBalance))}
          </span>
        </li>
      )}
    </ul>
  )
}

// ---------------------------------------------------------------------------
// Sub-componente: tarjeta de un cliente con deuda
// ---------------------------------------------------------------------------

interface DebtCardProps {
  summary: CustomerDebtSummary
  onPayment: () => void
  onCancel: () => void
}

function DebtCard({ summary, onPayment, onCancel }: DebtCardProps) {
  const [expanded, setExpanded] = useState(false)

  const now = new Date()
  const due = customerDueState({
    events: summary.events,
    openingBalance: summary.openingBalance,
    balance: summary.balance,
    now,
  })
  const isDue = due.overdue

  return (
    <div className="overflow-hidden rounded-2xl border border-line-strong bg-panel">
      <button
        type="button"
        onClick={() => setExpanded(p => !p)}
        className="flex w-full min-w-0 items-start gap-3 px-4 py-3 text-left hover:bg-hover"
        aria-expanded={expanded}
        title={expanded ? 'Ocultar historial' : 'Ver historial'}
      >
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 truncate text-sm font-semibold text-ink" title={summary.customerName}>{summary.customerName}</span>
            {isDue && (
              <span className="shrink-0 rounded border border-line-strong bg-raised px-1.5 py-0.5 text-[10px] text-danger">
                Vencida
              </span>
            )}
          </div>
          {(summary.customerDni || summary.customerPhone) && (
            <p className="mt-0.5 truncate text-xs text-muted">
              {[summary.customerDni, summary.customerPhone].filter(Boolean).join(' · ')}
            </p>
          )}
          <p className="mt-0.5 truncate text-xs text-muted" title={summary.storeName}>{summary.storeName}</p>
          {due.nextDueDay && (
            <p className={`mt-0.5 text-xs ${isDue ? 'text-danger' : 'text-amber-600'}`}>
              Fecha acordada: {formatYmd(due.nextDueDay)}
            </p>
          )}
        </div>
        <div className="shrink-0 text-right">
          <p className={`font-mono text-lg font-bold ${summary.balance < 0 ? 'text-success' : 'text-ink'}`}>
            {formatARS(Math.abs(summary.balance))}
          </p>
          <p className="text-[10px] text-subtle">{summary.balance < 0 ? 'saldo a favor' : 'saldo pendiente'}</p>
        </div>
        <svg
          className={`mt-1 h-4 w-4 shrink-0 text-subtle transition-transform ${expanded ? 'rotate-180' : ''}`}
          fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {summary.balance > 0.01 && (
        <div className="flex items-center gap-2 px-4 py-3">
          <Button size="sm" onClick={onPayment}>Registrar pago</Button>
          <ActionMenu
            items={[{ id: 'cancel', label: 'Cancelar deuda', danger: true, onSelect: onCancel }]}
          />
        </div>
      )}

      {expanded && (
        <div className="border-t border-line px-4 pb-3">
          <p className="mb-1 mt-2 text-[10px] text-subtle">Historial de eventos</p>
          <DebtLedger
            events={summary.events}
            openingBalance={summary.openingBalance}
            labeledEventIds={due.labeledEventIds}
            now={now}
          />
        </div>
      )}
    </div>
  )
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
// Pantalla principal
// ---------------------------------------------------------------------------

interface Props {
  onBack?: () => void
  onLogout?: () => void
  isAdmin?: boolean
}

export default function DebtsScreen({ onBack, onLogout, isAdmin = false }: Props) {
  const [debts, setDebts] = useState<CustomerDebtSummary[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [storeIdFilter, setStoreIdFilter] = useState<string>('all')
  const [availableStores, setAvailableStores] = useState<StoreRow[]>([])

  // Estado para modal de pago
  const [payTarget, setPayTarget] = useState<CustomerDebtSummary | null>(null)
  const [payLoading, setPayLoading] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)

  // Estado para cancelación con doble confirmación
  const [cancelTarget, setCancelTarget] = useState<CustomerDebtSummary | null>(null)
  const [cancelConfirm, setCancelConfirm] = useState(false)
  const [cancelLoading, setCancelLoading] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  /** Se tocó cancelar con el motivo vacío: el campo se marca en rojo. */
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

  const loadDebts = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoadingList(true)
    setListError(null)
    const res = await window.hw.getDebts(isAdmin ? { storeIdFilter } : undefined)
    setLoadingList(false)
    if (res.ok) setDebts(res.data)
    else setListError(res.error ?? 'Error al cargar deudas.')
  }, [isAdmin, storeIdFilter])

  useEffect(() => { void loadDebts() }, [loadDebts])

  useEffect(() => {
    return window.hw.onDebtSyncUpdated(() => { void loadDebts({ silent: true }) })
  }, [loadDebts])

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
    loadDebts()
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
    loadDebts()
  }

  // Alertas de vencimiento: deudas vencidas o que vencen hoy
  const dueNow = new Date()
  const dueSoonDebts = debts.filter(d => customerDueState({
    events: d.events,
    openingBalance: d.openingBalance,
    balance: d.balance,
    now: dueNow,
  }).overdue)

  const normalizeStr = (s: string) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

  const filteredDebts = search.trim()
    ? debts.filter(d => normalizeStr(d.customerName).includes(normalizeStr(search.trim())))
    : debts

  return (
    <div className="flex h-full flex-1 flex-col bg-app text-ink">
      <AdminSectionHeader
        title="Fiados / Cuentas corrientes"
        subtitle={debts.length === 0 ? 'Sin deudas pendientes' : `${debts.length} cuenta${debts.length > 1 ? 's' : ''} con saldo`}
        onBack={onBack}
        onLogout={onLogout}
        actions={
          <>
            {isAdmin && availableStores.length > 0 && (
              <div className="w-52 shrink-0">
                <HistoryStoreSelect
                  stores={availableStores}
                  value={storeIdFilter}
                  onChange={v => setStoreIdFilter(v)}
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

      {/* Alerta de vencimientos */}
      {dueSoonDebts.length > 0 && (
        <div className="border-b border-line bg-panel px-6 py-2.5">
          <p className="text-xs text-muted">
            {dueSoonDebts.length} deuda{dueSoonDebts.length > 1 ? 's' : ''} vencida{dueSoonDebts.length > 1 ? 's' : ''}: {dueSoonDebts.map(d => d.customerName).join(', ')}
          </p>
        </div>
      )}

      {/* Buscador */}
      {!loadingList && debts.length > 0 && (
        <div className="px-6 pt-4">
          <input
            type="text"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filtrar por nombre de cliente..."
            className="w-full rounded-lg border border-line bg-input px-4 py-2.5 text-sm text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
          />
        </div>
      )}

      {/* Contenido */}
      <div className="flex-1 overflow-y-auto p-6 space-y-3">
        {loadingList && (
          <p className="text-sm text-muted text-center mt-12">Cargando...</p>
        )}
        {listError && (
          <p className="text-sm text-danger text-center mt-12">{listError}</p>
        )}
        {!loadingList && !listError && debts.length === 0 && (
          <div className="mt-12 space-y-2 text-center">
            <p className="text-sm text-muted">No hay deudas pendientes.</p>
          </div>
        )}
        {!loadingList && !listError && debts.length > 0 && filteredDebts.length === 0 && (
          <p className="text-sm text-muted text-center mt-8">
            Ningún cliente coincide con "<span className="text-ink">{search}</span>".
          </p>
        )}
        {filteredDebts.map(d => (
          <DebtCard
            key={d.customerId}
            summary={d}
            onPayment={() => { setPayTarget(d); setPayError(null) }}
            onCancel={() => {
              setCancelTarget(d)
              setCancelConfirm(false)
              setCancelError(null)
              setCancelReason('')
              setCancelReasonMissing(false)
            }}
          />
        ))}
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
                : 'Cliente creado. Sin deuda no aparece en esta lista.',
            )
            void loadDebts()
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
