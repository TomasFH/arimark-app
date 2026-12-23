/**
 * «Consultar turno»: todo lo que pasó en el turno abierto, por pestañas, en el
 * mismo orden que el Historial. Arranca en Ventas.
 *
 * - Ventas y Gastos se pueden corregir desde acá (anular venta, editar o
 *   borrar gasto, corregir visita).
 * - Aportes y Efectivo por digital: la misma lista de «en caja» y «en sobre».
 * - Fiados: cada fiado y cada cobro se puede anular (el fiado, con la misma
 *   ventana de Ventas, porque es anular esa venta).
 * - Señas, Vales y Entregas parciales: solo se ven. Salen del mismo
 *   detalle que usa el Historial (una sola consulta a la base local).
 *
 * Las pestañas vacías se muestran igual, con su (0). El número cuenta solo lo
 * que vale: lo anulado se ve tachado, pero no cuenta ni suma.
 *
 * Los datos vienen de lo que la caja ya guardó (`shiftConsultCache`): la
 * ventana abre con todo listo y por detrás pide lo último. Solo base local.
 */
import { useMemo, useState, type ReactNode } from 'react'
import { isSobreAparte } from '@carniceria/shared'
import { Modal, ModalCloseButton } from '../components/ui'
import ShiftInjectList from '../components/ShiftInjectList'
import { MovementHeader } from '../components/MovementRow'
import { DebtBlocks, DepositList, PartialDeliveryList, ValeList } from '../components/ShiftDetailLists'
import { buildInjectChains } from '../lib/injectChains'
import { buildDebtBlocks, debtBlocksCount, type DebtBlockRow } from '../lib/shiftDebtBlocks'
import DebtPaymentVoidModal from '../components/DebtPaymentVoidModal'
import { refreshShiftConsult, useShiftConsult } from '../lib/shiftConsultCache'
import ShiftSalesTable, { CancelSaleDialog, ShiftSalesTotals } from './ShiftSalesPanel'
import ExpenseListPanel, { isLiveExpense } from './ExpenseListPanel'
import type { HistoryShiftDetail } from '../types/hw-api'

export type ShiftConsultTab =
  | 'sales' | 'expenses' | 'injects' | 'sobre' | 'debts' | 'deposits' | 'vales' | 'partials'

interface Props {
  shiftId: string
  onClose: () => void
  /** Algo cambió la plata del turno (venta anulada, gasto, ingreso): refrescar «en caja». */
  onChanged: () => void
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted">{children}</p>
}

