/**
 * Empleados: lista de cajeras y carniceros a la izquierda y la ficha al costado.
 * Las acciones viven en la ficha; un solo alta elige el tipo.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import NumericInput from '../components/NumericInput'
import { formatARS, toLocalDate } from '../lib/datetime'
import { formatNumericInputValue, parseNumericInput } from '../lib/numericInput'
import { AdminSectionHeader } from '../components/AdminSectionHeader'
import HistoryStoreSelect from '../components/HistoryStoreSelect'
import { Button, Modal } from '../components/ui'
import { GrantButcherAccessModal, RevokeButcherAccessModal } from '../components/ButcherAccessModals'
import { buildStaffRoster, type StaffKind, type StaffMember } from '../lib/staffRoster'
import SalaryPaymentModal from './SalaryPaymentModal'
import type { CashierRow, EmployeeRow, EmployeeValeRow, StoreRow } from '../types/hw-api'

interface Props {
  onBack: () => void
  /** Los jefes anulan cualquier pago de sueldo. */
  isBoss?: boolean
}

const fieldClass = (bad: boolean) =>
  `w-full rounded-lg border bg-input px-3 py-2.5 text-ink focus:outline-none focus:ring-2 focus:ring-accent/30 ${
    bad ? 'border-danger' : 'border-line'
  }`

