/** Cómo se llega al total cuando el descuento es solo por la parte en efectivo. */
import { formatARS } from '../lib/datetime'
import type { SplitCashBreakdown } from '../lib/splitCashDiscount'
import { useBlockPaymentKeys } from '../lib/useBlockPaymentKeys'
import { Button, Modal } from './ui'

export const CASH_DISCOUNT_HELP = '¿Cómo se calcula el descuento?'

export default function CashDiscountExplanation({ breakdown, onClose }: { breakdown: SplitCashBreakdown; onClose: () => void }) {
  useBlockPaymentKeys()
  const { percent, cashPays, cashCovers, digital, deposit, depositCash, depositDigital, itemTotal, total, due } = breakdown
  const cashLabel = depositCash <= 0 ? 'En efectivo' : cashPays > depositCash ? 'En efectivo, con la seña' : 'Seña en efectivo'
  const rows = [
    { label: `${cashLabel} (${percent}% menos)`, covers: cashCovers, pays: cashPays },
    ...digital.map(row => ({ label: `En ${row.label} (sin descuento)`, covers: row.amount, pays: row.amount })),
    ...(depositDigital > 0 ? [{ label: 'Seña digital (sin descuento)', covers: depositDigital, pays: depositDigital }] : []),
  ]
  return (
    <Modal
      open
      onClose={onClose}
      title={CASH_DISCOUNT_HELP}
      className="letter-scale !max-w-[calc(33rem*var(--letter))]"
      footer={<Button variant="secondary" onClick={onClose}>Volver</Button>}
    >
      <p className="text-sm text-ink">
        {digital.length > 0 || depositDigital > 0
          ? 'El descuento es solo por la parte en efectivo, no por toda la compra. Lo digital se paga completo.'
          : 'Se paga todo en efectivo: el descuento es por toda la compra.'}
      </p>
      <table className="mt-4 w-full text-sm tabular-nums text-ink short:mt-2">
        <thead>
          <tr className="text-xs text-muted">
            <td />
            <th scope="col" className="pb-1 pl-3 text-right font-medium">De la compra</th>
            <th scope="col" className="pb-1 pl-3 text-right font-medium">Paga</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.label}>
              <th scope="row" className="py-1.5 short:py-0.5 text-left font-normal">{row.label}</th>
              <td className="whitespace-nowrap py-1.5 short:py-0.5 pl-3 text-right">{formatARS(row.covers)}</td>
              <td className="whitespace-nowrap py-1.5 short:py-0.5 pl-3 text-right">{formatARS(row.pays)}</td>
            </tr>
          ))}
          <tr className="border-t border-line font-semibold">
            <th scope="row" className="py-1.5 short:py-0.5 text-left">Total</th>
            <td className="whitespace-nowrap py-1.5 short:py-0.5 pl-3 text-right">{formatARS(itemTotal)}</td>
            <td className="whitespace-nowrap py-1.5 short:py-0.5 pl-3 text-right">{formatARS(total)}</td>
          </tr>
          {deposit > 0 && (
            <>
              <tr>
                <th scope="row" className="py-1.5 short:py-0.5 text-left font-normal">Seña ya pagada</th>
                <td />
                <td className="whitespace-nowrap py-1.5 short:py-0.5 pl-3 text-right">−{formatARS(deposit)}</td>
              </tr>
              <tr className="border-t border-line font-semibold">
                <th scope="row" className="py-1.5 short:py-0.5 text-left">A cobrar</th>
                <td />
                <td className="whitespace-nowrap py-1.5 short:py-0.5 pl-3 text-right">{formatARS(due)}</td>
              </tr>
            </>
          )}
        </tbody>
      </table>
    </Modal>
  )
}
