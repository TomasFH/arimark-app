/**
 * Ventas del turno abierto, para la pestaña «Ventas» de «Consultar turno».
 *
 * - ShiftSalesTotals: totales en efectivo, digital y vendido (va al pie).
 * - ShiftSalesTable (default): la planilla. Cada venta confirmada se puede
 *   anular, con una ventana que pide confirmación.
 */
import { ItemPriceNote, SaleNotesLine, SalePriceChangedTag, SaleSurchargeLine, saleHasPriceFlag } from '../components/SalePriceInfo'
import { Fragment, useState } from 'react'
import { exceptionalDiscountLabel, surchargeLabel } from '@carniceria/shared'
import type { ShiftSaleRow } from '../types/hw-api'
import { cancelSaleNotice } from '../lib/cancelSaleNotice'
import { formatARS, formatKg } from '../lib/datetime'
import { summarizePaymentMethods, PAYMENT_LABELS } from '../lib/paymentMethod'
import { tallyShiftCollections, ventaCountLabel } from '../lib/shiftSaleTally'
import { Button, CollapseReveal, Modal } from '../components/ui'
import { SaleAmountHitLine, SaleAmountSearchField, useSaleAmountSearch } from '../components/SaleAmountSearch'
import { showAppToast } from '../components/ui/AppToast'

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
}

