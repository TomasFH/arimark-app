/**
 * ProvidersScreen — cuenta de proveedores.
 *
 * El admin ve la deuda combinada y puede crear, editar, ocultar, saldar, registrar y ajustar.
 * La cajera entra desde Menú → Consultas: mira y puede saldar con la plata de la caja.
 * Desde la caja abre en el local del turno, con un selector para ver los demás.
 *
 * Diseño: lista con buscador a la izquierda y, al costado, la cuenta del proveedor elegido
 * (la misma que abre Mercadería recibida en una ventana).
 */
import { useEffect, useMemo, useState } from 'react'
import { formatARS } from '../lib/datetime'
import UnconfirmedBalanceNotice from '../components/UnconfirmedBalanceNotice'
import type { ProviderWithDebtRow, ProviderRow, StoreRow } from '../types/hw-api'
import { formatPhoneInput, parsePhoneNumber, digitsOnly } from '../lib/phoneInput'
import { ActionMenu, Button, ModalCloseButton, ModalLayer } from '../components/ui'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import HistoryStoreSelect from '../components/HistoryStoreSelect'
import ProviderDebtHistoryModal, { FIELD } from '../components/ProviderDebtHistoryModal'

interface Props {
  onBack: () => void
  onLogout: () => void
  onOpenVisit?: (visit: { id: string; createdAt: string }) => void
  /**
   * El admin salda, registra y ajusta. La cajera mira la cuenta y, con turno,
   * salda con la plata de la caja.
   */
  canManageDebt?: boolean
  /** Local del turno, si se entra desde la caja: la pantalla abre mostrando ese local. */
  shiftStoreId?: string
}

type ModalMode =
  | { type: 'none' }
  | { type: 'create' }
  | { type: 'edit'; provider: ProviderRow }
  | { type: 'remove'; provider: ProviderWithDebtRow }
  | { type: 'compensate'; provider: ProviderWithDebtRow }

/** Lo que se le debe en los locales que se están mirando. */
function balanceIn(p: ProviderWithDebtRow, storeId: string | null): number {
  if (storeId == null) return p.total
  return p.perStore.find(s => s.storeId === storeId)?.balance ?? 0
}

function rowMoney(p: ProviderWithDebtRow, storeId: string | null): { label: string; className: string } {
  if (storeId != null) {
    const balance = balanceIn(p, storeId)
    if (balance > 0) return { label: formatARS(balance), className: 'text-danger-ink' }
    if (balance < 0) return { label: `A favor ${formatARS(-balance)}`, className: 'text-success-ink' }
    return { label: 'Al día', className: 'text-muted' }
  }
  const owes = p.perStore.some(s => s.balance > 0)
  const credit = p.perStore.some(s => s.balance < 0)
  if (p.total > 0) return { label: formatARS(p.total), className: 'text-danger-ink' }
  if (p.total < 0) return { label: `A favor ${formatARS(-p.total)}`, className: 'text-success-ink' }
  if (owes && credit) return { label: 'Compensado', className: 'text-muted' }
  if (owes) return { label: 'Debe', className: 'text-danger-ink' }
  return { label: 'Al día', className: 'text-muted' }
}

function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

