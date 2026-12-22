/**
 * Gestión de locales — solo admin.
 * Lista locales activos; al “eliminar”, archiva (soft-delete) para que Firestore
 * y el resto de dispositivos vean el mismo estado. Los eliminados se muestran
 * en una sección colapsable.
 */
import { useState, useEffect, useRef } from 'react'
import StoreHoursScheduleEditor from '../components/StoreHoursScheduleEditor'
import CashMarginSetting from '../components/CashMarginSetting'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import { Button, Modal } from '../components/ui'
import type { StoreRow } from '../types/hw-api'
import {
  editorScheduleFromStore,
  formatWeekScheduleSummary,
  hoursFieldsForSave,
  validateWeekSchedule,
  type StoreHoursBlock,
} from '@carniceria/shared'
import { showAppToast } from '../components/ui/AppToast'

interface Props {
  onBack: () => void
}

type ModalMode = 'create' | 'edit'

export default function StoreManagementScreen({ onBack }: Props) {
  const [stores, setStores] = useState<StoreRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showDeleted, setShowDeleted] = useState(false)

  // Modal crear / editar
  const [modal, setModal] = useState<{ mode: ModalMode; store?: StoreRow } | null>(null)
  const [formName, setFormName] = useState('')
  const [formAddress, setFormAddress] = useState('')
  const [formSchedule, setFormSchedule] = useState<StoreHoursBlock[]>([])
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [nameMissing, setNameMissing] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  // Feedback de guardado exitoso (solo para edición, no para creación)

  // Confirmación de eliminación
  const [deleteTarget, setDeleteTarget] = useState<StoreRow | null>(null)
  const [actioning, setActioning] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const activeStores = stores.filter(s => !s.archivedAt)
  const deletedStores = stores.filter(s => s.archivedAt)

  useEffect(() => {
    void window.hw.getStores({ includeArchived: true }).then(r => {
      if (r.ok) setStores(r.data)
      else setError(r.error)
      setLoading(false)
    })
  }, [])

  function openCreate() {
    setFormName('')
    setFormAddress('')
    setFormSchedule(editorScheduleFromStore(null))
    setSaveError(null)
    setNameMissing(false)
    setModal({ mode: 'create' })
  }

  function openEdit(store: StoreRow) {
    setFormName(store.name)
    setFormAddress(store.address ?? '')
    setFormSchedule(editorScheduleFromStore(store))
    setSaveError(null)
    setNameMissing(false)
    setModal({ mode: 'edit', store })
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    const name = formName.trim()
    if (!name) { setNameMissing(true); nameRef.current?.focus(); return }

    setSaving(true)
    setSaveError(null)

    const hoursError = validateWeekSchedule(formSchedule)
    if (hoursError) {
      setSaving(false)
      setSaveError(hoursError)
      return
    }
    const hours = hoursFieldsForSave(formSchedule)

    if (modal?.mode === 'create') {
      const r = await window.hw.createStore({
        name,
        address: formAddress.trim() || undefined,
        ...hours,
      })
      setSaving(false)
      if (!r.ok) { setSaveError(r.error); return }
      setStores(prev => [...prev, r.data])
    } else if (modal?.mode === 'edit' && modal.store) {
      const r = await window.hw.updateStore({
        id: modal.store.id,
        name,
        address: formAddress.trim() || null,
        ...hours,
      })
      setSaving(false)
      if (!r.ok) { setSaveError(r.error); return }
      setStores(prev => prev.map(s => s.id === r.data.id ? { ...r.data, archivedAt: s.archivedAt } : s))
      setModal(null)
      showAppToast('Cambios guardados')
      return
    }

    setModal(null)
  }

  function openDeleteConfirm(store: StoreRow) {
    setActionError(null)
    setDeleteTarget(store)
  }

  /** Soft-delete (archivar). El hard-delete local sin Firestore reaparece al sincronizar. */
  async function handleDelete() {
    if (!deleteTarget) return
    setActioning(true)
    setActionError(null)
    const ar = await window.hw.archiveStore({ id: deleteTarget.id })
    setActioning(false)
    if (!ar.ok) { setActionError(ar.error); return }
    setStores(prev => prev.map(s => s.id === ar.data.id ? ar.data : s))
    setDeleteTarget(null)
  }

  async function handleRestore(store: StoreRow) {
    const r = await window.hw.unarchiveStore({ id: store.id })
    if (!r.ok) { setError(r.error); return }
    setStores(prev => prev.map(s => s.id === r.data.id ? r.data : s))
  }

  const listed = showDeleted ? deletedStores : activeStores

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-app text-ink">
      <AdminSectionHeader
        title="Locales"
        onBack={onBack}
        actions={(
          <>
            <div className="grid grid-cols-2 rounded-xl bg-app p-1" role="tablist" aria-label="Estado de los locales">
              {([[false, 'Activos'], [true, 'Eliminados']] as const).map(([deleted, label]) => (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={showDeleted === deleted}
                  onClick={() => setShowDeleted(deleted)}
                  className={`rounded-lg px-3 py-1 text-sm font-semibold transition-colors ${
                    showDeleted === deleted ? 'bg-panel text-ink shadow-[0_1px_2px_rgba(28,28,30,0.12)]' : 'text-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {!showDeleted && (
              <Button type="button" size="sm" onClick={openCreate}>+ Nuevo</Button>
            )}
          </>
        )}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-[1600px] grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-4 px-6 py-5">
          <div className="grid min-w-0 grid-cols-2 gap-4">
            {loading && <p className="col-span-2 text-base text-muted">Cargando…</p>}
            {error && <p className="col-span-2 text-base text-danger">{error}</p>}
            {!loading && !error && listed.length === 0 && (
              <p className="col-span-2 py-8 text-center text-base text-muted">
                {showDeleted ? 'No hay locales eliminados.' : 'No hay locales activos.'}
              </p>
            )}
            {!loading && !error && listed.map(store => {
              const hours = formatWeekScheduleSummary(store)
              return (
                <article key={store.id} className="flex h-full min-h-52 min-w-0 flex-col rounded-2xl border border-line bg-panel p-4">
                  <h2 className={`truncate text-lg font-semibold ${showDeleted ? 'text-muted' : 'text-ink'}`} title={store.name}>{store.name}</h2>
                  {store.address && (
                    <p className="truncate text-base text-muted" title={store.address}>{store.address}</p>
                  )}
                  {hours && (
                    <p className="mt-1 line-clamp-3 text-sm text-muted" title={hours}>{hours}</p>
                  )}
                  <div className="mt-auto flex flex-wrap gap-2 pt-3">
                    <Button size="sm" variant="secondary" onClick={() => openEdit(store)}>Editar</Button>
                    {showDeleted ? (
                      <Button size="sm" variant="secondary" onClick={() => void handleRestore(store)}>Restaurar</Button>
                    ) : (
                      <Button size="sm" variant="secondary" className="!text-danger" onClick={() => openDeleteConfirm(store)}>Eliminar</Button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
          <CashMarginSetting />
        </div>
      </div>

      {/* Modal crear / editar */}
      {modal && (
        <Modal
          open
          onClose={() => { if (!saving) setModal(null) }}
          closeOnOverlay={!saving}
          closeOnEscape={!saving}
          size="lg"
          title={modal.mode === 'create' ? 'Nuevo local' : 'Editar local'}
          footer={(
            <>
              <Button type="button" variant="secondary" className="mr-auto" onClick={() => setModal(null)} disabled={saving}>
                Cancelar
              </Button>
              <Button type="submit" form="store-form" loading={saving}>
                {saving ? 'Guardando…' : modal.mode === 'create' ? 'Crear local' : 'Guardar'}
              </Button>
            </>
          )}
        >
            <form id="store-form" onSubmit={e => void handleSave(e)} className="space-y-4">
              <div className="space-y-1">
                <label className="text-sm text-muted" htmlFor="store-name">Nombre del local *</label>
                <input
                  id="store-name"
                  ref={nameRef}
                  type="text"
                  aria-invalid={nameMissing || undefined}
                  value={formName}
                  onChange={e => { setFormName(e.target.value); setNameMissing(false) }}
                  maxLength={100}
                  placeholder="Ej: Local Centro"
                  className={`w-full bg-input border rounded-lg px-3 py-2 text-ink placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-accent/30 ${
                    nameMissing ? 'border-danger' : 'border-line-strong'
                  }`}
                  autoFocus
                />
                {nameMissing && <p className="text-sm text-danger">El nombre del local es obligatorio.</p>}
              </div>

              <div className="space-y-1">
                <label className="text-sm text-muted">Dirección (opcional)</label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={e => setFormAddress(e.target.value)}
                  maxLength={200}
                  placeholder="Ej: Av. Corrientes 1234"
                  className="w-full bg-input border border-line-strong rounded-lg px-3 py-2 text-ink placeholder:text-muted focus:outline-none focus:border-line-accent"
                />
              </div>

              <StoreHoursScheduleEditor schedule={formSchedule} onChange={setFormSchedule} />

              {saveError && <p className="text-sm text-danger">{saveError}</p>}
            </form>
        </Modal>
      )}

      {/* Modal confirmar eliminación */}
      {deleteTarget && (
        <Modal
          open
          onClose={() => { if (!actioning) setDeleteTarget(null) }}
          closeOnOverlay={!actioning}
          closeOnEscape={!actioning}
          size="sm"
          title="Eliminar local"
          footer={(
            <>
              <Button variant="secondary" className="mr-auto" onClick={() => setDeleteTarget(null)} disabled={actioning}>
                Cancelar
              </Button>
              <Button variant="danger" onClick={() => void handleDelete()} loading={actioning}>
                {actioning ? 'Eliminando…' : 'Eliminar'}
              </Button>
            </>
          )}
        >
            <p className="text-sm text-muted">
              ¿Eliminar{' '}
              <span className="font-medium text-ink" title={deleteTarget.name}>{deleteTarget.name}</span>
              ? Se puede restaurar desde Eliminados.
            </p>
            {actionError && <p className="mt-3 text-sm text-danger">{actionError}</p>}
        </Modal>
      )}
    </div>
  )
}
