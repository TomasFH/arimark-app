/**
 * ProvidersScreen — cuenta de proveedores.
 *
 * El admin ve la deuda combinada y puede crear, editar, ocultar, saldar, registrar y ajustar.
 * La cajera entra desde Mercadería recibida y solo lee el historial y el saldo.
 * Le paga al proveedor desde Gastos del turno.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { formatARS, toLocalDateTime, toVisitStamp, utcToLocalYmd } from '../lib/datetime'
import { formatIntegerWithDots, parseNumericInput } from '../lib/numericInput'
import NumericInput from '../components/NumericInput'
import { isAdminAdjustNote, formatAdminAdjustNote, adminAdjustNoteText, providerAccountSaleLabel } from '../lib/providerLedgerNotes'
import { normalizeProviderAccount } from '../lib/providerAccount'
import UnconfirmedBalanceNotice from '../components/UnconfirmedBalanceNotice'
import type { ProviderWithDebtRow, ProviderRow, ProviderAccountHistory, ProviderDebtEventRow, StoreRow } from '../types/hw-api'
import { formatPhoneInput, parsePhoneNumber, digitsOnly } from '../lib/phoneInput'
import { ActionMenu, Button, CollapseReveal, ModalCloseButton, ModalLayer } from '../components/ui'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import VisitRevisionNote from '../components/VisitRevisionNote'

interface Props {
  onBack: () => void
  onLogout: () => void
  onOpenVisit?: (visit: { id: string; createdAt: string }) => void
  /** Abre la cuenta de este proveedor al entrar desde Mercadería recibida. */
  focusAccount?: { providerId: string; providerName: string; storeId?: string } | null
  /**
   * El admin salda, registra y ajusta. La cajera solo mira la cuenta;
   * le paga al proveedor desde Gastos del turno.
   */
  canManageDebt?: boolean
  /** Local de la sesión. La cuenta abierta desde Mercadería recibida arranca en esa pestaña. */
  sessionStoreId?: string
}

type ModalMode =
  | { type: 'none' }
  | { type: 'create' }
  | { type: 'edit'; provider: ProviderRow }
  | { type: 'remove'; provider: ProviderWithDebtRow }
  | { type: 'compensate'; provider: ProviderWithDebtRow }
  | { type: 'history'; provider: ProviderWithDebtRow; initialStoreId?: string }

function storeBalanceDisplay(balance: number): { label: string; className: string } {
  if (balance > 0) return { label: formatARS(balance), className: 'text-danger' }
  if (balance < 0) return { label: `A favor ${formatARS(-balance)}`, className: 'text-success' }
  return { label: 'Al día', className: 'text-muted' }
}

const HISTORY_PAGE = 20

const FIELD =
  'w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-line-accent'

function initialLedgerStoreId(stores: Array<{ storeId: string }>): string {
  if (stores.length === 1) return stores[0].storeId
  return ''
}

function LedgerStoreSelect({
  stores,
  value,
  onChange,
}: {
  stores: Array<{ storeId: string; storeName: string }>
  value: string
  onChange: (id: string) => void
}) {
  if (stores.length <= 1) return null
  return (
    <div className="space-y-1">
      <label className="text-sm text-muted">Local</label>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className={FIELD}
      >
        <option value="">Seleccioná un local</option>
        {stores.map(s => (
          <option key={s.storeId} value={s.storeId}>{s.storeName}</option>
        ))}
      </select>
    </div>
  )
}

