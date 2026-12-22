/**
 * Aviso antes de aplicar un descuento a mano en cobro dividido: cómo quedaría
 * el cobro con y sin descuento, y cuánta plata de menos se cobra. Solo muestra.
 */
import { useEffect } from 'react'
import { formatARS } from '../lib/datetime'
import ConfirmActionModal from './ConfirmActionModal'

interface Props {
  percent: number
  /** Efectivo ya cargado. Con 0 se muestran solo los totales. */
  cash: number
  dueWithout: number
  dueWith: number
  /** El menor efectivo con el que el descuento sale solo, si se puede alcanzar. */
  automatic: { cash: number; due: number } | null
  onApply: () => void
  onClose: () => void
}

export default function SplitDiscountWarning({ percent, cash, dueWithout, dueWith, automatic, onApply, onClose }: Props) {
  // Mientras está abierto, Enter (el del lector también) y las teclas F no llegan al cobro de atrás.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const enter = event.key === 'Enter'
        && !(event.target instanceof Element && event.target.closest('button') != null)
      if (!enter && !/^F\d+$/.test(event.key)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const cashIn = (due: number) => Math.min(cash, due)
  const rows = [
    ...(cash > 0
      ? [
          { label: 'Efectivo', without: cashIn(dueWithout), with: cashIn(dueWith) },
          { label: 'Digital', without: dueWithout - cashIn(dueWithout), with: dueWith - cashIn(dueWith) },
        ]
      : []),
    { label: 'Total', without: dueWithout, with: dueWith },
  ]

  return (
    <ConfirmActionModal
      title={`${percent}% sobre toda la venta`}
      confirmLabel="Aplicar igual"
      cancelLabel="No aplicar"
      className="letter-scale !max-w-[calc(26rem*var(--letter))]"
      onConfirm={onApply}
      onClose={onClose}
    >
      <table className="w-full text-sm tabular-nums text-ink">
        <thead>
          <tr className="text-xs text-muted">
            <td />
            <th scope="col" className="pb-1 text-right font-medium">Sin descuento</th>
            <th scope="col" className="pb-1 text-right font-medium">Con descuento</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.label} className="last:border-t last:border-line last:font-semibold">
              <th scope="row" className="py-1.5 text-left [font-weight:inherit]">{row.label}</th>
              <td className="whitespace-nowrap py-1.5 pl-3 text-right">{formatARS(row.without)}</td>
              <td className="whitespace-nowrap py-1.5 pl-3 text-right">{formatARS(row.with)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="rounded-xl bg-danger-soft px-3 py-2.5 text-center text-lg font-semibold text-danger-ink short:py-1.5">
        Se cobran {formatARS(dueWithout - dueWith)} menos
      </p>
      {automatic && (
        <p>
          Con <strong className="font-semibold text-ink">{formatARS(automatic.cash)}</strong> en efectivo, el descuento sale solo: total {formatARS(automatic.due)}.
        </p>
      )}
    </ConfirmActionModal>
  )
}
