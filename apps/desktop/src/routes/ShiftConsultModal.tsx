/**
 * «Consultar turno»: todo lo que pasó en el turno abierto, por pestañas, en el
 * mismo orden que el Historial. Arranca en Ventas.
 *
 * - Ventas y Gastos se pueden corregir desde acá (anular venta, editar o
 *   borrar gasto, corregir visita).
 * - Ingresos y Efectivo por digital: la misma lista de «en caja» y «en sobre».
 * - Fiados, Señas, Vales y Entregas parciales: solo se ven. Salen del mismo
 *   detalle que usa el Historial (una sola consulta a la base local).
 *
 * Las pestañas vacías se muestran igual, con su (0).
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { isSobreAparte } from '@carniceria/shared'
import { Modal, ModalCloseButton } from '../components/ui'
import ShiftInjectList from '../components/ShiftInjectList'
import { DebtBlocks, DepositList, PartialDeliveryList, ValeList } from '../components/ShiftDetailLists'
import { buildInjectChains } from '../lib/injectChains'
import ShiftSalesTable, { ShiftSalesTotals, useShiftSales } from './ShiftSalesPanel'
import ExpenseListPanel from './ExpenseListPanel'
import type { HistoryShiftDetail, ShiftInjectRow } from '../types/hw-api'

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
  const { sales, error: salesError, reload: reloadSales } = useShiftSales()
  const [detail, setDetail] = useState<HistoryShiftDetail | null>(null)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [injects, setInjects] = useState<ShiftInjectRow[]>([])

  const reloadDetail = useCallback(() => {
    void window.hw.getHistoryShiftDetail({ shiftId }).then(r => {
      if (r.ok) { setDetail(r.data); setDetailError(null) } else setDetailError(r.error)
    })
  }, [shiftId])

  const reloadInjects = useCallback(() => {
    void window.hw.listShiftInjects().then(r => { if (r.ok) setInjects(r.data) })
  }, [])

  useEffect(() => { reloadDetail(); reloadInjects() }, [reloadDetail, reloadInjects])

  function changed() {
    reloadDetail()
    reloadInjects()
    onChanged()
  }

  const injectCount = useMemo(() => {
    const caja = injects.filter(r => !isSobreAparte(r.injectReason))
    const sobre = injects.filter(r => isSobreAparte(r.injectReason))
    return { caja: buildInjectChains(caja).length, sobre: buildInjectChains(sobre).length }
  }, [injects])

  const confirmedSales = (sales ?? []).filter(s => s.status === 'confirmed').length
  const debts = detail?.debts ?? []
  const deposits = detail?.deposits ?? []
  const vales = detail?.vales ?? []
  const partials = detail?.shift.partialDeliveries ?? []
  const expenseCount = (detail?.expenses ?? []).filter(e => e.kind !== 'inject').length

  const tabs: Array<{ key: ShiftConsultTab; label: string; count: number | null }> = [
    { key: 'sales', label: 'Ventas', count: sales ? confirmedSales : null },
    { key: 'expenses', label: 'Gastos', count: detail ? expenseCount : null },
    { key: 'injects', label: 'Ingresos', count: injectCount.caja },
    { key: 'sobre', label: 'Efectivo por digital', count: injectCount.sobre },
    { key: 'debts', label: 'Fiados', count: detail ? debts.length : null },
    { key: 'deposits', label: 'Señas', count: detail ? deposits.length : null },
    { key: 'vales', label: 'Vales', count: detail ? vales.length : null },
    { key: 'partials', label: 'Entregas parciales', count: detail ? partials.length : null },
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
            onReload={reloadSales}
            onCancelled={changed}
          />
        )}
        {tab === 'expenses' && <ExpenseListPanel onChanged={changed} />}
        {tab === 'injects' && (
          <ShiftInjectList
            kind="caja"
            onChanged={changed}
            empty={<Empty>Sin ingresos de efectivo en este turno.</Empty>}
          />
        )}
        {tab === 'sobre' && (
          <ShiftInjectList
            kind="sobre"
            onChanged={changed}
            empty={<Empty>Sin efectivo por digital en este turno.</Empty>}
          />
        )}
        {tab === 'debts' && detailBody(d => <DebtBlocks debts={d.debts} />)}
        {tab === 'deposits' && detailBody(d => <DepositList deposits={d.deposits} />)}
        {tab === 'vales' && detailBody(d => <ValeList vales={d.vales ?? []} />)}
        {tab === 'partials' && detailBody(d => <PartialDeliveryList deliveries={d.shift.partialDeliveries ?? []} />)}
      </div>
    </Modal>
  )
}