/** Totales del turno. Null si no hay ventas confirmadas. */
export function ShiftSalesTotals({ sales }: { sales: readonly ShiftSaleRow[] }) {
  const [digitalOpen, setDigitalOpen] = useState(false)
  const tally = tallyShiftCollections([...sales])
  if (!sales.some(s => s.status === 'confirmed')) return null
  return (
      <div className="-mx-5 -my-3 min-w-0 flex-1 bg-raised px-6 py-3">
        <div className="grid grid-cols-3 gap-4">
          <div className="min-w-0">
            <p className="text-xs text-muted">Total en efectivo</p>
            <p className="truncate text-base font-semibold text-success-ink" title={formatARS(tally.cashAmount)}>
              {formatARS(tally.cashAmount)}
            </p>
            {tally.cashSales > 0 && (
              <p className="text-2xs text-muted">{ventaCountLabel(tally.cashSales)}</p>
            )}
          </div>
          <div className="min-w-0">
            {tally.digitalAmount > 0 ? (
              <button
                type="button"
                onClick={() => setDigitalOpen(open => !open)}
                aria-expanded={digitalOpen}
                className="text-left"
              >
                <span className="flex items-center gap-1 text-xs text-muted">
                  Total digital
                  <svg className={`h-3.5 w-3.5 transition-transform ${digitalOpen ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="none" aria-hidden>
                    <path d="M5 8l5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span className="block truncate text-base font-semibold text-ink" title={formatARS(tally.digitalAmount)}>
                  {formatARS(tally.digitalAmount)}
                </span>
                <span className="block text-2xs text-muted">{ventaCountLabel(tally.digitalSales)}</span>
              </button>
            ) : (
              <>
                <p className="text-xs text-muted">Total digital</p>
                <p className="truncate text-base font-semibold text-ink">{formatARS(0)}</p>
              </>
            )}
          </div>
          <div className="min-w-0 text-right">
            <p className="text-xs text-muted">Total vendido</p>
            <p className="truncate text-lg font-bold text-ink" title={formatARS(tally.total)}>
              {formatARS(tally.total)}
            </p>
            <p className="text-2xs text-muted">{ventaCountLabel(tally.saleCount)}</p>
          </div>
        </div>
        <CollapseReveal open={digitalOpen && tally.digitalAmount > 0}>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-2">
            {(['debit', 'wallet', 'credit'] as const).flatMap(method => {
              const slice = tally.byMethod[method]
              if (slice.amount <= 0) return []
              return [(
                <p key={method} className="text-xs text-muted">
                  {PAYMENT_LABELS[method]}{' '}
                  <span className="font-medium tabular-nums text-ink">{formatARS(slice.amount)}</span>
                  <span className="text-subtle"> ({ventaCountLabel(slice.sales)})</span>
                </p>
              )]
            })}
          </div>
        </CollapseReveal>
      </div>
  )
}

interface TableProps {
  sales: ShiftSaleRow[] | null
  error: string | null
  /** Vuelve a traer las ventas después de anular una. */
  onReload: () => void
  /** Se llama al anular una venta para que el POS refresque «en caja» al toque. */
  onCancelled?: () => void
}

export default function ShiftSalesTable({ sales, error, onReload, onCancelled }: TableProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  /** ID de la venta que está esperando confirmación de anulación. */
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null)

  function toggle(id: string) {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const saleToCancel = confirmCancel ? (sales ?? []).find(s => s.id === confirmCancel) ?? null : null
  const search = useSaleAmountSearch(sales ?? [])
  const shownSales = search.active ? search.hits.map(hit => hit.sale) : (sales ?? [])

  return (
    <>
      {error ? (
        <p className="text-danger text-sm">{error}</p>
      ) : !sales ? (
        <p className="text-muted text-sm animate-pulse">Cargando ventas…</p>
      ) : sales.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted">Todavía no hay ventas en este turno.</p>
      ) : (
      <>
      <div className="mb-2">
        <SaleAmountSearchField value={search.text} onChange={search.setText} active={search.active} hits={search.hits} />
      </div>
      <table className="w-full text-sm">
        {/* -top-4: tapa también el margen de arriba de la ventana, así no asoma ninguna fila. */}
        <thead className="sticky -top-4 z-10 bg-hover">
          <tr className="h-6 border-b border-line text-left text-xs text-muted">
            <th className="w-8 pr-2" />
            <th className="pr-3">
              <span className="flex h-6 items-center">Hora</span>
            </th>
            <th className="pr-3">
              <span className="flex h-6 items-center">Ítems</span>
            </th>
            <th className="pr-3">
              <span className="flex h-6 items-center">Medio</span>
            </th>
            <th className="pr-3 text-right">
              <span className="flex h-6 items-center justify-end">Efectivo</span>
            </th>
            <th className="pr-3 text-right">
              <span className="flex h-6 items-center justify-end">Digital</span>
            </th>
            <th className="text-right">
              <span className="flex h-6 items-center justify-end">Total</span>
            </th>
            <th className="w-24 pl-3" />
          </tr>
        </thead>
        <tbody>
          {shownSales.map(s => {
            const hit = search.hitBySale.get(s.id)
            const isCancelled = s.status === 'cancelled'
            const isOpen = expanded.has(s.id)
            const apartLabel = s.discountException
              ? exceptionalDiscountLabel(s.discountPercent ?? 0)
              : (s.surchargeAmount ?? 0) > 0
                ? surchargeLabel(s.surchargePercent ?? 0)
                : null
            const listPrice = s.discountAmount > 0 ? s.total + s.discountAmount : null

            return (
              <Fragment key={s.id}>
                <tr
                  onClick={() => !isCancelled && toggle(s.id)}
                  className={`border-b border-line ${
                    isCancelled
                      ? 'opacity-40 cursor-default'
                      : 'cursor-pointer hover:bg-hover'
                  }`}
                >
                  <td className="py-2 pr-2 text-muted">
                    {isCancelled ? (
                      <span className="text-xs text-danger-ink">✕</span>
                    ) : (
                      isOpen ? '▾' : '▸'
                    )}
                  </td>
                  <td className={`py-2 pr-3 ${isCancelled ? 'line-through text-muted' : 'text-ink'}`}>
                    {formatTime(s.createdAt)}
                  </td>
                  <td className="py-2 pr-3 text-muted">{s.items.length}</td>
                  <td className="py-2 pr-3">
                    {isCancelled ? (
                      <span className="text-xs rounded bg-danger/10 px-1.5 py-0.5 text-danger">Anulada</span>
                    ) : (
                      <>
                        {s.isDebt && (
                          <span className="mr-1.5 inline-flex rounded-md border border-line bg-app px-1.5 py-0.5 text-2xs font-medium text-ink">
                            Fiado
                          </span>
                        )}
                        {!(s.isDebt && s.paymentMethods.length === 0) && (
                          <span className="text-ink">{summarizePaymentMethods(s.paymentMethods)}</span>
                        )}
                        {s.manualEntry && (
                          <span className="ml-2 text-2xs rounded bg-warning-soft px-1.5 py-0.5 text-warning">manual</span>
                        )}
                        {saleHasPriceFlag(s) && <SalePriceChangedTag className="ml-2" />}
                      </>
                    )}
                    {apartLabel && (
                      <span
                        className="ml-2 inline-block max-w-[calc(9.5rem*var(--letter))] truncate align-middle text-2xs text-muted"
                        title={apartLabel}
                      >
                        {apartLabel}
                      </span>
                    )}
                  </td>
                  <td className={`py-2 pr-3 text-right tabular-nums ${isCancelled ? 'text-muted line-through' : 'text-success-ink'}`}>
                    {s.cashAmount > 0 ? formatARS(s.cashAmount) : '—'}
                  </td>
                  <td className={`py-2 pr-3 text-right tabular-nums ${isCancelled ? 'text-muted line-through' : 'text-pay-debit'}`}>
                    {s.digitalAmount > 0 ? formatARS(s.digitalAmount) : '—'}
                  </td>
                  <td className="py-2 text-right">
                    {listPrice != null && (
                      <p className="text-xs font-normal text-subtle line-through tabular-nums whitespace-nowrap">
                        {formatARS(listPrice)}
                      </p>
                    )}
                    <p className={`font-semibold tabular-nums whitespace-nowrap ${isCancelled ? 'text-muted line-through' : 'text-ink'}`}>
                      {formatARS(s.total)}
                    </p>
                  </td>
                  <td className="py-2 pl-3 text-right" onClick={e => e.stopPropagation()}>
                    {!isCancelled && (
                      <button
                        onClick={() => setConfirmCancel(s.id)}
                        className="text-xs text-danger hover:text-danger px-2 py-1 rounded hover:bg-danger/10 transition-colors"
                      >
                        Anular
                      </button>
                    )}
                  </td>
                </tr>
                {hit && (
                  <tr className="border-b border-line">
                    <td />
                    <td colSpan={7} className="pb-2 pr-3">
                      <SaleAmountHitLine hit={hit} />
                    </td>
                  </tr>
                )}
                {isOpen && !isCancelled && (
                  <tr key={`${s.id}-detail`} className="bg-hover">
                    <td></td>
                    <td colSpan={7} className="py-2 pr-3">
                      {(s.tickets?.length ?? 0) > 1 && (
                        <p className="mb-1 text-xs text-muted">({s.tickets!.length} tickets)</p>
                      )}
                      <ul className="space-y-1">
                        {s.items.map((it, idx) => (
                          <li key={idx} className="text-xs text-muted">
                            <div className="flex justify-between">
                              <span>
                                {it.productName}
                                <span className="text-muted">
                                  {' · '}
                                  {it.unit === 'kg' ? formatKg(it.quantity) : `${it.quantity} u`}
                                  {' × '}
                                  {formatARS(it.unitPrice)}
                                </span>
                              </span>
                              <span className="text-ink">{formatARS(it.subtotal)}</span>
                            </div>
                            <ItemPriceNote item={it} />
                          </li>
                        ))}
                      </ul>
                      <SaleSurchargeLine amount={s.surchargeAmount} percent={s.surchargePercent} />
                      {s.notes && <div className="mt-1.5"><SaleNotesLine notes={s.notes} /></div>}
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      </>
      )}

      <CancelSaleDialog
        sale={saleToCancel}
        onClose={() => setConfirmCancel(null)}
        onCancelled={() => {
          setConfirmCancel(null)
          onReload()
          onCancelled?.()
        }}
      />
    </>
  )
}

/**
 * «¿Seguro que querés anular esta venta?». La usa Ventas y, para un fiado,
 * también la pestaña Fiados: es la misma acción, con el mismo aviso.
 * Abierta mientras `sale` no sea null.
 */
export function CancelSaleDialog({ sale, onClose, onCancelled }: {
  sale: ShiftSaleRow | null
  onClose: () => void
  /** Ya anulada: refrescar la lista y la caja. */
  onCancelled: () => void
}) {
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  function close() {
    if (cancelling) return
    setCancelError(null)
    onClose()
  }

  async function confirm() {
    if (!sale) return
    setCancelling(true)
    setCancelError(null)
    const r = await window.hw.cancelSale(sale.id)
    setCancelling(false)
    if (!r.ok) {
      setCancelError(r.error)
      return
    }
    showAppToast('Venta anulada', 'warning')
    onCancelled()
  }

  return (
      <Modal
        open={Boolean(sale)}
        onClose={close}
        closeOnOverlay={!cancelling}
        closeOnEscape={!cancelling}
        size="sm"
        title="¿Seguro que querés anular esta venta?"
        footer={
          <>
            <Button variant="secondary" className="mr-auto" disabled={cancelling} onClick={close}>
              Volver
            </Button>
            {sale?.hasLaterCollection ? null : (
              <Button variant="danger" loading={cancelling} onClick={() => void confirm()}>
                Anular
              </Button>
            )}
          </>
        }
      >
        {sale?.hasLaterCollection ? (
          <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg p-3">
            Este fiado ya tuvo un cobro. Para anularlo, primero anulá el cobro en la pestaña Fiados.
          </p>
        ) : sale ? (
          <p className="text-sm leading-relaxed text-ink break-words">
            {cancelSaleNotice(sale)}
          </p>
        ) : null}
        {cancelError && (
          <p className="mt-3 text-sm text-danger bg-danger/10 border border-danger/30 rounded-lg p-3">{cancelError}</p>
        )}
      </Modal>
  )
}
