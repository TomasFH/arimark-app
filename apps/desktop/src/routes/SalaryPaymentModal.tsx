/**
 * Liquidación semanal: sueldo − vales, pago en efectivo del turno, archivo por semana.
 * La nota es opcional (ej. “le pagué menos porque llegó tarde”).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  addDaysYmd,
  formatARS,
  toLocalDate,
  toLocalDateTime,
  weekStartMondayLocalYmd,
} from '../lib/datetime'
import type {
  EmployeeRow,
  RemoteEmployeeValeRow,
  RemoteSalaryWeek,
  SalaryPaymentRow,
  WeeklyValeSummary,
} from '../types/hw-api'
import { Button, ModalCloseButton, ModalLayer } from '../components/ui'
import {
  clearSalaryWeekRemoteCache,
  getSalaryWeekRemoteCache,
  invalidateSalaryWeekRemoteCache,
  setSalaryWeekRemoteCache,
  shouldRefetchSalaryWeek,
} from '../lib/salaryWeekCache'
import {
  canPayCurrentSalaryWeek,
  canVoidSalaryPayment,
  mergeSalaryPayments,
  salaryPaymentRecordedText,
  salaryPaymentVoidText,
  voidedSalaryPaymentsByEmployee,
  snapshotToValeLines,
  valeInLocalWeek,
  type SalaryValeLine,
} from '../lib/salaryWeekView'
import { showAppToast } from '../components/ui/AppToast'

function normalize(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

interface Props {
  onClose: () => void
  onPaid?: () => void
  /** Los jefes anulan cualquier pago; la cajera, solo los de su turno abierto. */
  isBoss?: boolean
}

/** Vales que se ven en la ficha; el resto se consulta en su propia ventana. */
const VALES_PREVIEW = 3

const WEEK_BUTTON =
  'inline-flex h-9 items-center gap-1.5 rounded-lg border border-line px-3 text-sm leading-none text-ink transition-colors hover:bg-hover disabled:opacity-40'