export default function ShiftConsultModal({ shiftId, onClose, onChanged }: Props) {
  const [tab, setTab] = useState<ShiftConsultTab>('sales')
  const { sales, salesError, detail, detailError, injects, expenses } = useShiftConsult(shiftId)

  const [voidingPayment, setVoidingPayment] = useState<DebtBlockRow | null>(null)
  const [cancelSaleId, setCancelSaleId] = useState<string | null>(null)

  const reload = () => { void refreshShiftConsult(shiftId) }

  function changed() {
    reload()
    onChanged()
  }

  const injectCount = useMemo(() => {
    if (!injects) return { caja: null, sobre: null }
    const caja = injects.filter(r => !isSobreAparte(r.injectReason))
    const sobre = injects.filter(r => isSobreAparte(r.injectReason))
    const live = (rows: typeof injects) => buildInjectChains(rows).filter(chain => !chain.current.voidedAt).length
    return { caja: live(caja), sobre: live(sobre) }
  }, [injects])

  const confirmedSales = (sales ?? []).filter(s => s.status === 'confirmed').length
  const debts = detail?.debts ?? []
  const debtCount = useMemo(() => debtBlocksCount(buildDebtBlocks(debts, sales ?? [])), [debts, sales])
  const saleToCancel = cancelSaleId ? (sales ?? []).find(s => s.id === cancelSaleId) ?? null : null
  const deposits = detail?.deposits ?? []
  const vales = detail?.vales ?? []
  const partials = detail?.shift.partialDeliveries ?? []
  const expenseCount = (detail?.expenses ?? []).filter(e => e.kind !== 'inject' && !e.voidedAt).length

  const tabs: Array<{ key: ShiftConsultTab; label: string; count: number | null }> = [
    { key: 'sales', label: 'Ventas', count: sales ? confirmedSales : null },
    { key: 'expenses', label: 'Gastos', count: expenses ? expenses.filter(isLiveExpense).length : detail ? expenseCount : null },
    { key: 'injects', label: 'Aportes', count: injectCount.caja },
    { key: 'sobre', label: 'Efectivo por digital', count: injectCount.sobre },
    { key: 'debts', label: 'Fiados', count: detail ? debtCount : null },
    { key: 'deposits', label: 'Señas', count: detail ? deposits.filter(d => !d.refundedAt).length : null },
    { key: 'vales', label: 'Vales', count: detail ? vales.filter(v => !v.cancelledAt).length : null },
    { key: 'partials', label: 'Entregas parciales', count: detail ? partials.filter(d => !d.voidedAt).length : null },
  ]

  const detailBody = (render: (d: HistoryShiftDetail) => ReactNode) =>
    detailError ? <p className="text-sm text-danger">{detailError}</p>
      : !detail ? <p className="animate-pulse text-sm text-muted">Cargando…</p>
        : render(detail)

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      frame="workspace"
      title="Consultar turno"
      header={
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-base font-semibold text-ink">Consultar turno</h2>
            <ModalCloseButton onClick={onClose} />
          </div>
          <div role="tablist" aria-label="Qué ver del turno" className="-mb-3.5 flex gap-1 overflow-x-auto">
            {tabs.map(t => {
              const active = tab === t.key
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.key)}
                  className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                    active ? 'border-b-accent text-ink' : 'border-transparent text-muted hover:text-ink'
                  }`}
                >
                  {t.label}
                  <span className={active ? 'text-muted' : 'text-subtle'}> ({t.count ?? '…'})</span>
                </button>
              )
            })}
          </div>
        </div>
      }
      footer={tab === 'sales' && sales ? <ShiftSalesTotals sales={sales} /> : null}
    >
      <div role="tabpanel">
        {tab === 'sales' && (
          <ShiftSalesTable
            sales={sales}
            error={salesError}
            onReload={reload}
            onCancelled={changed}
          />
        )}
        {tab === 'expenses' && <ExpenseListPanel initialExpenses={expenses} onChanged={changed} />}
        {tab === 'injects' && (
          <ShiftInjectList
            kind="caja"
            rows={injects}
            renderHeader={total => <MovementHeader hint="Tocá un aporte para ver el detalle." total={total} />}
            onChanged={changed}
            empty={<Empty>Sin aportes en este turno.</Empty>}
          />
        )}
        {tab === 'sobre' && (
          <ShiftInjectList
            kind="sobre"
            rows={injects}
            renderHeader={total => <MovementHeader hint="Tocá un movimiento para ver el detalle." total={total} />}
            onChanged={changed}
            empty={<Empty>Sin efectivo por digital en este turno.</Empty>}
          />
        )}
        {tab === 'debts' && detailBody(d => (
          <DebtBlocks
            debts={d.debts}
            sales={sales ?? []}
            actions={{
              onVoidPayment: row => setVoidingPayment(row),
              onCancelFiado: row => setCancelSaleId(row.saleId),
            }}
          />
        ))}
        {tab === 'deposits' && detailBody(d => <DepositList deposits={d.deposits} />)}
        {tab === 'vales' && detailBody(d => <ValeList vales={d.vales ?? []} />)}
        {tab === 'partials' && detailBody(d => <PartialDeliveryList deliveries={d.shift.partialDeliveries ?? []} />)}
      </div>
      {voidingPayment && (
        <DebtPaymentVoidModal
          payment={voidingPayment}
          onClose={() => setVoidingPayment(null)}
          onDone={() => { setVoidingPayment(null); changed() }}
        />
      )}
      <CancelSaleDialog
        sale={saleToCancel}
        onClose={() => setCancelSaleId(null)}
        onCancelled={() => { setCancelSaleId(null); changed() }}
      />
    </Modal>
  )
}
