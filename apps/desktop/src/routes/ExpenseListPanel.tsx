/**
 * Gastos del turno abierto, para la pestaña «Gastos» de «Consultar turno».
 * Las filas son clicables: al tocar una se expande mostrando el detalle completo.
 * Desde el detalle se puede editar o eliminar el gasto. Editar y corregir una
 * visita abren su ventana al frente.
 */
import { useEffect, useState } from 'react'
import type { ExpenseRow, ProviderDebtRow } from '../types/hw-api'
import { formatARS } from '../lib/datetime'
import ExpenseModal from './ExpenseModal'
import MerchVisitCorrectionModal, { type MerchVisitCorrectionMode } from './MerchVisitCorrectionModal'
import { Button } from '../components/ui'

interface Props {
  /** Lo que ya guardó la caja: se muestra al toque mientras llega lo último. */
  initialExpenses?: ExpenseRow[] | null
  /** Se llama al eliminar o guardar una edición para que el POS refresque “en caja” al toque. */
  onChanged?: () => void
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' })
}

export default function ExpenseListPanel({ initialExpenses = null, onChanged }: Props) {
  const [expenses, setExpenses] = useState<ExpenseRow[] | null>(initialExpenses)
  const [error, setError] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [editingExpense, setEditingExpense] = useState<ExpenseRow | null>(null)
  const [correcting, setCorrecting] = useState<{ intakeId: string; mode: MerchVisitCorrectionMode } | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  // Balance actual por proveedor: undefined = no consultado aún, null = sin historial de deuda
  const [providerStatuses, setProviderStatuses] = useState<Record<string, ProviderDebtRow | null>>({})
  const [refreshing, setRefreshing] = useState(false)

  async function loadExpenses() {
    const r = await window.hw.getShiftExpenses()
    if (!r.ok) { setError(r.error); return }
    setExpenses(r.data)
    // Consultar balance actual de proveedores con deuda pendiente
    const withDebt = r.data.filter(e => e.newDebtAmount && e.newDebtAmount > 0 && e.providerId)
    const uniqueProviderIds = [...new Set(withDebt.map(e => e.providerId!))]
    if (uniqueProviderIds.length === 0) return
    const results: Record<string, ProviderDebtRow | null> = {}
    await Promise.all(uniqueProviderIds.map(async pid => {
      const dr = await window.hw.getProviderDebt({ providerId: pid })
      results[pid] = dr.ok ? (dr.data ?? null) : null
    }))
    setProviderStatuses(results)
  }

  async function handleRefresh() {
    setRefreshing(true)
    await loadExpenses()
    setRefreshing(false)
  }

  useEffect(() => { void loadExpenses() }, [])

  const total = (expenses ?? []).reduce((acc, e) => acc + e.amount, 0)

  function toggleExpand(id: string) {
    setExpandedId(prev => prev === id ? null : id)
  }

  async function handleDelete(id: string) {
    setDeleting(true)
    const r = await window.hw.deleteExpense(id)
    setDeleting(false)
    if (!r.ok) { setError(r.error); return }
    setConfirmDeleteId(null)
    setExpandedId(null)
    void loadExpenses()
    onChanged?.()
  }

  return (
    <div>
          {error ? (
            <p className="text-danger text-sm">{error}</p>
          ) : !expenses ? (
            <p className="text-muted text-sm animate-pulse">Cargando…</p>
          ) : expenses.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">No hay gastos registrados en este turno.</p>
          ) : (
            <>
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-xs text-muted">Tocá un gasto para ver el detalle.</p>
              <div className="flex shrink-0 items-center gap-2">
                <p className="text-sm text-ink">
                  <span className="text-muted">Total </span>
                  <span className="font-bold tabular-nums">{formatARS(total)}</span>
                </p>
                <Button size="sm" variant="ghost" onClick={() => void handleRefresh()} disabled={refreshing} title="Actualizar estado de deudas" aria-label="Actualizar estado de deudas">
                  {refreshing ? '…' : '↻'}
                </Button>
              </div>
            </div>
            <ul className="-mx-5 divide-y divide-line border-y border-line">
              {expenses.map(e => {
                const isExpanded = expandedId === e.id
                const label = e.provider ?? e.concept ?? '—'
                const voided = e.visit?.voided === true
                const hasDebtDetail = !voided && (e.newDebtAmount || e.paysOldDebt)
                // amount ya incluye paysOldDebt. La visita es lo que no fue deuda vieja.
                // Lo entregado de más al corregir sale de la caja pero no es mercadería.
                const overpaid = e.visit?.overpaidAmount ?? 0
                const paidThisVisit = Math.max(0, e.amount - (e.paysOldDebt ?? 0) - overpaid)
                const totalVisit = e.visit
                  ? e.visit.paidAmount + e.visit.debtAmount
                  : e.newDebtAmount
                    ? paidThisVisit + e.newDebtAmount
                    : (e.paysOldDebt && paidThisVisit > 0 ? paidThisVisit : null)
                const rowText = voided ? 'text-muted line-through' : 'text-ink'

                // Estado actual de la deuda (puede haber sido saldada después de este turno)
                const debtStatus = e.providerId ? providerStatuses[e.providerId] : undefined
                const currentBalance = debtStatus?.balance
                const debtWasPaid = e.newDebtAmount && e.newDebtAmount > 0
                  && currentBalance !== undefined && currentBalance !== null
                  && currentBalance <= 0
                const paidByLabel = debtStatus?.lastPaymentBy
                  ? debtStatus.lastPaymentStoreName
                    ? `${debtStatus.lastPaymentBy} (${debtStatus.lastPaymentStoreName})`
                    : debtStatus.lastPaymentBy
                  : null

                return (
                  <li key={e.id}>
                    {/* Fila principal — siempre visible */}
                    <button
                      onClick={() => toggleExpand(e.id)}
                      className={`w-full text-left px-5 py-3 flex items-center gap-3 transition-colors ${
                        isExpanded ? 'bg-hover' : 'hover:bg-hover'
                      }`}
                    >
                      {/* Chevron */}
                      <span className={`shrink-0 text-muted text-xs transition-transform ${isExpanded ? 'rotate-90' : ''}`}>
                        ▶
                      </span>

                      {/* Hora */}
                      <span className="shrink-0 text-xs text-muted w-10">{formatTime(e.createdAt)}</span>

                      {/* Proveedor / concepto */}
                      <div className="flex-1 min-w-0">
                        <p className={`truncate text-sm font-medium ${rowText}`} title={label}>{label}</p>
                        {e.provider && e.concept && (
                          <p className={`truncate text-xs text-muted ${voided ? 'line-through' : ''}`} title={e.concept}>{e.concept}</p>
                        )}
                      </div>

                      {/* Indicador deuda — verde si ya fue saldada, ámbar si sigue pendiente */}
                      {hasDebtDetail && (
                        debtWasPaid ? (
                          <span className="shrink-0 text-[10px] text-success bg-success/10 border border-success/30 rounded px-1.5 py-0.5">
                            pagada
                          </span>
                        ) : (
                          <span className="shrink-0 text-[10px] text-amber-400 bg-amber-950/50 border border-amber-800/40 rounded px-1.5 py-0.5">
                            deuda
                          </span>
                        )
                      )}

                      {voided && (
                        <span className="shrink-0 text-[10px] text-muted bg-hover border border-line rounded px-1.5 py-0.5">
                          anulada
                        </span>
                      )}

                      {/* Monto */}
                      <span className={`shrink-0 text-sm font-semibold ${rowText}`}>{formatARS(e.amount)}</span>
                    </button>

                    {/* Panel de detalle — se expande al hacer clic */}
                    {isExpanded && (
                      <div className="bg-hover border-t border-line px-5 py-4 space-y-3 text-sm">

                        {/* Proveedor y concepto */}
                        {e.provider && (
                          <DetailRow label="Proveedor" value={e.provider} />
                        )}
                        {e.concept && (
                          <DetailRow label="Concepto" value={e.concept} />
                        )}

                        {/* Montos */}
                        <div className="rounded-xl overflow-hidden border border-line">
                          {totalVisit !== null && (
                            <div className="flex justify-between px-3 py-2 bg-hover border-b border-line">
                              <span className="text-muted text-xs">Total de la visita</span>
                              <span className="text-ink font-semibold">{formatARS(totalVisit)}</span>
                            </div>
                          )}
                          <div className={`flex justify-between px-3 py-2 ${totalVisit !== null ? '' : 'bg-hover'}`}>
                            <span className="text-muted text-xs">
                              {totalVisit !== null ? 'Pagado en esta visita' : 'Monto pagado'}
                            </span>
                            <span className="text-ink font-semibold">
                              {formatARS(totalVisit !== null ? paidThisVisit : e.amount)}
                            </span>
                          </div>
                          {overpaid > 0 && (
                            <div className="flex justify-between px-3 py-2 border-t border-line">
                              <span className="text-muted text-xs">Entregado de más (queda a favor)</span>
                              <span className="text-success font-semibold">{formatARS(overpaid)}</span>
                            </div>
                          )}
                          {e.newDebtAmount && (
                            debtWasPaid ? (
                              // La deuda fue generada pero luego saldada
                              <div className="px-3 py-2 border-t border-success/30 bg-success/10 space-y-0.5">
                                <div className="flex justify-between">
                                  <span className="text-success text-xs">Deuda generada (ya saldada ✓)</span>
                                  <span className="text-success font-semibold">{formatARS(e.newDebtAmount)}</span>
                                </div>
                                {paidByLabel && (
                                  <p className="text-[11px] text-success">Pagada por {paidByLabel}</p>
                                )}
                              </div>
                            ) : (
                              <div className="flex justify-between px-3 py-2 border-t border-amber-800/30 bg-amber-950/20">
                                <span className="text-amber-400 text-xs">Deuda generada</span>
                                <span className="text-amber-300 font-semibold">{formatARS(e.newDebtAmount)}</span>
                              </div>
                            )
                          )}
                          {e.paysOldDebt && (
                            <div className="flex justify-between px-3 py-2 border-t border-success/30 bg-success/10">
                              <span className="text-success text-xs">Deuda anterior pagada</span>
                              <span className="text-success font-semibold">{formatARS(e.paysOldDebt)}</span>
                            </div>
                          )}
                        </div>

                        {/* Notas */}
                        {e.notes && (
                          <DetailRow label="Notas" value={e.notes} />
                        )}

                        {/* Botones de acción. Una visita se corrige o anula desde «Corregir visita». */}
                        {!e.visit && (
                        <div className="flex gap-2 pt-2 border-t border-line">
                          <button
                            onClick={() => setEditingExpense(e)}
                            className="flex-1 py-1.5 rounded-lg border border-line bg-raised hover:bg-hover text-xs text-ink transition-colors"
                          >
                            Editar
                          </button>
                          {confirmDeleteId === e.id ? (
                            <div className="flex-1 flex gap-1">
                              <button
                                onClick={() => setConfirmDeleteId(null)}
                                className="flex-1 py-1.5 rounded-lg border border-line bg-raised hover:bg-hover text-xs text-muted transition-colors"
                              >
                                Cancelar
                              </button>
                              <button
                                onClick={() => void handleDelete(e.id)}
                                disabled={deleting}
                                className="flex-1 py-1.5 rounded-lg bg-red-700 hover:bg-red-600 text-xs text-ink font-semibold transition-colors disabled:opacity-40"
                              >
                                {deleting ? '…' : 'Confirmar'}
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteId(e.id)}
                              className="flex-1 py-1.5 rounded-lg bg-red-950/60 hover:bg-red-900/60 border border-danger/30/40 text-xs text-danger transition-colors"
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                        )}
                        {e.visit && !e.visit.voided && (
                          <div className="flex gap-2 pt-2 border-t border-line">
                            <button
                              onClick={() => setCorrecting({ intakeId: e.visit!.intakeId, mode: 'correct' })}
                              className="flex-1 py-1.5 rounded-lg border border-line bg-raised hover:bg-hover text-xs text-ink transition-colors"
                            >
                              Corregir visita
                            </button>
                            <button
                              onClick={() => setCorrecting({ intakeId: e.visit!.intakeId, mode: 'void' })}
                              className="flex-1 py-1.5 rounded-lg bg-red-950/60 hover:bg-red-900/60 border border-danger/30 text-xs text-danger transition-colors"
                            >
                              Anular visita
                            </button>
                          </div>
                        )}
                        {e.visit && (
                          <p className="text-xs text-muted">
                            {e.visit.voided
                              ? 'Visita anulada. Queda el pago de deuda anterior, si lo hubo.'
                              : 'No se puede eliminar. Este gasto es de una visita: para sacarla, anulá la visita.'}
                          </p>
                        )}

                        {/* Metadatos */}
                        <div className="flex items-center justify-between text-xs text-muted pt-1">
                          <span>Registrado por <span className="text-muted">{e.createdBy}</span></span>
                          <span>{formatDate(e.createdAt)} {formatTime(e.createdAt)}</span>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            </>
          )}

      {editingExpense && (
        <ExpenseModal
          editingExpense={editingExpense}
          onRegistered={() => { setEditingExpense(null); void loadExpenses(); onChanged?.() }}
          onCancel={() => setEditingExpense(null)}
        />
      )}
      {correcting && (
        <MerchVisitCorrectionModal
          intakeId={correcting.intakeId}
          mode={correcting.mode}
          onClose={() => setCorrecting(null)}
          onDone={() => { setCorrecting(null); void loadExpenses(); onChanged?.() }}
        />
      )}
    </div>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2 min-w-0">
      <span className="shrink-0 text-xs text-muted w-24">{label}</span>
      <span className="flex-1 min-w-0 text-xs text-ink break-words">{value}</span>
    </div>
  )
}