/** Dibujada: la flecha de texto usa otra letra y corría el renglón dentro del botón. */
function WeekArrow({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg className={`h-3.5 w-3.5 shrink-0 ${direction === 'right' ? 'rotate-180' : ''}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M13 8H3M7 4 3 8l4 4" />
    </svg>
  )
}

function ValeLineItem({ vale }: { vale: SalaryValeLine }) {
  const label = vale.description?.trim() || 'Vale'
  return (
    <li className="flex min-w-0 items-baseline gap-3 px-3 py-1.5">
      <span className="min-w-0 flex-1 truncate text-sm text-ink" title={label}>{label}</span>
      <span className="shrink-0 text-xs text-muted">{toLocalDateTime(vale.paidAt)}</span>
      <span className="w-24 shrink-0 text-right text-sm text-ink tabular-nums">{formatARS(vale.amount)}</span>
    </li>
  )
}

interface RowState {
  employee: EmployeeRow
  summary: WeeklyValeSummary | null
  vales: SalaryValeLine[]
  payment: SalaryPaymentRow | null
  voided: SalaryPaymentRow[]
  loadError: string | null
}

export default function SalaryPaymentModal({ onClose, onPaid, isBoss = false }: Props) {
  const currentWeekStart = weekStartMondayLocalYmd()
  const [weekStart, setWeekStart] = useState(currentWeekStart)
  const weekEnd = addDaysYmd(weekStart, 6)
  const weekLabel = `${toLocalDate(`${weekStart}T12:00:00.000Z`)} – ${toLocalDate(`${weekEnd}T12:00:00.000Z`)}`

  const [rows, setRows] = useState<RowState[]>([])
  const [filterText, setFilterText] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [openShiftId, setOpenShiftId] = useState<string | null>(null)
  const hasShift = openShiftId != null
  const [notesByEmployee, setNotesByEmployee] = useState<Record<string, string>>({})
  const [payingId, setPayingId] = useState<string | null>(null)
  const [payError, setPayError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showAllVales, setShowAllVales] = useState(false)
  const [voidingId, setVoidingId] = useState<string | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const [voidError, setVoidError] = useState<string | null>(null)
  const voidReasonRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void window.hw.getUserOpenShift().then(r => {
      setOpenShiftId(r.ok && r.data ? r.data.shiftId : null)
    })
  }, [])

  // Cerrar y volver a abrir trae siempre lo último, también de las semanas pasadas.
  useEffect(() => clearSalaryWeekRemoteCache, [])

  async function load(force = false) {
    setLoading(true)
    setError(null)
    const empRes = await window.hw.listEmployees()
    if (!empRes.ok) {
      setLoading(false)
      setError(empRes.error ?? 'Error al cargar empleados.')
      return
    }

    const refetchRemote = shouldRefetchSalaryWeek(weekStart, force)
    const [localPayRes, remoteWeekRes] = await Promise.all([
      window.hw.listSalaryPayments({ weekStart }),
      refetchRemote
        ? window.hw.getRemoteSalaryWeek({ weekStart })
        : Promise.resolve({ ok: true as const, data: getSalaryWeekRemoteCache(weekStart) ?? { payments: [], vales: [] } }),
    ])
    const localPayments = localPayRes.ok ? localPayRes.data : []
    let remote: RemoteSalaryWeek = { payments: [], vales: [] }
    if (refetchRemote) {
      if (remoteWeekRes.ok) {
        remote = remoteWeekRes.data
        setSalaryWeekRemoteCache(weekStart, remote)
      }
    } else if (remoteWeekRes.ok) {
      remote = remoteWeekRes.data
    }
    const remotePayments = remote.payments
    const remoteVales: RemoteEmployeeValeRow[] = remote.vales.filter(v => valeInLocalWeek(v.paidAt, weekStart, weekEnd))
    const paymentsByEmp = mergeSalaryPayments(localPayments, remotePayments)
    const voidedByEmp = voidedSalaryPaymentsByEmployee(localPayments, remotePayments)

    const eligible = empRes.data.filter(e => e.weeklyWage > 0 || paymentsByEmp.has(e.id) || voidedByEmp.has(e.id))
    const next: RowState[] = []

    for (const employee of eligible) {
      const payment = paymentsByEmp.get(employee.id) ?? null
      const voided = voidedByEmp.get(employee.id) ?? []
      if (payment) {
        const snapVales = snapshotToValeLines(payment.valesSnapshot)
        next.push({
          employee,
          summary: {
            employeeId: employee.id,
            weekStart,
            weekEnd,
            weeklyWage: payment.amount,
            totalVales: payment.valesDeducted,
            netToPay: payment.netPaid,
          },
          vales: snapVales.length > 0 ? snapVales : [],
          payment,
          voided,
          loadError: null,
        })
        continue
      }

      const [sumRes, localValesRes] = await Promise.all([
        window.hw.getWeeklyValeSummary({ employeeId: employee.id, weekStart }),
        window.hw.listVales({ employeeId: employee.id, weekStart, weekEnd }),
      ])

      if (!sumRes.ok) {
        next.push({
          employee,
          summary: null,
          vales: [],
          payment: null,
          voided,
          loadError: sumRes.error ?? 'Error al cargar resumen.',
        })
        continue
      }

      const byId = new Map<string, SalaryValeLine>()
      if (localValesRes.ok) {
        for (const v of localValesRes.data) {
          if (!valeInLocalWeek(v.paidAt, weekStart, weekEnd)) continue
          if (v.cancelledAt) continue
          byId.set(v.id, {
            id: v.id,
            amount: v.amount,
            description: v.description,
            paidAt: v.paidAt,
            storeId: null,
          })
        }
      }
      for (const v of remoteVales) {
        if (v.employeeId !== employee.id) continue
        if (v.cancelledAt) continue
        byId.set(v.id, {
          id: v.id,
          amount: v.amount,
          description: v.description,
          paidAt: v.paidAt,
          storeId: v.storeId,
        })
      }

      const vales = [...byId.values()].sort((a, b) => b.paidAt.localeCompare(a.paidAt))
      const totalVales = vales.reduce((s, v) => s + v.amount, 0)
      const weeklyWage = sumRes.data.weeklyWage
      const netToPay = Math.max(0, weeklyWage - totalVales)

      next.push({
        employee,
        summary: {
          ...sumRes.data,
          totalVales,
          netToPay,
        },
        vales,
        payment: null,
        voided,
        loadError: null,
      })
    }

    setRows(next)
    setLoading(false)
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekStart])

  const filteredRows = useMemo(() => {
    const q = normalize(filterText.trim())
    if (!q) return rows
    return rows.filter(r => normalize(r.employee.name).includes(q))
  }, [rows, filterText])

  const unpaid = filteredRows.filter(r => !r.payment)
  const totalNet = unpaid.reduce((sum, r) => sum + (r.summary?.netToPay ?? 0), 0)
  const totalVales = filteredRows.reduce((sum, r) => sum + (r.summary?.totalVales ?? 0), 0)
  const totalGross = filteredRows.reduce((sum, r) => sum + (r.summary?.weeklyWage ?? 0), 0)
  const totalPaid = filteredRows
    .filter(r => r.payment)
    .reduce((sum, r) => sum + (r.payment?.netPaid ?? 0), 0)

  const paying = payingId ? rows.find(r => r.employee.id === payingId) ?? null : null
  const isCurrentWeek = weekStart === currentWeekStart
  const canPayThisWeek = canPayCurrentSalaryWeek(weekStart, currentWeekStart, hasShift)

  const voiding = voidingId ? rows.find(r => r.payment?.id === voidingId) ?? null : null
  const selected = filteredRows.find(r => r.employee.id === selectedId) ?? filteredRows[0] ?? null

  function closeVoid() {
    if (saving) return
    setVoidingId(null)
    setVoidReason('')
    setVoidError(null)
  }

  async function confirmVoid() {
    if (!voiding?.payment || saving) return
    if (voidReason.trim().length < 3) {
      setVoidError('Escribí el motivo (por ejemplo, «pago de prueba»).')
      voidReasonRef.current?.focus()
      return
    }
    setSaving(true)
    setVoidError(null)
    const res = await window.hw.voidSalaryPayment({ id: voiding.payment.id, reason: voidReason.trim() })
    setSaving(false)
    if (!res.ok) {
      setVoidError(res.error ?? 'No se pudo anular el pago.')
      return
    }
    showAppToast(res.data.moneyBack
      ? 'Pago anulado'
      : 'Pago anulado. La plata se corrige desde la PC donde se abrió ese turno.', 'warning')
    setVoidingId(null)
    setVoidReason('')
    onPaid?.()
    invalidateSalaryWeekRemoteCache(weekStart)
    await load(true)
  }

  async function confirmPay() {
    if (!paying || !paying.summary || paying.payment || saving) return
    setSaving(true)
    setPayError(null)
    const note = (notesByEmployee[paying.employee.id] ?? '').trim()
    const res = await window.hw.payWeeklySalary({
      employeeId: paying.employee.id,
      weekStart,
      amount: paying.summary.weeklyWage,
      valesDeducted: paying.summary.totalVales,
      notes: note.length > 0 ? note : null,
      valesSnapshot: paying.vales.map(v => ({
        id: v.id,
        amount: v.amount,
        description: v.description,
        paidAt: v.paidAt,
      })),
    })
    if (!res.ok) {
      setSaving(false)
      setPayError(res.error ?? 'No se pudo registrar el pago.')
      return
    }
    setSaving(false)
    showAppToast('Sueldo pagado')
    setPayingId(null)
    onPaid?.()
    invalidateSalaryWeekRemoteCache(weekStart)
    await load(true)
  }

  return createPortal(
    <ModalLayer
      onClose={onClose}
      enabled={!payingId && !voidingId && !showAllVales}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-overlay p-4"
    >
      <div className="flex h-[90vh] max-h-[42rem] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
        <div className="flex shrink-0 items-center justify-between gap-2 min-w-0 border-b border-line px-5 py-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold tracking-tight text-ink">Pagar sueldos</h2>
            <p className="mt-0.5 truncate text-xs text-muted" title={weekLabel}>
              {isCurrentWeek ? 'Esta semana' : <span className="text-warning">Semana pasada: solo consulta</span>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setWeekStart(addDaysYmd(weekStart, -7))}
              className={WEEK_BUTTON}
            >
              <WeekArrow direction="left" />
              Semana anterior
            </button>
            <span className="px-1 text-center text-sm font-semibold leading-none tabular-nums text-ink">{weekLabel}</span>
            <button
              type="button"
              onClick={() => setWeekStart(addDaysYmd(weekStart, 7))}
              disabled={weekStart >= currentWeekStart}
              className={WEEK_BUTTON}
            >
              Semana siguiente
              <WeekArrow direction="right" />
            </button>
            <ModalCloseButton onClick={onClose} />
          </div>
        </div>

        {error && (
          <div className="m-3 shrink-0 rounded-lg bg-danger/10 border border-danger/30 px-3 py-2">
            <p className="text-sm text-danger">{error}</p>
            <button type="button" onClick={() => void load(true)} className="mt-1 text-sm text-ink underline underline-offset-4">
              Reintentar
            </button>
          </div>
        )}

        {loading ? (
          <p className="flex-1 py-8 text-center text-sm text-muted">Cargando…</p>
        ) : rows.length === 0 ? (
          <div className="flex-1 py-8 text-center space-y-1">
            {!error && (
              <>
                <p className="text-sm text-muted">No hay empleados con sueldo semanal &gt; 0.</p>
                <p className="text-xs text-subtle">Configuralo en Empleados.</p>
              </>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1">
            <aside aria-label="Empleados" className="flex min-h-0 w-64 shrink-0 flex-col border-r border-line bg-app">
              <div className="shrink-0 p-2">
                <input
                  type="text"
                  value={filterText}
                  onChange={e => setFilterText(e.target.value)}
                  maxLength={100}
                  placeholder="Buscar empleado…"
                  className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                />
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {filteredRows.length === 0 && (
                  <p className="px-3 py-4 text-sm text-muted">Ningún empleado coincide con la búsqueda.</p>
                )}
                {filteredRows.map(row => {
                  const active = row.employee.id === selected?.employee.id
                  return (
                    <button
                      key={row.employee.id}
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => setSelectedId(row.employee.id)}
                      className={`flex w-full min-w-0 items-center gap-2 border-b border-l-[3px] border-b-line px-3 py-2.5 text-left transition-colors ${
                        active ? 'border-l-accent bg-accent-soft' : 'border-l-transparent hover:bg-hover'
                      }`}
                    >
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={row.employee.name}>
                        {row.employee.name}
                      </span>
                      {row.payment ? (
                        <span className="shrink-0 rounded-md bg-success-soft px-2 py-0.5 text-xs font-medium text-success-ink">Pagado</span>
                      ) : row.summary ? (
                        <span className="shrink-0 text-sm text-ink tabular-nums">{formatARS(row.summary.netToPay)}</span>
                      ) : (
                        <span className="shrink-0 text-xs text-danger">Error</span>
                      )}
                    </button>
                  )
                })}
              </div>
              {filteredRows.length > 0 && (
                <dl className="shrink-0 space-y-1 border-t border-line bg-panel px-3 py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-xs text-muted">Sueldos</dt>
                    <dd className="text-sm text-ink tabular-nums">{formatARS(totalGross)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-xs text-muted">Vales</dt>
                    <dd className="text-sm text-ink tabular-nums">{formatARS(totalVales)}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <dt className="text-xs text-muted">{totalPaid > 0 && unpaid.length === 0 ? 'Pagado' : 'A pagar'}</dt>
                    <dd className="text-lg font-semibold text-success-ink tabular-nums">
                      {formatARS(unpaid.length === 0 ? totalPaid : totalNet)}
                    </dd>
                  </div>
                </dl>
              )}
            </aside>

            {selected && (() => {
              const { employee, summary, vales, loadError, payment, voided } = selected
              return (
                <section aria-label="Liquidación del empleado" className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <div className="shrink-0 space-y-2 px-4 pt-3">
                    <p className="truncate text-base font-semibold text-ink" title={employee.name}>{employee.name}</p>
                    {summary && (
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded-lg border border-line bg-app px-2 py-2">
                          <p className="text-xs text-muted">Sueldo</p>
                          <p className="text-xl font-semibold leading-tight text-ink tabular-nums">{formatARS(summary.weeklyWage)}</p>
                        </div>
                        <div className="rounded-lg border border-warning/30 bg-warning-soft px-2 py-2">
                          <p className="text-xs text-muted">Vales</p>
                          <p className="text-xl font-semibold leading-tight text-warning tabular-nums">{formatARS(summary.totalVales)}</p>
                        </div>
                        <div className="rounded-lg border border-success/30 bg-success-soft px-2 py-2">
                          <p className="text-xs text-muted">Neto</p>
                          <p className="text-xl font-semibold leading-tight text-success-ink tabular-nums">{formatARS(summary.netToPay)}</p>
                        </div>
                      </div>
                    )}
                    {loadError && <p className="text-sm text-danger">{loadError}</p>}
                  </div>

                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
                    {summary && (vales.length > 0 ? (
                      <div>
                        <p className="pb-1 text-xs text-muted">Vales de la semana ({vales.length})</p>
                        <ul className="divide-y divide-line rounded-lg border border-line bg-app">
                          {vales.slice(0, VALES_PREVIEW).map(v => <ValeLineItem key={v.id} vale={v} />)}
                        </ul>
                        {vales.length > VALES_PREVIEW && (
                          <button
                            type="button"
                            onClick={() => setShowAllVales(true)}
                            className="mt-1.5 w-full rounded-lg border border-line py-1.5 text-sm text-ink hover:bg-hover transition-colors"
                          >
                            Ver los {vales.length} vales
                          </button>
                        )}
                      </div>
                    ) : summary.totalVales === 0 && (
                      <p className="text-xs text-subtle">Sin vales esta semana.</p>
                    ))}

                    {payment?.notes && (
                      <p className="break-words text-sm text-muted">Nota: {payment.notes}</p>
                    )}
                    {payment && (
                      <div className="flex items-center gap-3 min-w-0">
                        <p className="min-w-0 flex-1 text-xs text-muted" title={salaryPaymentRecordedText(payment)}>
                          {salaryPaymentRecordedText(payment)}
                        </p>
                        {canVoidSalaryPayment(payment, isBoss, openShiftId) && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(employee.id)
                              setVoidError(null)
                              setVoidReason('')
                              setVoidingId(payment.id)
                            }}
                            className="shrink-0 rounded-lg border border-[color:color-mix(in_srgb,var(--danger-ink)_65%,transparent)] px-4 py-2 text-sm font-semibold text-danger-ink hover:bg-danger-soft transition-colors"
                          >
                            Anular pago
                          </button>
                        )}
                      </div>
                    )}

                    {voided.map(v => (
                      <div key={v.id} className="min-w-0 text-xs text-subtle">
                        <p>
                          <span className="line-through tabular-nums">Pago {formatARS(v.netPaid)}</span>
                          {' · '}
                          {salaryPaymentVoidText(v)}
                        </p>
                        <p>{salaryPaymentRecordedText(v)}</p>
                      </div>
                    ))}
                  </div>

                  {!payment && summary && canPayThisWeek && (
                    <div className="shrink-0 space-y-2 border-t border-line px-4 py-3">
                      <textarea
                        value={notesByEmployee[employee.id] ?? ''}
                        onChange={e => setNotesByEmployee(prev => ({
                          ...prev,
                          [employee.id]: e.target.value.slice(0, 200),
                        }))}
                        maxLength={200}
                        rows={2}
                        placeholder="Nota opcional (ej. llegó tarde 2 veces)…"
                        className="w-full resize-none rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(employee.id)
                          setPayError(null)
                          setPayingId(employee.id)
                        }}
                        className="w-full rounded-lg bg-accent px-3 py-2.5 text-base font-semibold text-accent-fg hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)] transition-colors"
                      >
                        {summary.netToPay > 0
                          ? `Pagar ${formatARS(summary.netToPay)}`
                          : 'Registrar (sin efectivo)'}
                      </button>
                    </div>
                  )}

                  {!payment && isCurrentWeek && !hasShift && (
                    <p className="shrink-0 border-t border-line px-4 py-3 text-sm text-muted">
                      Se necesita un turno abierto para pagar (sale de esta caja).
                    </p>
                  )}
                </section>
              )
            })()}
          </div>
        )}

        <div className="flex shrink-0 items-center gap-3 border-t border-line px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg border border-line px-4 py-2 text-sm text-ink hover:bg-hover transition-colors"
          >
            Cerrar
          </button>
          <p className="min-w-0 flex-1 text-right text-xs text-subtle">
            El pago sale del efectivo de la caja, como un vale.
          </p>
        </div>
      </div>

      {showAllVales && selected && (
        <ModalLayer
          onClose={() => setShowAllVales(false)}
          className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="flex h-[70vh] w-full max-w-xl flex-col rounded-xl border border-line bg-panel">
            <div className="flex shrink-0 items-center gap-2 min-w-0 border-b border-line px-4 py-3">
              <p className="min-w-0 flex-1 truncate text-base font-semibold text-ink" title={selected.employee.name}>
                Vales de {selected.employee.name}
              </p>
              <ModalCloseButton onClick={() => setShowAllVales(false)} />
            </div>
            <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto px-1">
              {selected.vales.map(v => <ValeLineItem key={v.id} vale={v} />)}
            </ul>
            <div className="flex shrink-0 items-baseline justify-between gap-2 border-t border-line px-4 py-3">
              <p className="text-sm text-muted">{selected.vales.length} vales</p>
              <p className="text-lg font-semibold text-ink tabular-nums">
                {formatARS(selected.summary?.totalVales ?? 0)}
              </p>
            </div>
          </div>
        </ModalLayer>
      )}

      {paying && paying.summary && (
        <ModalLayer
          onClose={() => {
            if (saving) return
            setPayingId(null)
            setPayError(null)
          }}
          enabled={!saving}
          className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-line bg-input p-4 space-y-3">
            <div className="flex items-start gap-2 min-w-0">
              <p className="min-w-0 flex-1 text-sm font-medium text-ink truncate" title={paying.employee.name}>
                ¿Pagar a {paying.employee.name}?
              </p>
              <ModalCloseButton
                onClick={() => {
                  setPayingId(null)
                  setPayError(null)
                }}
                disabled={saving}
              />
            </div>
            <p className="text-xs text-muted">
              Sale {formatARS(paying.summary.netToPay)} en efectivo de esta caja.
              Sueldo {formatARS(paying.summary.weeklyWage)} − vales {formatARS(paying.summary.totalVales)}.
            </p>
            {payError && <p className="text-xs text-danger">{payError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPayingId(null)
                  setPayError(null)
                }}
                className="shrink-0 rounded-lg px-3 py-2 text-sm text-muted hover:bg-hover hover:text-ink"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void confirmPay()}
                disabled={saving}
                className="shrink-0 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-fg hover:bg-[color-mix(in_srgb,var(--accent)_86%,black)] disabled:opacity-40"
              >
                {saving ? 'Pagando…' : 'Confirmar'}
              </button>
            </div>
          </div>
        </ModalLayer>
      )}
      {voiding?.payment && (
        <ModalLayer
          onClose={closeVoid}
          enabled={!saving}
          className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-line bg-input p-4 space-y-3">
            <div className="flex items-start gap-2 min-w-0">
              <p className="min-w-0 flex-1 text-sm font-medium text-ink truncate" title={voiding.employee.name}>
                ¿Anular el pago a {voiding.employee.name}?
              </p>
              <ModalCloseButton onClick={closeVoid} disabled={saving} />
            </div>
            <p className="text-xs text-muted">
              {voiding.payment.netPaid > 0
                ? `Vuelven ${formatARS(voiding.payment.netPaid)} a la caja de ese turno y la semana queda pendiente.`
                : 'La semana queda pendiente.'}
            </p>
            <div className="space-y-1">
              <label htmlFor="salary-void-reason" className="text-2xs text-muted">Motivo</label>
              <input
                id="salary-void-reason"
                ref={voidReasonRef}
                type="text"
                value={voidReason}
                onChange={e => {
                  setVoidReason(e.target.value.slice(0, 200))
                  if (voidError) setVoidError(null)
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') void confirmVoid()
                }}
                maxLength={200}
                autoFocus
                placeholder="Ej.: pago de prueba"
                aria-invalid={voidError != null}
                className={`w-full rounded-lg border bg-raised px-3 py-2 text-xs text-ink placeholder:text-subtle focus:outline-none ${
                  voidError ? 'border-danger' : 'border-line focus:border-line-accent'
                }`}
              />
            </div>
            {voidError && <p className="text-xs text-danger">{voidError}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={closeVoid}
                className="shrink-0 rounded-lg px-3 py-2 text-sm text-muted hover:bg-hover hover:text-ink"
              >
                Cancelar
              </button>
              <Button variant="danger" onClick={() => void confirmVoid()} loading={saving}>
                Anular pago
              </Button>
            </div>
          </div>
        </ModalLayer>
      )}
    </ModalLayer>,
    document.body,
  )
}