export default function StaffScreen({ onBack, isBoss = false }: Props) {
  const [cashiers, setCashiers] = useState<CashierRow[]>([])
  const [employees, setEmployees] = useState<EmployeeRow[]>([])
  const [stores, setStores] = useState<StoreRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [showLiquidation, setShowLiquidation] = useState(false)
  const [search, setSearch] = useState('')
  const [storeFilter, setStoreFilter] = useState('all')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [cashiersR, empR, storesR, emailsR] = await Promise.all([
      window.hw.listCashiers(),
      window.hw.listEmployees({ includeArchived: true }),
      window.hw.getStores(),
      window.hw.listButcherLoginEmails(),
    ])
    if (!cashiersR.ok) {
      setError(cashiersR.error ?? 'No se pudieron cargar las cajeras.')
      setLoading(false)
      return
    }
    if (!empR.ok) {
      setError(empR.error ?? 'No se pudieron cargar los empleados.')
      setLoading(false)
      return
    }
    let empList = empR.data
    for (const cashier of cashiersR.data) {
      const name = cashier.displayName.trim()
      if (!name) continue
      const existing = empList.find(
        e => e.kind === 'cashier' && e.name.trim().toLowerCase() === name.toLowerCase(),
      )
      if (!existing) {
        if (!cashier.active) continue
        const created = await window.hw.createEmployee({ name, weeklyWage: 0, kind: 'cashier' })
        if (created.ok) empList = [...empList, created.data]
        continue
      }
      if (cashier.active && !existing.active) {
        const restored = await window.hw.unarchiveEmployee({ id: existing.id })
        if (restored.ok) {
          empList = empList.map(e => e.id === existing.id ? restored.data : e)
        }
      }
    }
    const emailByUid = new Map(
      emailsR.ok ? emailsR.data.map(row => [row.uid, row.email]) : [],
    )
    setCashiers(cashiersR.data)
    setEmployees(empList.map(e => (
      e.firebaseUid && emailByUid.has(e.firebaseUid)
        ? { ...e, loginEmail: emailByUid.get(e.firebaseUid) ?? null }
        : e
    )))
    if (storesR.ok) setStores(storesR.data.filter(s => !s.archivedAt))
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const roster = useMemo(
    () => buildStaffRoster(
      cashiers,
      employees.map(e => ({
        id: e.id,
        name: e.name,
        weeklyWage: e.weeklyWage,
        active: e.active,
        kind: e.kind,
        homeStoreId: e.homeStoreId,
        firebaseUid: e.firebaseUid,
        loginEmail: e.loginEmail,
      })),
    ),
    [cashiers, employees],
  )

  const selected = useMemo(() => {
    if (!selectedKey) return null
    return [...roster.cashiers, ...roster.butchers].find(m => m.key === selectedKey) ?? null
  }, [roster, selectedKey])

  const query = search.trim().toLocaleLowerCase('es')
  const matches = (m: StaffMember) =>
    m.active !== showArchived && (!query || m.name.toLocaleLowerCase('es').includes(query))
  // Sin local asignado trabaja en todos: aparece con cualquier local elegido.
  const visible = (m: StaffMember) =>
    matches(m) && (storeFilter === 'all' || m.homeStoreId === null || m.homeStoreId === storeFilter)
  const visibleCashiers = roster.cashiers.filter(visible)
  const visibleButchers = roster.butchers.filter(visible)
  /** Coinciden con el nombre buscado pero son de otro local: se ofrece verlos. */
  const hiddenByStore = query
    ? [...roster.cashiers, ...roster.butchers].filter(m => matches(m) && !visible(m)).length
    : 0
  const activeCashiers = roster.cashiers.filter(m => m.active).length
  const activeButchers = roster.butchers.filter(m => m.active).length
  // Al recargar después de guardar, la lista queda en pantalla.
  const firstLoad = loading && roster.cashiers.length + roster.butchers.length === 0

  const storeName = (id: string | null) =>
    id ? (stores.find(s => s.id === id)?.name ?? 'Local') : 'Ambos'

  function showTab(archived: boolean) {
    setShowArchived(archived)
    setSelectedKey(null)
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-app text-ink">
      <AdminSectionHeader
        title="Empleados"
        subtitle={firstLoad ? undefined : `${activeCashiers} ${activeCashiers === 1 ? 'cajera' : 'cajeras'} · ${activeButchers} ${activeButchers === 1 ? 'carnicero' : 'carniceros'}`}
        onBack={onBack}
        actions={!showArchived && (
          <>
            <Button size="sm" variant="secondary" onClick={() => setShowLiquidation(true)} title="Sueldo menos vales de la semana">
              Pagar sueldos
            </Button>
            <Button size="sm" onClick={() => setShowCreate(true)}>+ Nuevo</Button>
          </>
        )}
      />

      <div className="mx-auto grid min-h-0 w-full max-w-[1600px] flex-1 grid-cols-[minmax(0,1fr)_clamp(calc(18rem*var(--letter)),42vw,calc(30rem*var(--letter)))] grid-rows-[minmax(0,1fr)]">
        <div className="flex min-h-0 flex-col border-r border-line bg-panel">
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-line px-5 py-3">
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              aria-label="Buscar empleado"
              placeholder="Buscar por nombre"
              className="min-w-[calc(12rem*var(--letter))] flex-1 rounded-lg border border-line bg-input px-3 py-2 text-base text-ink placeholder:text-muted focus:border-line-accent focus:outline-none"
            />
            {stores.length > 1 && (
              <div className="w-44 shrink-0">
                <label className="sr-only" htmlFor="staff-store-filter">Local</label>
                <HistoryStoreSelect id="staff-store-filter" stores={stores} value={storeFilter} onChange={setStoreFilter} />
              </div>
            )}
            <div className="grid shrink-0 grid-cols-2 rounded-xl bg-app p-1" role="tablist" aria-label="Estado del personal">
              {([[false, 'Activos'], [true, 'Eliminados']] as const).map(([archived, label]) => (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={showArchived === archived}
                  onClick={() => showTab(archived)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                    showArchived === archived ? 'bg-panel text-ink shadow-[0_1px_2px_rgba(28,28,30,0.12)]' : 'text-muted hover:text-ink'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {firstLoad && <p className="px-5 py-8 text-base text-muted">Cargando empleados…</p>}
            {error && !loading && (
              <div className="m-5 rounded-xl border border-danger/40 bg-danger/10 p-4">
                <p className="text-sm text-danger">{error}</p>
                <button type="button" onClick={() => void load()} className="mt-2 text-sm text-muted hover:text-ink">
                  Reintentar
                </button>
              </div>
            )}
            {!firstLoad && !error && (
              <>
                <StaffSection
                  title="Cajeras"
                  empty={
                    query
                      ? 'Ninguna cajera con ese nombre.'
                      : showArchived ? 'No hay cajeras inactivas.' : 'No hay cajeras. Agregá una con “+ Nuevo”.'
                  }
                  members={visibleCashiers}
                  selectedKey={selectedKey}
                  storeName={storeName}
                  onSelect={m => setSelectedKey(m.key)}
                />
                <StaffSection
                  title="Carniceros"
                  empty={
                    query
                      ? 'Ningún carnicero con ese nombre.'
                      : showArchived ? 'No hay carniceros eliminados.' : 'No hay carniceros. Agregá uno con “+ Nuevo”.'
                  }
                  members={visibleButchers}
                  selectedKey={selectedKey}
                  storeName={storeName}
                  onSelect={m => setSelectedKey(m.key)}
                />
                {hiddenByStore > 0 && (
                  <div className="flex items-center gap-3 px-5 py-4 text-sm text-muted">
                    <span>{hiddenByStore === 1 ? 'Hay 1 más en otro local.' : `Hay ${hiddenByStore} más en otro local.`}</span>
                    <Button size="sm" variant="secondary" onClick={() => setStoreFilter('all')}>Ver todos</Button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <aside className="flex min-h-0 flex-col bg-panel" aria-label="Ficha del empleado">
          {selected ? (
            <EmployeeDetail
              key={selected.key}
              member={selected}
              stores={stores}
              cashierStores={cashiers.find(c => c.uid === selected.cashierUid)?.authorizedStores ?? []}
              onChanged={load}
            />
          ) : (
            <p className="m-auto px-6 text-base text-muted">Elegí un empleado de la lista</p>
          )}
        </aside>
      </div>

      {showCreate && (
        <CreateEmployeeModal
          stores={stores}
          employees={employees}
          onClose={() => setShowCreate(false)}
          onSaved={async () => {
            setShowCreate(false)
            await load()
          }}
        />
      )}

      {showLiquidation && (
        <SalaryPaymentModal onClose={() => setShowLiquidation(false)} isBoss={isBoss} />
      )}
    </div>
  )
}

/** El celular todavía no se usa: el acceso para carniceros queda escondido, sin borrarlo. */
const PHONE_ACCESS_VISIBLE: boolean = false

function StaffSection({
  title,
  empty,
  members,
  selectedKey,
  storeName,
  onSelect,
}: {
  title: string
  empty: string
  members: StaffMember[]
  selectedKey: string | null
  storeName: (id: string | null) => string
  onSelect: (m: StaffMember) => void
}) {
  return (
    <section className="border-line [&+&]:mt-6 [&+&]:border-t">
      <h2 className="sticky top-0 z-10 flex items-center gap-2 border-b-2 border-line-strong bg-app px-5 py-2 text-lg font-bold leading-6 text-ink">
        {title} <span className="text-sm font-medium tabular-nums text-muted">{members.length}</span>
      </h2>
      {members.length === 0 ? (
        <p className="border-b border-line px-5 py-4 text-sm text-muted">{empty}</p>
      ) : (
        <ul>
          {members.map(m => {
            const active = m.key === selectedKey
            const store = storeName(m.homeStoreId)
            return (
              <li key={m.key}>
                <button
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(m)}
                  className={`flex w-full min-w-0 items-center gap-4 border-b border-line px-5 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40 ${
                    active ? 'bg-hover' : 'hover:bg-hover'
                  }`}
                >
                  <span className={`min-w-0 flex-1 truncate text-base text-ink ${active ? 'font-semibold' : 'font-medium'}`} title={m.name}>
                    {m.name}
                  </span>
                  <span className="w-32 min-w-0 shrink truncate text-sm text-muted" title={store}>{store}</span>
                  <span className="w-28 shrink-0 text-right text-base tabular-nums text-ink">{formatARS(m.weeklyWage)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function EmployeeDetail({
  member,
  stores,
  cashierStores,
  onChanged,
}: {
  member: StaffMember
  stores: StoreRow[]
  cashierStores: string[]
  onChanged: () => Promise<void>
}) {
  const [vales, setVales] = useState<EmployeeValeRow[]>([])
  const [loadingVales, setLoadingVales] = useState(Boolean(member.employeeId))
  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState(member.name)
  const [editWage, setEditWage] = useState(formatNumericInputValue(String(member.weeklyWage)))
  const [editHome, setEditHome] = useState(member.homeStoreId ?? '')
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'toggle' | 'delete' | 'archive' | 'restore' | null>(null)
  const [accessPanel, setAccessPanel] = useState<'grant' | 'revoke' | null>(null)
  const [grantingAccess, setGrantingAccess] = useState(false)
  const [badField, setBadField] = useState<'name' | 'wage' | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const wageRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!member.employeeId) {
      setVales([])
      setLoadingVales(false)
      return
    }
    setLoadingVales(true)
    void window.hw.listVales({ employeeId: member.employeeId }).then(r => {
      setLoadingVales(false)
      if (r.ok) setVales(r.data.filter(v => !v.cancelledAt))
    })
  }, [member.employeeId])

  async function saveEdit() {
    const name = editName.trim()
    if (!name) {
      setBadField('name')
      nameRef.current?.focus()
      return
    }
    const weeklyWage = parseNumericInput(editWage)
    if (weeklyWage === null || weeklyWage < 0) {
      setBadField('wage')
      wageRef.current?.focus()
      return
    }
    setSaving(true)
    setFormError(null)
    if (member.cashierUid) {
      const authorizedStores = cashierStores.length > 0
        ? cashierStores
        : stores.filter(s => !s.archivedAt).map(s => s.id)
      if (authorizedStores.length === 0) {
        setSaving(false)
        setFormError('No hay locales activos para actualizar la cajera.')
        return
      }
      const r = await window.hw.updateCashier({
        uid: member.cashierUid,
        displayName: name,
        authorizedStores,
      })
      if (!r.ok) {
        setSaving(false)
        setFormError(r.error ?? 'No se pudo actualizar la cuenta.')
        return
      }
    }
    if (member.employeeId) {
      const r = await window.hw.updateEmployee({
        id: member.employeeId,
        name,
        weeklyWage,
        homeStoreId: editHome || null,
      })
      if (!r.ok) {
        setSaving(false)
        setFormError(r.error ?? 'No se pudo actualizar el sueldo.')
        return
      }
    } else {
      const r = await window.hw.createEmployee({
        name,
        weeklyWage,
        kind: 'cashier',
        homeStoreId: editHome || null,
      })
      if (!r.ok) {
        setSaving(false)
        setFormError(r.error ?? 'No se pudo crear la ficha de sueldo.')
        return
      }
    }
    setSaving(false)
    setEditing(false)
    await onChanged()
  }

  async function runConfirm() {
    setBusy(true)
    setFormError(null)
    if (confirm === 'toggle' && member.cashierUid) {
      const r = await window.hw.toggleCashier({ uid: member.cashierUid, active: !member.active })
      if (!r.ok) {
        setBusy(false)
        setFormError(r.error ?? 'No se pudo cambiar el estado.')
        setConfirm(null)
        return
      }
    }
    if (confirm === 'delete' && member.cashierUid) {
      const r = await window.hw.deleteCashier({ uid: member.cashierUid })
      if (!r.ok) {
        setBusy(false)
        setFormError(r.error ?? 'No se pudo eliminar.')
        setConfirm(null)
        return
      }
      if (member.employeeId) await window.hw.archiveEmployee({ id: member.employeeId })
    }
    if (confirm === 'archive' && member.employeeId) {
      const r = await window.hw.archiveEmployee({ id: member.employeeId })
      if (!r.ok) {
        setBusy(false)
        setFormError(r.error ?? 'No se pudo eliminar.')
        setConfirm(null)
        return
      }
    }
    if (confirm === 'restore' && member.employeeId) {
      const r = await window.hw.unarchiveEmployee({ id: member.employeeId })
      if (!r.ok) {
        setBusy(false)
        setFormError(r.error ?? 'No se pudo restaurar.')
        setConfirm(null)
        return
      }
    }
    setBusy(false)
    setConfirm(null)
    await onChanged()
  }

  // Llegan del más viejo al más nuevo: el último vale va arriba.
  const newestVales = [...vales].reverse()
  const valeTotal = vales.reduce((s, v) => s + v.amount, 0)
  const roleLabel = member.kind === 'cashier' ? 'Cajera' : 'Carnicero'

  return (
    <>
      <div className="shrink-0 border-b border-line px-6 py-4">
        <h2 className="truncate text-xl font-semibold tracking-tight text-ink" title={member.name}>{member.name}</h2>
        <p className="mt-0.5 truncate text-sm text-muted" title={member.email ?? undefined}>
          {roleLabel}
          {!member.active && (member.kind === 'cashier' ? ' · Inactiva' : ' · Eliminado')}
          {member.kind === 'butcher' && member.firebaseUid && ' · Acceso celular'}
        </p>
        {member.email && (
          <p className="truncate text-sm text-ink" title={member.email}>{member.email}</p>
        )}
      </div>

      {editing ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-sm text-ink" htmlFor="staff-edit-name">Nombre</label>
              <input
                id="staff-edit-name"
                ref={nameRef}
                type="text"
                value={editName}
                maxLength={100}
                aria-invalid={badField === 'name' || undefined}
                onChange={e => { setEditName(e.target.value); setBadField(null) }}
                className={fieldClass(badField === 'name')}
              />
              {badField === 'name' && <p className="mt-1 text-sm text-danger">El nombre es obligatorio.</p>}
            </div>
            <div>
              <label className="mb-1 block text-sm text-ink" htmlFor="staff-edit-wage">Sueldo semanal ($)</label>
              <NumericInput
                id="staff-edit-wage"
                ref={wageRef}
                value={editWage}
                onChange={v => { setEditWage(v); setBadField(null) }}
                aria-invalid={badField === 'wage' || undefined}
                className={fieldClass(badField === 'wage')}
              />
              {badField === 'wage' && <p className="mt-1 text-sm text-danger">Ingresá el sueldo semanal (puede ser 0).</p>}
            </div>
            <div>
              <label className="mb-1 block text-sm text-ink" htmlFor="staff-edit-store">Local habitual</label>
              <select
                id="staff-edit-store"
                value={editHome}
                onChange={e => setEditHome(e.target.value)}
                className={fieldClass(false)}
              >
                <option value="">Ambos / sin asignar</option>
                {stores.filter(s => !s.archivedAt).map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  setEditing(false)
                  setEditName(member.name)
                  setEditWage(formatNumericInputValue(String(member.weeklyWage)))
                  setEditHome(member.homeStoreId ?? '')
                  setFormError(null)
                  setBadField(null)
                }}
              >
                Cancelar
              </Button>
              <Button className="flex-1" loading={saving} onClick={() => void saveEdit()}>
                {saving ? 'Guardando…' : 'Guardar'}
              </Button>
            </div>
          </div>
          {formError && <p className="mt-3 text-sm text-danger">{formError}</p>}
        </div>
      ) : (
        <>
          <div className="shrink-0 px-6 pt-4">
            <div className="flex items-center gap-4 rounded-lg border border-line bg-app px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-base text-muted">
                  Sueldo:{' '}
                  <span className="font-semibold tabular-nums text-ink">
                    {formatARS(member.weeklyWage)} / sem.
                  </span>
                </p>
                <p className="mt-1 text-base text-muted">
                  Local habitual:{' '}
                  <span className="text-ink">
                    {member.homeStoreId
                      ? (stores.find(s => s.id === member.homeStoreId)?.name ?? 'Local')
                      : 'Ambos'}
                  </span>
                </p>
              </div>
              <Button variant="secondary" className="shrink-0" onClick={() => setEditing(true)}>
                Editar datos
              </Button>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col pt-4">
            {member.employeeId && (
              <>
                <div className="flex shrink-0 items-center justify-between gap-2 px-6 pb-2">
                  <h3 className="text-sm font-semibold text-muted">Vales ({vales.length})</h3>
                  {vales.length > 0 && (
                    <span className="text-base font-semibold tabular-nums text-ink">{formatARS(valeTotal)}</span>
                  )}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto border-t border-line px-6">
                  {loadingVales ? (
                    <p className="py-3 text-sm text-muted">Cargando vales…</p>
                  ) : vales.length === 0 ? (
                    <p className="py-3 text-sm text-muted">Sin vales registrados.</p>
                  ) : (
                    <ul className="divide-y divide-line">
                      {newestVales.map(v => (
                        <li key={v.id} className="flex min-w-0 items-center gap-3 py-2 text-sm">
                          <span className="shrink-0 tabular-nums text-muted">{toLocalDate(v.paidAt)}</span>
                          <span
                            className="min-w-0 flex-1 truncate text-ink"
                            title={v.description ?? 'Adelanto'}
                          >
                            {v.description ?? 'Adelanto'}
                          </span>
                          <span className="shrink-0 tabular-nums text-ink">
                            {formatARS(v.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="shrink-0 space-y-3 border-t border-line px-6 py-4">
            {formError && <p className="text-sm text-danger">{formError}</p>}
            {confirm ? (
              <div className="rounded-lg border border-line bg-app p-3">
                <p className="text-sm text-ink">
                  {confirm === 'toggle' && (member.active
                    ? `¿Desactivar a ${member.name}? No podrá entrar a la app.`
                    : `¿Reactivar a ${member.name}?`)}
                  {confirm === 'delete' && `¿Estás seguro que querés eliminar a ${member.name}?`}
                  {confirm === 'archive' && `¿Estás seguro que querés eliminar a ${member.name}?`}
                  {confirm === 'restore' && `¿Restaurar a ${member.name}?`}
                </p>
                <div className="mt-3 flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirm(null)}
                    className="flex-1 rounded-xl border border-line py-2 text-sm text-ink hover:bg-hover"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runConfirm()}
                    className={`flex-1 rounded-xl py-2 text-sm font-semibold ${
                      confirm === 'restore' || (confirm === 'toggle' && !member.active)
                        ? 'bg-accent text-ink hover:bg-accent'
                        : 'border border-danger/40 bg-danger/15 text-danger hover:bg-danger/25'
                    }`}
                  >
                    {busy ? '…' : confirm === 'restore' ? 'Restaurar' : confirm === 'toggle'
                      ? (member.active ? 'Desactivar' : 'Reactivar')
                      : 'Eliminar'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {PHONE_ACCESS_VISIBLE && member.kind === 'butcher' && member.employeeId && member.active && !member.firebaseUid && (
                  <button
                    type="button"
                    disabled={grantingAccess}
                    onClick={() => {
                      const employeeId = member.employeeId
                      if (!employeeId) return
                      setGrantingAccess(true)
                      setFormError(null)
                      void window.hw.grantButcherAccess({ employeeId }).then(async r => {
                        setGrantingAccess(false)
                        if (r.ok) {
                          await onChanged()
                          return
                        }
                        if (r.code === 'EMAIL_REQUIRED') {
                          setAccessPanel('grant')
                          return
                        }
                        setFormError(r.error ?? 'No se pudo otorgar el acceso.')
                      })
                    }}
                    className="w-full rounded-xl border border-line bg-panel px-4 py-2.5 text-sm font-semibold text-ink hover:bg-hover disabled:opacity-50"
                  >
                    {grantingAccess ? 'Restableciendo…' : 'Dar acceso al celular'}
                  </button>
                )}
                {member.kind === 'butcher' && member.employeeId && member.firebaseUid && (
                  <button
                    type="button"
                    onClick={() => setAccessPanel('revoke')}
                    className="w-full rounded-lg border border-line px-4 py-2 text-sm text-ink hover:bg-hover"
                  >
                    Revocar acceso
                  </button>
                )}
                {member.cashierUid && (
                  <button
                    type="button"
                    onClick={() => setConfirm('toggle')}
                    className="w-full rounded-lg border border-line px-4 py-2 text-sm text-ink hover:bg-hover"
                  >
                    {member.active ? 'Desactivar' : 'Reactivar'}
                  </button>
                )}
                {member.cashierUid && member.active && (
                  <button
                    type="button"
                    onClick={() => setConfirm('delete')}
                    className="w-full rounded-xl border border-line bg-panel px-4 py-2.5 text-sm font-semibold text-danger-ink hover:bg-danger-soft"
                  >
                    Eliminar
                  </button>
                )}
                {!member.cashierUid && member.employeeId && member.active && (
                  <button
                    type="button"
                    onClick={() => setConfirm('archive')}
                    className="w-full rounded-xl border border-line bg-panel px-4 py-2.5 text-sm font-semibold text-danger-ink hover:bg-danger-soft"
                  >
                    Eliminar
                  </button>
                )}
                {!member.cashierUid && member.employeeId && !member.active && (
                  <button
                    type="button"
                    onClick={() => setConfirm('restore')}
                    className="w-full rounded-lg border border-line px-4 py-2 text-sm text-ink hover:bg-hover"
                  >
                    Restaurar
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
      {accessPanel === 'grant' && member.employeeId && (
        <GrantButcherAccessModal
          employeeName={member.name}
          onCancel={() => setAccessPanel(null)}
          onGrant={async email => {
            const employeeId = member.employeeId
            if (!employeeId) return 'Falta la ficha del empleado.'
            const r = await window.hw.grantButcherAccess({ employeeId, email })
            if (!r.ok) return r.error ?? 'No se pudo otorgar el acceso.'
            setAccessPanel(null)
            await onChanged()
            return null
          }}
        />
      )}
      {accessPanel === 'revoke' && member.employeeId && (
        <RevokeButcherAccessModal
          employeeName={member.name}
          onCancel={() => setAccessPanel(null)}
          onConfirm={async () => {
            const employeeId = member.employeeId
            if (!employeeId) return
            const r = await window.hw.revokeButcherAccess({ employeeId })
            if (!r.ok) {
              setFormError(r.error ?? 'No se pudo revocar el acceso.')
              setAccessPanel(null)
              return
            }
            setAccessPanel(null)
            await onChanged()
          }}
        />
      )}
    </>
  )
}

function CreateEmployeeModal({
  stores,
  employees,
  onClose,
  onSaved,
}: {
  stores: StoreRow[]
  employees: EmployeeRow[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [kind, setKind] = useState<StaffKind | null>(null)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [wage, setWage] = useState('')
  const [homeStoreId, setHomeStoreId] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [createdEmail, setCreatedEmail] = useState<string | null>(null)
  const [badField, setBadField] = useState<{ field: 'name' | 'email' | 'wage'; message: string } | null>(null)
  const nameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const wageRef = useRef<HTMLInputElement>(null)

  function reject(field: 'name' | 'email' | 'wage', message: string) {
    setBadField({ field, message })
    ;({ name: nameRef, email: emailRef, wage: wageRef })[field].current?.focus()
  }

  const fieldError = (field: 'name' | 'email' | 'wage') =>
    badField?.field === field && <p className="mt-1 text-sm text-danger">{badField.message}</p>

  const storeIds = stores.filter(s => !s.archivedAt).map(s => s.id)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!kind) return
    const trimmed = name.trim()
    if (!trimmed) return reject('name', 'El nombre es obligatorio.')
    if (kind === 'cashier' && trimmed.length < 2) return reject('name', 'El nombre debe tener al menos 2 caracteres.')
    const mail = email.trim().toLowerCase()
    if (kind === 'cashier' && (!mail || !mail.includes('@'))) return reject('email', 'El email es obligatorio.')
    if (kind === 'butcher' && mail && !mail.includes('@')) return reject('email', 'El email no es válido.')
    const weeklyWage = parseNumericInput(wage)
    if (weeklyWage === null || weeklyWage < 0) return reject('wage', 'Ingresá el sueldo semanal (puede ser 0).')
    setSaving(true)
    setFormError(null)

    if (kind === 'cashier') {
      if (storeIds.length === 0) {
        setSaving(false)
        setFormError('No hay locales activos. Creá un local antes de dar de alta una cajera.')
        return
      }
      const r = await window.hw.createCashier({
        displayName: trimmed,
        email: mail,
        authorizedStores: storeIds,
      })
      if (!r.ok) {
        setSaving(false)
        setFormError(r.error ?? 'No se pudo crear la cajera.')
        return
      }
      const existing = employees.find(
        emp => emp.kind === 'cashier' && emp.name.trim().toLowerCase() === trimmed.toLowerCase(),
      )
      if (existing) {
        await window.hw.updateEmployee({
          id: existing.id,
          weeklyWage,
          homeStoreId: homeStoreId || null,
        })
      } else {
        await window.hw.createEmployee({
          name: trimmed,
          weeklyWage,
          kind: 'cashier',
          homeStoreId: homeStoreId || null,
        })
      }
      setSaving(false)
      setCreatedEmail(mail)
      return
    }

    const r = await window.hw.createEmployee({
      name: trimmed,
      weeklyWage,
      kind: 'butcher',
      homeStoreId: homeStoreId || null,
    })
    if (!r.ok) {
      setSaving(false)
      setFormError(r.error ?? 'No se pudo crear el empleado.')
      return
    }
    if (mail) {
      const access = await window.hw.grantButcherAccess({ employeeId: r.data.id, email: mail })
      setSaving(false)
      if (!access.ok) {
        setFormError(access.error ?? 'La ficha se creó, pero no se pudo enviar el acceso al celu.')
        await onSaved()
        return
      }
      setCreatedEmail(mail)
      return
    }
    setSaving(false)
    await onSaved()
    onClose()
  }

  if (createdEmail) {
    return (
      <Modal
        open
        onClose={() => { void onSaved() }}
        title={kind === 'butcher' ? 'Carnicero creado' : 'Cajera creada'}
        footer={<Button className="mr-auto" onClick={() => void onSaved()}>Cerrar</Button>}
      >
        <p className="text-sm text-muted">
          Se envió un email a <strong className="text-ink">{createdEmail}</strong> para que configure su contraseña.
        </p>
      </Modal>
    )
  }

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      closeOnOverlay={!saving}
      title="Nuevo empleado"
    >
        {!kind ? (
          <div className="space-y-3">
            <p className="text-sm text-muted">¿Qué tipo de empleado querés agregar?</p>
            <button
              type="button"
              onClick={() => setKind('cashier')}
              className="w-full rounded-xl border border-line bg-raised px-4 py-3 text-left hover:bg-hover"
            >
              <p className="text-sm font-medium">Cajera</p>
              <p className="mt-0.5 text-xs text-muted">Acceso a la app · sueldo y vales</p>
            </button>
            <button
              type="button"
              onClick={() => setKind('butcher')}
              className="w-full rounded-xl border border-line bg-raised px-4 py-3 text-left hover:bg-hover"
            >
              <p className="text-sm font-medium">Carnicero</p>
              <p className="mt-0.5 text-xs text-muted">{PHONE_ACCESS_VISIBLE ? 'Sueldo y vales. El email, si lo cargás, abre el celu.' : 'Sueldo y vales'}</p>
            </button>
            <Button fullWidth variant="secondary" onClick={onClose}>Cancelar</Button>
          </div>
        ) : (
          <form noValidate onSubmit={e => void handleSubmit(e)} className="space-y-4">
            <p className="text-xs text-muted">
              {kind === 'cashier'
                ? 'Recibirá un email para definir su contraseña. Puede operar en todos los locales activos.'
                : !PHONE_ACCESS_VISIBLE ? 'Ficha de sueldo y vales. No entra a la app.'
                : 'Sin email queda solo la ficha de sueldo y vales. Con email, le llega el mail para elegir la contraseña y entra al celu.'}
            </p>
            <div>
              <label className="mb-1 block text-sm text-ink">Nombre</label>
              <input
                ref={nameRef}
                type="text"
                aria-label="Nombre"
                aria-invalid={badField?.field === 'name' || undefined}
                value={name}
                maxLength={100}
                onChange={e => { setName(e.target.value); setBadField(null) }}
                autoFocus
                className={fieldClass(badField?.field === 'name')}
                placeholder="Nombre del empleado"
              />
              {fieldError('name')}
            </div>
            {(kind === 'cashier' || PHONE_ACCESS_VISIBLE) && (
              <div>
                <label className="mb-1 block text-sm text-ink">
                  Email{kind === 'butcher' ? ' (opcional)' : ''}
                </label>
                <input
                  ref={emailRef}
                  type="email"
                  aria-label="Email"
                  aria-invalid={badField?.field === 'email' || undefined}
                  value={email}
                  maxLength={120}
                  onChange={e => { setEmail(e.target.value); setBadField(null) }}
                  autoComplete="off"
                  className={fieldClass(badField?.field === 'email')}
                />
                {fieldError('email')}
              </div>
            )}
            <div>
              <label className="mb-1 block text-sm text-ink">Sueldo semanal ($)</label>
              <NumericInput
                ref={wageRef}
                aria-label="Sueldo semanal"
                aria-invalid={badField?.field === 'wage' || undefined}
                value={wage}
                onChange={v => { setWage(v); setBadField(null) }}
                className={fieldClass(badField?.field === 'wage')}
                placeholder="0"
              />
              {fieldError('wage')}
            </div>
            <div>
              <label className="mb-1 block text-sm text-ink">Local habitual</label>
              <select
                value={homeStoreId}
                onChange={e => setHomeStoreId(e.target.value)}
                className="w-full rounded-lg border border-line bg-input px-3 py-2.5 text-ink focus:border-line-accent focus:outline-none"
              >
                <option value="">Ambos / sin asignar</option>
                {stores.filter(s => !s.archivedAt).map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
              <p className="mt-1 text-2xs text-muted">
                Si no asignás, aparece en asistencia y vales de todos los locales.
              </p>
            </div>
            {formError && <p className="text-sm text-danger">{formError}</p>}
            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                className="flex-1"
                disabled={saving}
                onClick={() => { setKind(null); setFormError(null); setBadField(null) }}
              >
                Atrás
              </Button>
              <Button type="submit" className="flex-1" loading={saving}>
                {kind === 'cashier' || email.trim() ? 'Crear y enviar email' : 'Crear'}
              </Button>
            </div>
          </form>
        )}
    </Modal>
  )
}