export default function ProvidersScreen({ onBack, onLogout, onOpenVisit, focusAccount = null, canManageDebt = true, sessionStoreId }: Props) {
  const [loading, setLoading] = useState(true)
  const [list, setList] = useState<ProviderWithDebtRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [modal, setModal] = useState<ModalMode>({ type: 'none' })
  const [showArchived, setShowArchived] = useState(false)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [compensatingId, setCompensatingId] = useState<string | null>(null)

  async function load(silent = false) {
    if (!silent) setLoading(true)
    setError(null)
    const r = await window.hw.getProvidersWithDebt(
      showArchived ? { includeArchived: true } : undefined,
    )
    if (!silent) setLoading(false)
    if (r.ok) {
      setList(showArchived ? r.data.filter(p => p.archivedAt) : r.data)
    } else {
      setError(r.error ?? 'Error al cargar proveedores.')
    }
  }

  useEffect(() => {
    if (!canManageDebt) {
      setLoading(false)
      setList([])
      setError(null)
      return
    }
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showArchived, canManageDebt])

  // Saldos sin confirmar: se actualizan solos cuando vuelve internet.
  const listUnconfirmed = list.some(p => p.confirmed === false)
  useEffect(() => {
    if (!canManageDebt || !listUnconfirmed) return
    return window.hw.onDebtSyncUpdated(() => { void load(true) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManageDebt, listUnconfirmed, showArchived])

  const openedFocusAccount = useRef<string | null>(null)
  useEffect(() => {
    if (!focusAccount) {
      openedFocusAccount.current = null
      return
    }
    if (loading) return
    if (openedFocusAccount.current === focusAccount.providerId) return
    openedFocusAccount.current = focusAccount.providerId
    const found = list.find(provider => provider.id === focusAccount.providerId)
    setModal({
      type: 'history',
      initialStoreId: focusAccount.storeId ?? sessionStoreId,
      provider: found ?? {
        id: focusAccount.providerId,
        name: focusAccount.providerName,
        total: 0,
        perStore: [],
        confirmed: true,
      },
    })
  }, [focusAccount, loading, list])

  const sorted = useMemo(() => {
    function rank(p: ProviderWithDebtRow): number {
      if (p.total > 0 || p.perStore.some(s => s.balance > 0)) return 0
      if (p.total < 0 || p.perStore.some(s => s.balance < 0)) return 1
      return 2
    }
    return [...list].sort((a, b) => {
      const byMoney = rank(a) - rank(b)
      if (byMoney !== 0) return byMoney
      return a.name.localeCompare(b.name, 'es')
    })
  }, [list])

  function rowMoney(p: ProviderWithDebtRow): { label: string; className: string } {
    const owes = p.perStore.some(s => s.balance > 0)
    const credit = p.perStore.some(s => s.balance < 0)
    if (p.total > 0) return { label: formatARS(p.total), className: 'text-danger' }
    if (p.total < 0) return { label: formatARS(-p.total), className: 'text-success' }
    if (owes && credit) return { label: 'Compensado', className: 'text-muted' }
    if (owes) return { label: 'Debe', className: 'text-danger' }
    return { label: 'Al día', className: 'text-muted' }
  }

  function toggleExpand(id: string) {
    setExpandedId(prev => prev === id ? null : id)
  }

  async function handleRestore(provider: ProviderWithDebtRow) {
    setRestoringId(provider.id)
    setError(null)
    const r = await window.hw.unarchiveProvider({ id: provider.id })
    setRestoringId(null)
    if (!r.ok) {
      setError(r.error ?? 'No se pudo restaurar.')
      return
    }
    await load()
  }

  async function handleCompensate(provider: ProviderWithDebtRow) {
    setCompensatingId(provider.id)
    setError(null)
    const r = await window.hw.compensateProviderStores({ providerId: provider.id })
    setCompensatingId(null)
    if (!r.ok) {
      setModal({ type: 'none' })
      setError(r.error ?? 'No se pudo compensar entre locales.')
      return
    }
    setModal({ type: 'none' })
    await load()
  }

  return (
    <div className="flex flex-col h-screen bg-app text-ink">
      <AdminSectionHeader
        title="Proveedores"
        subtitle={showArchived ? 'Eliminados — restaurar para volver a usarlos' : 'Deuda combinada entre todos los locales'}
        onBack={onBack}
        onLogout={onLogout}
        actions={
          canManageDebt && !showArchived ? (
            <Button size="sm" onClick={() => setModal({ type: 'create' })}>+ Nuevo</Button>
          ) : undefined
        }
      />

      <div className="flex-1 overflow-x-hidden overflow-y-auto">
        {loading && (
          <div className="flex justify-center items-center py-16">
            <p className="text-muted text-sm">Cargando proveedores…</p>
          </div>
        )}

        {error && !loading && (
          <div className="mx-4 mt-4 p-4 rounded-xl bg-danger/10 border border-danger/40">
            <p className="text-danger text-sm">{error}</p>
            <button onClick={() => void load()} className="mt-2 text-xs text-ink hover:underline">
              Reintentar
            </button>
          </div>
        )}

        {canManageDebt && !loading && !error && (
          <div className="mx-auto w-full max-w-[1600px] px-4 py-4">
            {listUnconfirmed && <UnconfirmedBalanceNotice className="mb-4" />}
            <div className="mb-4 grid max-w-xs grid-cols-2 rounded-xl bg-raised p-1" role="tablist" aria-label="Estado de los proveedores">
              <button
                type="button"
                role="tab"
                aria-selected={!showArchived}
                onClick={() => setShowArchived(false)}
                className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
                  !showArchived ? 'bg-panel text-ink shadow-[0_1px_2px_rgba(28,28,30,0.12)]' : 'text-muted hover:text-ink'
                }`}
              >
                Activos
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={showArchived}
                onClick={() => setShowArchived(true)}
                className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
                  showArchived ? 'bg-panel text-ink shadow-[0_1px_2px_rgba(28,28,30,0.12)]' : 'text-muted hover:text-ink'
                }`}
              >
                Eliminados
              </button>
            </div>
            {list.length === 0 && (
              <div className="text-center py-12">
                <p className="text-muted text-sm">
                  {showArchived ? 'No hay proveedores eliminados.' : 'No hay proveedores registrados.'}
                </p>
                {!showArchived && (
                  <p className="text-subtle text-xs mt-1">Los proveedores se crean al registrar gastos o desde el botón "+ Nuevo".</p>
                )}
              </div>
            )}

            {sorted.length > 0 && (
            <div className="space-y-2">
            {sorted.map(p => {
              const isExpanded = expandedId === p.id
              const anyStoreHasDebt = p.perStore.some(s => s.balance > 0)
              const anyStoreHasCredit = p.perStore.some(s => s.balance < 0)
              const money = rowMoney(p)

              return (
                <div key={p.id} className="overflow-hidden rounded-xl border border-line bg-panel">
                  <div className={`flex items-center gap-2 px-4 py-3 ${isExpanded ? 'bg-hover' : 'hover:bg-hover'}`}>
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      onClick={() => toggleExpand(p.id)}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink" title={p.name}>{p.name}</p>
                        {p.phone && (
                          <p className="truncate text-xs text-muted" title={formatPhoneInput(p.phone)}>
                            {formatPhoneInput(p.phone)}
                          </p>
                        )}
                      </div>
                      <span className={`shrink-0 text-sm font-semibold tabular-nums ${money.className}`}>
                        {money.label}
                      </span>
                      <svg
                        className={`h-3.5 w-3.5 shrink-0 text-subtle transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}
                        aria-hidden
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
                      </svg>
                    </button>

                    <ActionMenu
                      items={
                        showArchived
                          ? [{
                              id: 'restore',
                              label: restoringId === p.id ? 'Restaurando…' : 'Restaurar',
                              disabled: restoringId === p.id,
                              onSelect: () => { void handleRestore(p) },
                            }]
                          : [
                              { id: 'history', label: 'Historial', onSelect: () => setModal({ type: 'history', provider: p }) },
                              {
                                id: 'edit',
                                label: 'Editar',
                                onSelect: () => setModal({
                                  type: 'edit',
                                  provider: { id: p.id, name: p.name, phone: p.phone, notes: p.notes, intakeKind: null },
                                }),
                              },
                              ...(anyStoreHasDebt && anyStoreHasCredit
                                ? [{
                                    id: 'compensate',
                                    label: compensatingId === p.id ? 'Compensando…' : 'Compensar entre locales',
                                    disabled: compensatingId === p.id,
                                    onSelect: () => setModal({ type: 'compensate', provider: p }),
                                  }]
                                : []),
                              { id: 'remove', label: 'Eliminar', danger: true, onSelect: () => setModal({ type: 'remove', provider: p }) },
                            ]
                      }
                    />
                  </div>

                  <CollapseReveal open={isExpanded}>
                    <div className="mx-3 mb-3 mt-1 overflow-hidden rounded-lg bg-app">
                      {p.perStore.length === 0 && (
                        <p className="px-3 py-2.5 text-xs text-muted">Sin eventos de deuda registrados.</p>
                      )}
                      {p.perStore.map((s, index) => {
                        const display = storeBalanceDisplay(s.balance)
                        return (
                          <div
                            key={s.storeId}
                            className={`flex items-center justify-between gap-3 px-3 py-2.5 ${index > 0 ? 'border-t border-line' : ''}`}
                          >
                            <p className="min-w-0 flex-1 truncate text-sm text-ink" title={s.storeName}>{s.storeName}</p>
                            <p className={`shrink-0 text-sm font-semibold tabular-nums ${display.className}`}>
                              {display.label}
                            </p>
                          </div>
                        )
                      })}
                    </div>
                  </CollapseReveal>
                </div>
              )
            })}
            </div>
            )}
          </div>
        )}
      </div>

      {/* Modales */}
      {modal.type === 'create' && (
        <ProviderFormModal
          title="Nuevo proveedor"
          onSave={async (name, phone, notes) => {
            const r = await window.hw.createProvider({ name, phone: phone || undefined, notes: notes || undefined })
            if (!r.ok) return r.error ?? 'Error al crear proveedor.'
            setModal({ type: 'none' })
            void load()
            return null
          }}
          onRestored={() => {
            setModal({ type: 'none' })
            void load()
          }}
          onCancel={() => setModal({ type: 'none' })}
        />
      )}

      {modal.type === 'edit' && (
        <ProviderFormModal
          title="Editar proveedor"
          initialName={modal.provider.name}
          initialPhone={modal.provider.phone ?? ''}
          initialNotes={modal.provider.notes ?? ''}
          excludeId={modal.provider.id}
          onSave={async (name, phone, notes) => {
            const r = await window.hw.updateProvider({ id: modal.provider.id, name, phone: phone || null, notes: notes || null })
            if (!r.ok) return r.error ?? 'Error al actualizar proveedor.'
            setModal({ type: 'none' })
            void load()
            return null
          }}
          onCancel={() => setModal({ type: 'none' })}
        />
      )}

      {modal.type === 'remove' && (
        <RemoveProviderModal
          providerName={modal.provider.name}
          onDelete={async () => {
            const r = await window.hw.deleteProvider({ id: modal.provider.id })
            if (!r.ok) return r.error ?? 'Error al eliminar proveedor.'
            setModal({ type: 'none' })
            void load()
            return null
          }}
          onCancel={() => setModal({ type: 'none' })}
        />
      )}

      {modal.type === 'compensate' && (
        <CompensateConfirmModal
          providerName={modal.provider.name}
          saving={compensatingId === modal.provider.id}
          onConfirm={() => void handleCompensate(modal.provider)}
          onCancel={() => setModal({ type: 'none' })}
        />
      )}

      {modal.type === 'history' && (
        <ProviderDebtHistoryModal
          provider={modal.provider}
          initialStoreId={modal.initialStoreId}
          canManageDebt={canManageDebt}
          onClose={() => {
            setModal({ type: 'none' })
            if (!canManageDebt) onBack()
          }}
          onSettled={() => void load()}
          onOpenVisit={onOpenVisit}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sub-componentes
// ---------------------------------------------------------------------------

interface ProviderFormModalProps {
  title: string
  initialName?: string
  initialPhone?: string
  initialNotes?: string
  excludeId?: string
  onSave: (name: string, phone: string, notes: string) => Promise<string | null>
  onRestored?: () => void
  onCancel: () => void
}

function ProviderFormModal({
  title,
  initialName = '',
  initialPhone = '',
  initialNotes = '',
  excludeId,
  onSave,
  onRestored,
  onCancel,
}: ProviderFormModalProps) {
  const [name, setName] = useState(initialName)
  const [phone, setPhone] = useState(() => formatPhoneInput(initialPhone))
  const [notes, setNotes] = useState(initialNotes)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [known, setKnown] = useState<ProviderRow[]>([])

  useEffect(() => {
    void window.hw.listProviders({ includeArchived: true }).then(r => {
      if (r.ok) setKnown(r.data)
    })
  }, [])

  const clash = known.find(p =>
    p.name.toLowerCase().trim() === name.trim().toLowerCase() && p.id !== excludeId,
  )

  async function handleSave() {
    if (!name.trim()) { setError('El nombre es obligatorio.'); return }
    if (clash && !clash.archivedAt) {
      setError('Ya existe un proveedor con ese nombre. Abrilo de la lista o usá otro nombre.')
      return
    }
    if (clash?.archivedAt) {
      setError('Ese nombre está en Eliminados. Restauralo o usá otro nombre.')
      return
    }
    setSaving(true)
    setError(null)
    const phoneToSave = parsePhoneNumber(phone) ?? digitsOnly(phone)
    const err = await onSave(name.trim(), phoneToSave, notes.trim())
    setSaving(false)
    if (err) setError(err)
  }

  async function handleRestore() {
    if (!clash?.id) return
    setSaving(true)
    setError(null)
    const r = await window.hw.unarchiveProvider({ id: clash.id })
    setSaving(false)
    if (!r.ok) { setError(r.error ?? 'No se pudo restaurar.'); return }
    onRestored?.()
    if (!onRestored) onCancel()
  }

  return (
    <ModalLayer onClose={onCancel} className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 animate-overlay-fade">
      <div className="bg-panel rounded-2xl border border-line w-full max-w-sm shadow-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold" title={title}>{title}</h2>
          <ModalCloseButton onClick={onCancel} />
        </div>

        <div className="space-y-1">
          <label className="text-sm text-muted">Nombre *</label>
          <input
            type="text"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Nombre del proveedor"
            maxLength={100}
            autoFocus
            className={FIELD}
          />
        </div>

        <div className="space-y-1">
          <label className="text-sm text-muted">Teléfono (opcional)</label>
          <input
            type="text"
            value={phone}
            onChange={e => setPhone(formatPhoneInput(e.target.value))}
            placeholder="11-1234-5678"
            inputMode="tel"
            maxLength={50}
            className={FIELD}
          />
        </div>

        <div className="space-y-1">
          <label className="text-sm text-muted">Notas (opcional)</label>
          <input
            type="text"
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Días de visita, productos…"
            maxLength={300}
            className={FIELD}
          />
        </div>

        {clash && !clash.archivedAt && (
          <p className="text-sm text-amber-300">
            Ya existe un proveedor con ese nombre. No se puede duplicar: abrilo de la lista o usá otro nombre.
          </p>
        )}
        {clash?.archivedAt && (
          <div className="rounded-xl border border-amber-800/60 bg-amber-950/30 px-3 py-2 space-y-2">
            <p className="text-sm text-amber-200">
              Ese nombre está en Eliminados. Restauralo para recuperar el historial, o usá otro nombre.
            </p>
            <button
              type="button"
              onClick={() => void handleRestore()}
              disabled={saving}
              className="w-full py-2 rounded-lg bg-amber-700 hover:bg-amber-600 text-sm font-medium disabled:opacity-40"
            >
              {saving ? 'Restaurando…' : `Restaurar ${clash.name}`}
            </button>
          </div>
        )}
        {error && <p className="text-danger text-sm">{error}</p>}

        <div className="flex gap-2 pt-1">
          <button
            onClick={onCancel}
            disabled={saving}
            className="flex-1 py-2.5 rounded-xl border border-line text-ink hover:bg-hover transition-colors disabled:opacity-40 text-sm"
          >
            Cancelar
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving || !!clash}
            className="flex-1 py-2.5 rounded-xl bg-accent hover:bg-accent font-semibold transition-colors disabled:opacity-40 text-sm"
          >
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </ModalLayer>
  )
}

// ---------------------------------------------------------------------------

interface ProviderDebtHistoryModalProps {
  provider: ProviderWithDebtRow
  /** Pestaña inicial. Sin valor, abre en Todos (el hub de admin). */
  initialStoreId?: string
  onClose: () => void
  onSettled?: () => void
  onOpenVisit?: (visit: { id: string; createdAt: string }) => void
}

function dayMonth(utc: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(utcToLocalYmd(utc))
  if (!match) return ''
  return `${match[3]}/${match[2]}`
}

function openingLines(
  openings: ProviderAccountHistory['openings'],
  firstAt: Map<string, string>,
  storeFilter: string | null,
): Array<ProviderDebtEventRow & { runningBalance: number; opening: true; openingLabel: string }> {
  if (openings.length === 0) return []
  const dated = openings.map(opening => {
    const at = firstAt.get(opening.storeId) || opening.checkpointAt || ''
    const date = at ? dayMonth(at) : ''
    return { opening, at, date, label: date ? `Saldo anterior al ${date}` : 'Saldo anterior' }
  })
  const oneLine = storeFilter != null || new Set(dated.map(row => row.date)).size <= 1
  if (oneLine) {
    const date = dated.find(row => row.date)?.date ?? ''
    return [{
      id: storeFilter ? `corte:${storeFilter}` : 'corte',
      type: 'debt',
      amount: 0,
      storeId: storeFilter ?? '',
      storeName: '',
      createdAt: '',
      createdByName: '',
      expenseId: null,
      opening: true,
      openingLabel: date ? `Saldo anterior al ${date}` : 'Saldo anterior',
      runningBalance: openings.reduce((sum, opening) => sum + opening.balance, 0),
    }]
  }
  return dated
    .sort((a, b) => a.at.localeCompare(b.at) || a.opening.storeName.localeCompare(b.opening.storeName, 'es'))
    .map(row => ({
      id: `corte:${row.opening.storeId}`,
      type: 'debt' as const,
      amount: 0,
      storeId: row.opening.storeId,
      storeName: row.opening.storeName,
      createdAt: '',
      createdByName: '',
      expenseId: null,
      opening: true as const,
      openingLabel: `${row.label} · ${row.opening.storeName}`,
      runningBalance: row.opening.balance,
    }))
}

function ProviderDebtHistoryModal({ provider, initialStoreId, onClose, onSettled, onOpenVisit, canManageDebt = true }: ProviderDebtHistoryModalProps & { canManageDebt?: boolean }) {
  const [loading, setLoading] = useState(true)
  const [account, setAccount] = useState<ProviderAccountHistory>({ openings: [], events: [], confirmed: true })
  const [error, setError] = useState<string | null>(null)
  const [storeFilter, setStoreFilter] = useState<string | null>(initialStoreId ?? null)
  const [stores, setStores] = useState<StoreRow[]>([])
  const [overlay, setOverlay] = useState<'none' | 'settle' | 'debt' | 'adjust'>('none')
  const [page, setPage] = useState(0)
  const historyListRef = useRef<HTMLDivElement>(null)

  async function fetchHistory() {
    setLoading(true)
    setError(null)
    const r = await window.hw.getProviderDebtHistory({ providerId: provider.id })
    setLoading(false)
    if (r.ok) {
      setAccount(normalizeProviderAccount(r.data))
    } else {
      setError(r.error ?? 'Error al cargar historial.')
    }
  }

  useEffect(() => {
    void fetchHistory()
    void window.hw.getStores().then(r => {
      if (r.ok) setStores(r.data.filter(s => !s.archivedAt))
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider.id])

  // Sin confirmar: se vuelve a leer cuando la nube manda novedades (vuelve internet).
  useEffect(() => {
    if (account.confirmed) return
    return window.hw.onDebtSyncUpdated(() => { void fetchHistory() })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.confirmed, provider.id])

  const events = account.events

  const storeList = useMemo(() => {
    const seen = new Set<string>()
    const result: Array<{ storeId: string; storeName: string }> = []
    for (const opening of account.openings) {
      if (!seen.has(opening.storeId)) {
        seen.add(opening.storeId)
        result.push({ storeId: opening.storeId, storeName: opening.storeName })
      }
    }
    for (const evt of events) {
      if (!seen.has(evt.storeId)) {
        seen.add(evt.storeId)
        result.push({ storeId: evt.storeId, storeName: evt.storeName })
      }
    }
    for (const s of stores) {
      if (!seen.has(s.id)) {
        seen.add(s.id)
        result.push({ storeId: s.id, storeName: s.name })
      }
    }
    return result
  }, [account.openings, events, stores])

  const displayEvents = useMemo(() => {
    const filtered = storeFilter
      ? events.filter(e => e.storeId === storeFilter)
      : events
    const openings = account.openings.filter(opening =>
      opening.hasCheckpoint && (!storeFilter || opening.storeId === storeFilter),
    )
    const openingBalance = openings.reduce((sum, opening) => sum + opening.balance, 0)
    const chronological = [...filtered].sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt) || (a.sequence ?? 2) - (b.sequence ?? 2),
    )
    const firstAt = new Map<string, string>()
    for (const evt of chronological) {
      if (evt.createdAt && !firstAt.has(evt.storeId)) firstAt.set(evt.storeId, evt.createdAt)
    }
    let balance = openingBalance
    const lines: Array<ProviderDebtEventRow & { runningBalance: number; opening?: boolean; openingLabel?: string }> = chronological.map(evt => {
      balance += evt.type === 'debt' ? evt.amount : -evt.amount
      return { ...evt, runningBalance: balance }
    })
    const openingRows = openingLines(openings, firstAt, storeFilter)
    for (let index = openingRows.length - 1; index >= 0; index -= 1) {
      lines.unshift(openingRows[index])
    }
    return lines.reverse()
  }, [account.openings, events, storeFilter])

  // Sin confirmar, los movimientos son los de esta PC: el saldo no sale de
  // sumarlos sino del último que confirmó la nube, por local.
  const unconfirmed = !account.confirmed
  const unconfirmedTotal = (account.unconfirmedBalances ?? [])
    .filter(row => !storeFilter || row.storeId === storeFilter)
    .reduce((sum, row) => sum + row.balance, 0)
  const currentBalance = unconfirmed ? unconfirmedTotal : displayEvents[0]?.runningBalance ?? (
    storeFilter
      ? (account.openings.find(opening => opening.storeId === storeFilter)?.balance ?? 0)
      : provider.total
  )

  const allStoreBalances = useMemo(() => {
    const map: Record<string, { storeName: string; balance: number }> = {}
    if (account.unconfirmedBalances && !account.confirmed) {
      const names = new Map(storeList.map(s => [s.storeId, s.storeName]))
      for (const row of account.unconfirmedBalances) {
        map[row.storeId] = { storeName: names.get(row.storeId) ?? row.storeId, balance: row.balance }
      }
      for (const s of storeList) {
        if (!map[s.storeId]) map[s.storeId] = { storeName: s.storeName, balance: 0 }
      }
      return Object.entries(map).map(([storeId, v]) => ({ storeId, ...v }))
    }
    for (const opening of account.openings) {
      map[opening.storeId] = { storeName: opening.storeName, balance: opening.balance }
    }
    for (const evt of events) {
      if (!map[evt.storeId]) map[evt.storeId] = { storeName: evt.storeName, balance: 0 }
      map[evt.storeId].balance += evt.type === 'debt' ? evt.amount : -evt.amount
    }
    for (const s of storeList) {
      if (!map[s.storeId]) map[s.storeId] = { storeName: s.storeName, balance: 0 }
    }
    return Object.entries(map).map(([storeId, v]) => ({ storeId, ...v }))
  }, [account.openings, account.unconfirmedBalances, account.confirmed, events, storeList])

  const anyDebt = allStoreBalances.some(s => s.balance > 0)
  const canSettle = storeFilter
    ? (allStoreBalances.find(s => s.storeId === storeFilter)?.balance ?? 0) > 0
    : anyDebt

  const historyPages = Math.max(1, Math.ceil(displayEvents.length / HISTORY_PAGE))
  const historyPage = Math.min(page, historyPages - 1)
  const pagedEvents = displayEvents.slice(historyPage * HISTORY_PAGE, (historyPage + 1) * HISTORY_PAGE)

  useEffect(() => {
    historyListRef.current?.scrollTo?.({ top: 0 })
  }, [historyPage, storeFilter])

  async function refreshAfterChange() {
    setOverlay('none')
    await fetchHistory()
    onSettled?.()
  }

  const showTabs = storeList.length > 1

  return (
    <ModalLayer onClose={onClose} className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-panel rounded-t-2xl sm:rounded-2xl w-full max-w-[960px] shadow-xl flex flex-col max-h-[85vh] border border-line">
        {/* Header del modal */}
        <div className="flex items-center gap-3 px-4 py-4 border-b border-line shrink-0">
          <div className="w-8 h-8 rounded-full bg-raised flex items-center justify-center text-xs font-bold text-ink shrink-0">
            {provider.name.charAt(0).toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold truncate" title={provider.name}>
              {provider.name}
            </h2>
            <p className="text-xs text-muted">Historial de movimientos</p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        {/* Pestañas de filtro por local (solo si hay más de 1 local en el historial) */}
        {!loading && !error && showTabs && (
          <div className="shrink-0 flex flex-wrap gap-1 px-4 pt-3 pb-0" role="tablist" aria-label="Local del historial">
            <button
              type="button"
              role="tab"
              aria-selected={storeFilter === null}
              onClick={() => { setStoreFilter(null); setPage(0) }}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                storeFilter === null
                  ? 'bg-accent text-ink'
                  : 'bg-panel text-muted hover:bg-hover hover:text-ink'
              }`}
            >
              Todos
            </button>
            {storeList.map(s => (
              <button
                key={s.storeId}
                type="button"
                role="tab"
                aria-selected={storeFilter === s.storeId}
                onClick={() => { setStoreFilter(s.storeId); setPage(0) }}
                className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors truncate max-w-[140px] ${
                  storeFilter === s.storeId
                    ? 'bg-accent text-ink'
                    : 'bg-panel text-muted hover:bg-hover hover:text-ink'
                }`}
                title={s.storeName}
              >
                {s.storeName}
              </button>
            ))}
          </div>
        )}

        {/* Cuerpo scrollable */}
        <div ref={historyListRef} className="flex-1 overflow-y-auto">
          {loading && (
            <div className="flex justify-center items-center py-12">
              <p className="text-muted text-sm">Cargando historial…</p>
            </div>
          )}

          {error && !loading && (
            <div className="mx-4 mt-4 p-4 rounded-xl bg-danger/10 border border-danger/40">
              <p className="text-danger text-sm">{error}</p>
            </div>
          )}

          {!loading && !error && events.length === 0 && !account.openings.some(opening => opening.hasCheckpoint) && (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
              <p className="text-muted text-sm">Sin movimientos registrados</p>
              {canManageDebt && (
                <p className="text-subtle text-xs mt-1">
                  Usá Saldar deuda o Ajustar deuda para registrar un movimiento.
                </p>
              )}
            </div>
          )}

          {!loading && !error && events.length > 0 && displayEvents.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
              <p className="text-muted text-sm">Sin movimientos para este local</p>
            </div>
          )}

          {!loading && !error && displayEvents.length > 0 && (
            <div className="divide-y divide-line">
              {pagedEvents.map(evt => {
                if (evt.opening) {
                  const balanceLabel = evt.runningBalance > 0
                    ? formatARS(evt.runningBalance)
                    : evt.runningBalance < 0
                      ? `Saldo a favor ${formatARS(Math.abs(evt.runningBalance))}`
                      : 'Saldado'
                  return (
                    <div key={evt.id} className="px-4 py-3 flex items-center gap-3">
                      <div className="shrink-0 w-2 h-2 rounded-full bg-line" />
                      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink" title={evt.openingLabel}>
                        {evt.openingLabel}
                      </p>
                      <div className="shrink-0 text-right">
                        <p className="text-xs text-subtle">Saldo</p>
                        <p className="text-sm font-semibold text-ink">{balanceLabel}</p>
                      </div>
                    </div>
                  )
                }
                const isAdjust = isAdminAdjustNote(evt.notes)
                const isCargo = evt.role === 'cargo'
                const isMoved = evt.role === 'debt-moved'
                const isDebt = evt.type === 'debt'
                // Venta cobrada a cuenta del proveedor (o su anulación): se dice qué fue.
                const saleLabel = providerAccountSaleLabel(evt.notes)
                const balanceColor =
                  evt.runningBalance > 0
                    ? 'text-orange-400'
                    : evt.runningBalance < 0
                      ? 'text-success'
                      : 'text-green-400'
                const balanceLabel =
                  evt.runningBalance > 0
                    ? formatARS(evt.runningBalance)
                    : evt.runningBalance < 0
                      ? `Saldo a favor ${formatARS(Math.abs(evt.runningBalance))}`
                      : 'Saldado'
                const typeLabel = isAdjust
                  ? 'Ajuste'
                  : saleLabel
                    ? saleLabel
                    : isCargo
                    ? 'Cargo'
                    : isMoved
                      ? 'Deuda en otro local'
                      : isDebt
                        ? 'Deuda'
                        : 'Abono'
                const typeColor = isAdjust
                  ? 'text-violet-300'
                  : isMoved
                    ? 'text-muted'
                    : isDebt
                      ? 'text-orange-400'
                      : 'text-green-400'
                const dotColor = isAdjust
                  ? 'bg-violet-400'
                  : isMoved
                    ? 'bg-line'
                    : isDebt
                      ? 'bg-orange-400'
                      : 'bg-green-400'
                return (
                  <div key={evt.id} className="px-4 py-3 flex items-start gap-3">
                    <div className={`shrink-0 mt-1 w-2 h-2 rounded-full ${dotColor}`} />

                    <div className="flex-1 min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`text-xs font-semibold shrink-0 ${typeColor}`}>
                          {typeLabel}
                        </span>
                        {!isAdjust && (
                          <span className="text-sm font-semibold text-ink shrink-0">
                            {formatARS(evt.amount)}
                          </span>
                        )}
                        {!storeFilter && (
                          <span
                            className="text-xs text-muted min-w-0 truncate"
                            title={evt.storeName}
                          >
                            · {evt.storeName}
                          </span>
                        )}
                      </div>
                      {isAdjust && evt.notes && (
                        <p className="text-xs text-violet-200/90 min-w-0" title={evt.notes}>
                          {adminAdjustNoteText(evt.notes)}
                        </p>
                      )}
                      {isCargo && evt.concept && (
                        <p className="min-w-0 truncate text-xs text-muted" title={evt.concept}>{evt.concept}</p>
                      )}
                      {isCargo && evt.revision && <VisitRevisionNote revision={evt.revision} />}
                      {isMoved && evt.remainderStoreName && (
                        <p className="min-w-0 truncate text-xs text-muted" title={evt.remainderStoreName}>
                          {evt.remainderStoreName}
                        </p>
                      )}
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-xs text-muted shrink-0">
                          {toLocalDateTime(evt.createdAt)}
                        </span>
                        {evt.intakeId && evt.intakeCreatedAt && onOpenVisit && (
                          <button
                            type="button"
                            className="shrink-0 rounded-md px-1.5 py-0.5 text-xs text-ink underline decoration-line underline-offset-2 hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                            onClick={() => onOpenVisit({ id: evt.intakeId!, createdAt: evt.intakeCreatedAt! })}
                          >
                            Ver visita
                          </button>
                        )}
                        <span className="text-xs text-subtle shrink-0">·</span>
                        <span
                          className="text-xs text-muted min-w-0 truncate"
                          title={evt.createdByName}
                        >
                          {isAdjust ? `Determinado por ${evt.createdByName}` : evt.createdByName}
                        </span>
                      </div>
                    </div>

                    {/* Balance acumulado después de este evento. Sin confirmar no se suma: no sería el real. */}
                    {!unconfirmed && (
                      <div className="shrink-0 text-right">
                        <p className="text-xs text-subtle">Saldo</p>
                        <p className={`text-sm font-semibold ${balanceColor}`}>
                          {balanceLabel}
                        </p>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
        {displayEvents.length > HISTORY_PAGE && (
          <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3 border-t border-line">
            <button
              type="button"
              disabled={historyPage === 0}
              onClick={() => setPage(p => Math.max(0, p - 1))}
              className="rounded-lg border border-line px-3 py-1.5 text-xs text-ink disabled:opacity-40"
            >
              Anterior
            </button>
            <span className="text-xs text-muted">
              {historyPage + 1} / {historyPages}
            </span>
            <button
              type="button"
              disabled={historyPage >= historyPages - 1}
              onClick={() => setPage(p => Math.min(historyPages - 1, p + 1))}
              className="rounded-lg border border-line px-3 py-1.5 text-xs text-ink disabled:opacity-40"
            >
              Siguiente
            </button>
          </div>
        )}

        {/* Footer: saldo + acciones */}
        {!loading && !error && (
          <div className="shrink-0 border-t border-line px-4 py-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-muted">
                {storeFilter
                  ? `Saldo — ${storeList.find(s => s.storeId === storeFilter)?.storeName ?? storeFilter}`
                  : 'Saldo actual (total)'}
              </span>
              <span className={`text-sm font-bold ${currentBalance > 0 ? 'text-orange-400' : currentBalance < 0 ? 'text-success' : 'text-green-400'}`}>
                {currentBalance > 0
                  ? formatARS(currentBalance)
                  : currentBalance < 0
                    ? `Saldo a favor ${formatARS(Math.abs(currentBalance))}`
                    : 'Sin deuda'}
              </span>
            </div>
            {unconfirmed && <UnconfirmedBalanceNotice blocksActions={canManageDebt} />}
            {canManageDebt && (
              <>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={!canSettle && !unconfirmed}
                    onClick={() => setOverlay('settle')}
                    className="flex-1 py-2 rounded-xl bg-accent hover:bg-accent text-sm font-medium disabled:opacity-40 disabled:hover:bg-accent"
                  >
                    Saldar deuda
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverlay('debt')}
                    className="shrink-0 px-3 py-2 rounded-xl border border-orange-600 text-orange-400 text-sm hover:bg-orange-950/40"
                  >
                    Registrar deuda
                  </button>
                </div>
                <button
                  type="button"
                  disabled={unconfirmed}
                  onClick={() => setOverlay('adjust')}
                  className="w-full py-2 rounded-xl border border-line text-ink text-sm hover:bg-hover disabled:opacity-40"
                >
                  Ajustar deuda
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {overlay === 'settle' && (
        <AdminSettleDebtOverlay
          providerId={provider.id}
          providerName={provider.name}
          storeFilter={storeFilter}
          stores={allStoreBalances}
          unconfirmed={unconfirmed}
          onClose={() => setOverlay('none')}
          onSaved={() => void refreshAfterChange()}
        />
      )}
      {overlay === 'debt' && (
        <AdminRecordDebtOverlay
          providerId={provider.id}
          storeFilter={storeFilter}
          stores={allStoreBalances}
          onClose={() => setOverlay('none')}
          onSaved={() => void refreshAfterChange()}
        />
      )}
      {overlay === 'adjust' && (
        <AdminAdjustDebtOverlay
          providerId={provider.id}
          storeFilter={storeFilter}
          stores={allStoreBalances}
          onClose={() => setOverlay('none')}
          onSaved={() => void refreshAfterChange()}
        />
      )}
    </ModalLayer>
  )
}

// ---------------------------------------------------------------------------

interface StoreBalanceRow {
  storeId: string
  storeName: string
  balance: number
}

function AdminSettleDebtOverlay({
  providerId,
  providerName,
  storeFilter,
  stores,
  unconfirmed = false,
  onClose,
  onSaved,
}: {
  providerId: string
  providerName: string
  storeFilter: string | null
  stores: StoreBalanceRow[]
  /** Sin internet: se puede pagar en cualquier local, sin monto sugerido. */
  unconfirmed?: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const debtStores = unconfirmed ? stores : stores.filter(s => s.balance > 0)
  const visible = storeFilter
    ? debtStores.filter(s => s.storeId === storeFilter)
    : debtStores
  const [amounts, setAmounts] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {}
    for (const s of visible) {
      init[s.storeId] = !unconfirmed && s.balance > 0 ? formatIntegerWithDots(String(Math.round(s.balance))) : ''
    }
    return init
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function fillAll() {
    const next: Record<string, string> = {}
    for (const s of visible) next[s.storeId] = formatIntegerWithDots(String(Math.round(s.balance)))
    setAmounts(next)
  }

  async function handleSubmit() {
    const entries = visible
      .map(s => ({ storeId: s.storeId, storeName: s.storeName, amount: parseNumericInput(amounts[s.storeId] ?? '') ?? 0 }))
      .filter(e => e.amount > 0)
    if (entries.length === 0) {
      setError('Ingresá un monto en al menos un local.')
      return
    }
    setSaving(true)
    setError(null)
    for (const e of entries) {
      const r = await window.hw.settleProviderDebt({
        providerId,
        amount: e.amount,
        storeId: e.storeId,
      })
      if (!r.ok) {
        setSaving(false)
        setError(r.error ?? `Error al registrar el pago de ${e.storeName}.`)
        return
      }
    }
    onSaved()
  }

  return (
    <ModalLayer onClose={onClose} className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4">
      <div className="bg-panel rounded-2xl w-full max-w-lg shadow-xl border border-line p-5 space-y-4 max-h-[85vh] overflow-y-auto">
        <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold">Saldar deuda</h2>
            <p className="text-xs text-muted truncate" title={providerName}>{providerName}</p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>
        {visible.length === 0 ? (
          <p className="text-sm text-muted">No hay deuda pendiente en {storeFilter ? 'este local' : 'ningún local'}.</p>
        ) : (
          <>
            {unconfirmed && <UnconfirmedBalanceNotice paymentSaved />}
            {visible.length > 1 && !unconfirmed && (
              <button
                type="button"
                onClick={fillAll}
                className="w-full py-2 rounded-lg border border-line-accent text-accent text-xs"
              >
                Pagar todo
              </button>
            )}
            {visible.map(s => (
              <div key={s.storeId} className="rounded-xl border border-line-strong bg-raised px-3 py-2 space-y-2">
                <div className="flex items-center gap-2 min-w-0">
                  <p className="min-w-0 flex-1 truncate text-sm" title={s.storeName}>{s.storeName}</p>
                  <p className="shrink-0 text-xs text-orange-400">{formatARS(s.balance)}</p>
                </div>
                <div className="flex gap-2">
                  <NumericInput
                    value={amounts[s.storeId] ?? ''}
                    onChange={v => { setAmounts(prev => ({ ...prev, [s.storeId]: v })); setError(null) }}
                    placeholder="0"
                    className={`min-w-0 flex-1 ${FIELD}`}
                  />
                  {!unconfirmed && s.balance > 0 && (
                    <button
                      type="button"
                      onClick={() => setAmounts(prev => ({ ...prev, [s.storeId]: formatIntegerWithDots(String(Math.round(s.balance))) }))}
                      className="shrink-0 px-2 py-2 rounded-lg border border-line text-xs text-ink"
                    >
                      Todo
                    </button>
                  )}
                </div>
              </div>
            ))}
          </>
        )}
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 py-2.5 rounded-xl border border-line text-sm disabled:opacity-40">Cancelar</button>
          <button type="button" onClick={() => void handleSubmit()} disabled={saving || visible.length === 0} className="flex-1 py-2.5 rounded-xl bg-accent font-semibold text-sm disabled:opacity-40">
            {saving ? 'Registrando…' : 'Registrar pago'}
          </button>
        </div>
      </div>
    </ModalLayer>
  )
}

function AdminRecordDebtOverlay({
  providerId,
  stores,
  onClose,
  onSaved,
}: {
  providerId: string
  storeFilter: string | null
  stores: StoreBalanceRow[]
  onClose: () => void
  onSaved: () => void
}) {
  const [storeId, setStoreId] = useState(() => initialLedgerStoreId(stores))
  const [amountRaw, setAmountRaw] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit() {
    const amount = parseNumericInput(amountRaw) ?? 0
    if (amount <= 0) { setError('Ingresá el monto de la deuda.'); return }
    if (!storeId) { setError('Elegí un local.'); return }
    setSaving(true)
    setError(null)
    const r = await window.hw.recordProviderLedger({
      providerId,
      storeId,
      type: 'debt',
      amount,
    })
    setSaving(false)
    if (!r.ok) { setError(r.error ?? 'Error al registrar la deuda.'); return }
    onSaved()
  }

  return (
    <ModalLayer onClose={onClose} className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4">
      <div className="bg-panel rounded-2xl w-full max-w-lg shadow-xl border border-line p-5 space-y-4">
        <div className="flex items-start gap-2">
          <h2 className="flex-1 text-base font-semibold">Registrar deuda</h2>
          <ModalCloseButton onClick={onClose} />
        </div>
        <p className="text-xs text-muted">Sin movimiento de caja. Solo suma deuda en el local elegido.</p>
        <LedgerStoreSelect stores={stores} value={storeId} onChange={id => { setStoreId(id); setError(null) }} />
        <NumericInput
          value={amountRaw}
          onChange={v => { setAmountRaw(v); setError(null) }}
          placeholder="0"
          className={FIELD}
        />
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 py-2.5 rounded-xl border border-line text-sm disabled:opacity-40">Cancelar</button>
          <button type="button" onClick={() => void handleSubmit()} disabled={saving} className="flex-1 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-500 font-semibold text-sm disabled:opacity-40">
            {saving ? 'Registrando…' : 'Registrar'}
          </button>
        </div>
      </div>
    </ModalLayer>
  )
}

/** Más de media hora sin avisar: la caja de ese local puede estar sin internet. */
const STORE_STALE_MS = 30 * 60_000

function useStoreLastSeen(storeId: string): string | null {
  const [seen, setSeen] = useState<{ storeId: string; at: string | null } | null>(null)
  useEffect(() => {
    if (!storeId) return
    let alive = true
    void window.hw.getStoreLastSeen({ storeId })
      .then(r => { if (alive) setSeen({ storeId, at: r.ok ? r.data.lastSeenAt : null }) })
      .catch(() => { if (alive) setSeen({ storeId, at: null }) })
    return () => { alive = false }
  }, [storeId])
  return seen?.storeId === storeId ? seen.at : null
}

function AdminAdjustDebtOverlay({
  providerId,
  stores,
  onClose,
  onSaved,
}: {
  providerId: string
  storeFilter: string | null
  stores: StoreBalanceRow[]
  onClose: () => void
  onSaved: () => void
}) {
  const [storeId, setStoreId] = useState(() => initialLedgerStoreId(stores))
  const [kind, setKind] = useState<'debt' | 'zero' | 'credit'>('debt')
  const [amountRaw, setAmountRaw] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const current = stores.find(s => s.storeId === storeId)?.balance ?? 0
  const amount = parseNumericInput(amountRaw) ?? 0
  const lastSeenAt = useStoreLastSeen(storeId)
  const staleStoreName = lastSeenAt && Date.now() - Date.parse(lastSeenAt) > STORE_STALE_MS
    ? stores.find(s => s.storeId === storeId)?.storeName ?? null
    : null
  const target = kind === 'zero' ? 0 : kind === 'debt' ? amount : -amount

  async function handleSubmit() {
    if (!storeId) { setError('Elegí un local.'); return }
    if (kind !== 'zero' && amount <= 0) { setError('Ingresá el monto.'); return }
    if (Math.round(target) === Math.round(current)) { setError('El saldo ya es ese valor.'); return }
    setSaving(true)
    setError(null)
    // La PC calcula la diferencia contra el saldo confirmado de este momento.
    const r = await window.hw.adjustProviderDebt({
      providerId,
      storeId,
      targetBalance: Math.round(target),
    })
    setSaving(false)
    if (!r.ok) { setError(r.error ?? 'Error al ajustar la deuda.'); return }
    onSaved()
  }

  return (
    <ModalLayer onClose={onClose} className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-4">
      <div className="bg-panel rounded-2xl w-full max-w-lg shadow-xl border border-line p-5 space-y-4 max-h-[85vh] overflow-y-auto">
        <div className="flex items-start gap-2">
          <h2 className="flex-1 text-base font-semibold">Ajustar deuda</h2>
          <ModalCloseButton onClick={onClose} />
        </div>
        <p className="text-xs text-muted">
          Salida de emergencia: fijá el saldo que corresponde hoy, sin justificar los movimientos anteriores.
          Queda en el historial que un jefe lo determinó, con su nombre.
        </p>
        <LedgerStoreSelect stores={stores} value={storeId} onChange={id => { setStoreId(id); setError(null) }} />
        {staleStoreName && lastSeenAt && (
          <p role="status" className="rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs font-medium text-warning">
            {staleStoreName} se conectó por última vez el {toVisitStamp(lastSeenAt)}. Puede tener pagos sin subir.
          </p>
        )}
        {storeId ? (
          <p className="text-xs text-muted">
            Hoy la app muestra:{' '}
            <span className={current > 0 ? 'text-orange-400' : current < 0 ? 'text-success' : 'text-ink'}>
              {current > 0 ? formatARS(current) : current < 0 ? `A favor ${formatARS(-current)}` : 'Sin deuda'}
            </span>
          </p>
        ) : (
          <p className="text-xs text-amber-300">Elegí el local antes de fijar el saldo.</p>
        )}
        <div className="flex gap-1">
          {([
            { id: 'debt' as const, label: 'Deuda' },
            { id: 'zero' as const, label: 'Cero' },
            { id: 'credit' as const, label: 'A favor' },
          ]).map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => { setKind(opt.id); setError(null) }}
              className={`flex-1 py-2 rounded-lg text-xs font-medium border ${
                kind === opt.id
                  ? 'border-line-accent bg-accent-soft text-ink'
                  : 'border-line text-muted hover:bg-hover'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {kind !== 'zero' && (
          <NumericInput
            value={amountRaw}
            onChange={v => { setAmountRaw(v); setError(null) }}
            placeholder="0"
            className={FIELD}
          />
        )}
        <p className="text-xs text-violet-200/90">
          {formatAdminAdjustNote(target)}
        </p>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="flex-1 py-2.5 rounded-xl border border-line text-sm disabled:opacity-40">Cancelar</button>
          <button type="button" onClick={() => void handleSubmit()} disabled={saving} className="flex-1 py-2.5 rounded-xl bg-accent hover:bg-accent font-semibold text-sm disabled:opacity-40">
            {saving ? 'Guardando…' : 'Confirmar ajuste'}
          </button>
        </div>
      </div>
    </ModalLayer>
  )
}

// ---------------------------------------------------------------------------

interface CompensateConfirmModalProps {
  providerName: string
  saving: boolean
  onConfirm: () => void
  onCancel: () => void
}

function CompensateConfirmModal({
  providerName,
  saving,
  onConfirm,
  onCancel,
}: CompensateConfirmModalProps) {
  return (
    <ModalLayer onClose={onCancel} enabled={!saving} className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 animate-overlay-fade">
      <div className="bg-panel rounded-2xl border border-line w-full max-w-sm shadow-xl p-6 space-y-4">
        <div className="flex items-start gap-2 min-w-0">
          <h2 className="min-w-0 flex-1 text-base font-semibold text-ink">
            ¿Compensar entre locales?
          </h2>
          <ModalCloseButton onClick={onCancel} disabled={saving} />
        </div>
        <p className="text-sm text-muted">
          El saldo a favor de un local se usa contra la deuda del otro en{' '}
          <span className="text-ink" title={providerName}>{providerName}</span>.
          No se puede deshacer. Si te equivocás, hay que ajustar la deuda a mano.
        </p>
        <div className="flex gap-3 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="flex-1 py-2 rounded-xl border border-line text-ink hover:bg-hover transition-colors disabled:opacity-40"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={saving}
            className="flex-1 py-2 rounded-xl bg-accent hover:bg-accent font-semibold text-sm transition-colors disabled:opacity-40"
          >
            {saving ? 'Compensando…' : 'Compensar'}
          </button>
        </div>
      </div>
    </ModalLayer>
  )
}

interface RemoveProviderModalProps {
  providerName: string
  onDelete: () => Promise<string | null>
  onCancel: () => void
}

function RemoveProviderModal({
  providerName,
  onDelete,
  onCancel,
}: RemoveProviderModalProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handle() {
    setSaving(true)
    setError(null)
    const err = await onDelete()
    setSaving(false)
    if (err) setError(err)
  }

  return (
    <ModalLayer onClose={onCancel} enabled={!saving} className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 animate-overlay-fade">
      <div className="bg-panel rounded-2xl border border-line w-full max-w-sm shadow-xl p-6 space-y-4">
        <div className="flex items-start gap-2 min-w-0">
        <h2 className="min-w-0 flex-1 text-base font-semibold text-ink">
          ¿Estás seguro que querés eliminar{' '}
          <span className="truncate inline-block max-w-full align-bottom" title={providerName}>
            {providerName}
          </span>
          ?
        </h2>
          <ModalCloseButton onClick={onCancel} disabled={saving} />
        </div>

        {error && <p className="text-danger text-sm">{error}</p>}

        <div className="flex gap-3 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="flex-1 py-2 rounded-xl border border-line text-ink hover:bg-hover transition-colors disabled:opacity-40"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handle()}
            disabled={saving}
            className="flex-1 py-2 rounded-xl bg-danger/15 hover:bg-danger/25 border border-danger/40 text-danger font-semibold transition-colors disabled:opacity-40"
          >
            {saving ? 'Eliminando…' : 'Eliminar'}
          </button>
        </div>
      </div>
    </ModalLayer>
  )
}