export default function ProvidersScreen({ onBack, onLogout, onOpenVisit, canManageDebt = true, shiftStoreId }: Props) {
  const [loading, setLoading] = useState(true)
  const [list, setList] = useState<ProviderWithDebtRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState<ModalMode>({ type: 'none' })
  const [showArchived, setShowArchived] = useState(false)
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [compensatingId, setCompensatingId] = useState<string | null>(null)
  const [stores, setStores] = useState<StoreRow[]>([])
  const [storeChoice, setStoreChoice] = useState<string>(shiftStoreId ?? 'all')
  const storeId = storeChoice === 'all' ? null : storeChoice

  useEffect(() => {
    if (!shiftStoreId) return
    void window.hw.getStores().then(r => {
      if (r.ok) setStores(r.data.filter(s => !s.archivedAt))
    })
  }, [shiftStoreId])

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
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showArchived])

  // Saldos sin confirmar: se actualizan solos cuando vuelve internet.
  const listUnconfirmed = list.some(p => p.confirmed === false)
  useEffect(() => {
    if (!listUnconfirmed) return
    return window.hw.onDebtSyncUpdated(() => { void load(true) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listUnconfirmed, showArchived])

  const sorted = useMemo(() => {
    function rank(p: ProviderWithDebtRow): number {
      if (storeId != null) {
        const balance = balanceIn(p, storeId)
        return balance > 0 ? 0 : balance < 0 ? 1 : 2
      }
      if (p.total > 0 || p.perStore.some(s => s.balance > 0)) return 0
      if (p.total < 0 || p.perStore.some(s => s.balance < 0)) return 1
      return 2
    }
    return [...list].sort((a, b) => {
      const byMoney = rank(a) - rank(b)
      if (byMoney !== 0) return byMoney
      return a.name.localeCompare(b.name, 'es')
    })
  }, [list, storeId])

  const visible = useMemo(() => {
    const q = normalizeSearch(search)
    if (!q) return sorted
    const qDigits = digitsOnly(q)
    return sorted.filter(p =>
      normalizeSearch(p.name).includes(q) || (qDigits !== '' && digitsOnly(p.phone ?? '').includes(qDigits)),
    )
  }, [sorted, search])

  // Los jefes tienen siempre una cuenta abierta: la elegida o la primera de la lista.
  // Desde la caja se abre recién al elegirla: cada cuenta que se abre lee la nube.
  const selected = visible.find(p => p.id === selectedId) ?? (shiftStoreId ? null : visible[0]) ?? null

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

  function panelMenu(p: ProviderWithDebtRow) {
    const anyStoreHasDebt = p.perStore.some(s => s.balance > 0)
    const anyStoreHasCredit = p.perStore.some(s => s.balance < 0)
    return (
      <ActionMenu
        items={[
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
        ]}
      />
    )
  }

  const tabClass = (active: boolean) =>
    `rounded-lg py-1.5 text-sm font-semibold transition-colors ${
      active ? 'bg-panel text-ink shadow-[0_1px_2px_rgba(28,28,30,0.12)]' : 'text-muted hover:text-ink'
    }`

  return (
    <div className="flex flex-col h-screen bg-app text-ink">
      <AdminSectionHeader
        title="Proveedores"
        subtitle={showArchived ? 'Eliminados — restaurar para volver a usarlos' : shiftStoreId ? undefined : 'Deuda combinada entre todos los locales'}
        onBack={onBack}
        onLogout={onLogout}
        actions={
          <>
            {shiftStoreId && stores.length > 1 && (
              <div className="w-[calc(13rem*var(--letter))]">
                <label className="sr-only" htmlFor="providers-store">Local</label>
                <HistoryStoreSelect id="providers-store" stores={stores} value={storeChoice} onChange={setStoreChoice} />
              </div>
            )}
            {canManageDebt && !showArchived && (
              <Button size="sm" onClick={() => setModal({ type: 'create' })}>+ Nuevo</Button>
            )}
          </>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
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

        {!loading && !error && (
          <div className="mx-auto flex min-h-0 w-full max-w-[1600px] flex-1 flex-col px-4 py-4">
            {listUnconfirmed && <UnconfirmedBalanceNotice className="mb-3" />}
            <div className="flex min-h-0 flex-1 gap-4">
              {/* Lista */}
              <aside className="flex min-h-0 w-[calc(23.75rem*var(--letter))] shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-panel">
                <div className="shrink-0 space-y-2 border-b border-line p-3">
                  <input
                    type="search"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder="Buscar proveedor"
                    aria-label="Buscar proveedor"
                    maxLength={100}
                    className={FIELD}
                  />
                  {canManageDebt && (
                  <div className="grid grid-cols-2 rounded-xl bg-raised p-1" role="tablist" aria-label="Estado de los proveedores">
                    <button type="button" role="tab" aria-selected={!showArchived} onClick={() => setShowArchived(false)} className={tabClass(!showArchived)}>
                      Activos
                    </button>
                    <button type="button" role="tab" aria-selected={showArchived} onClick={() => setShowArchived(true)} className={tabClass(showArchived)}>
                      Eliminados
                    </button>
                  </div>
                  )}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto">
                  {list.length === 0 && (
                    <div className="px-4 py-10 text-center">
                      <p className="text-muted text-sm">
                        {showArchived ? 'No hay proveedores eliminados.' : 'No hay proveedores registrados.'}
                      </p>
                      {!showArchived && canManageDebt && (
                        <p className="text-subtle text-xs mt-1">Los proveedores se crean al registrar gastos o desde el botón "+ Nuevo".</p>
                      )}
                    </div>
                  )}
                  {list.length > 0 && visible.length === 0 && (
                    <p className="px-4 py-10 text-center text-sm text-muted">Ningún proveedor coincide con la búsqueda.</p>
                  )}
                  <ul className="divide-y divide-line">
                    {visible.map(p => {
                      const money = rowMoney(p, storeId)
                      const active = selected?.id === p.id
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            aria-current={active ? 'true' : undefined}
                            onClick={() => setSelectedId(p.id)}
                            className={`flex w-full min-w-0 items-center gap-3 border-l-4 px-4 py-3 text-left transition-colors ${
                              active ? 'border-accent bg-hover' : 'border-transparent hover:bg-hover'
                            }`}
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
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              </aside>

              {/* Cuenta del proveedor elegido */}
              <section className="min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border border-line bg-panel" aria-label="Cuenta del proveedor">
                {!selected && (
                  <div className="flex h-full items-center justify-center px-6">
                    <p className="text-sm text-muted">Elegí un proveedor para ver su cuenta.</p>
                  </div>
                )}
                {selected && showArchived && (
                  <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
                    <p className="max-w-full truncate text-base font-semibold" title={selected.name}>{selected.name}</p>
                    <p className="text-sm text-muted">Está eliminado. Restauralo para volver a usarlo.</p>
                    <Button
                      size="sm"
                      disabled={restoringId === selected.id}
                      onClick={() => void handleRestore(selected)}
                    >
                      {restoringId === selected.id ? 'Restaurando…' : 'Restaurar'}
                    </Button>
                  </div>
                )}
                {selected && !showArchived && (
                  <ProviderDebtHistoryModal
                    key={selected.id}
                    embedded
                    provider={selected}
                    subtitle={[selected.phone ? formatPhoneInput(selected.phone) : '', selected.notes ?? ''].filter(Boolean).join(' · ') || undefined}
                    headerExtra={canManageDebt ? panelMenu(selected) : undefined}
                    lockedStoreId={shiftStoreId ? storeId : undefined}
                    canManageDebt={canManageDebt}
                    payFromShift={shiftStoreId != null}
                    onClose={() => undefined}
                    onSettled={() => void load(true)}
                    onOpenVisit={onOpenVisit}
                  />
                )}
              </section>
            </div>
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
          <p className="text-sm text-warning">
            Ya existe un proveedor con ese nombre. No se puede duplicar: abrilo de la lista o usá otro nombre.
          </p>
        )}
        {clash?.archivedAt && (
          <div className="rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 space-y-2">
            <p className="text-sm text-warning">
              Ese nombre está en Eliminados. Restauralo para recuperar el historial, o usá otro nombre.
            </p>
            <button
              type="button"
              onClick={() => void handleRestore()}
              disabled={saving}
              className="w-full py-2 rounded-lg bg-amber-700 text-white hover:bg-amber-600 text-sm font-medium disabled:opacity-40"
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
