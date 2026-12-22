/**
 * El porqué de los números del descuento en cobro dividido, para quien quiera
 * entenderlo. Usa los mismos nombres que la pregunta y la cuenta de esta venta.
 */
import type { CashDiscountQuote, CashDiscountRule } from '@carniceria/shared'
import { formatARS } from '../lib/datetime'
import { Button, Modal, cx } from './ui'

export interface SplitDiscountCase {
  rule: CashDiscountRule
  itemTotal: number
  deposit: number
  /** Parte de la seña que se pagó con un medio digital. */
  depositDigital: number
  /** Efectivo ya cargado. */
  cash: number
  plain: CashDiscountQuote
  manual: CashDiscountQuote
  /** El menor efectivo con el que el descuento sale solo, si se puede alcanzar. */
  automatic: { cash: number; quote: CashDiscountQuote } | null
  /** Destildaron el descuento automático en este cobro. */
  automaticOff: boolean
}

/** Desde cuánto efectivo hay descuento, y cuánto falta o por qué esta venta no llega. */
function cashRuleText({ rule, itemTotal, deposit, depositDigital, cash, automatic, automaticOff }: SplitDiscountCase): string {
  const base = 'El descuento es para quien paga en efectivo'
  if (automatic) {
    const now = cash > 0
      ? `Faltan ${formatARS(automatic.cash - cash)}.`
      : 'Todavía no hay efectivo cargado.'
    return `${base}, desde ${formatARS(automatic.cash)}${deposit > depositDigital ? ' más la seña' : ''}. ${now}`
  }
  const from = rule.minAmount > 0 ? `${base}, en compras desde ${formatARS(rule.minAmount)}.` : `${base}.`
  if (itemTotal < rule.minAmount) return `${from} Esta es de ${formatARS(itemTotal)}: no llega.`
  if (itemTotal - depositDigital < rule.minAmount) return `${from} Sin la seña digital quedan ${formatARS(itemTotal - depositDigital)}: no llega.`
  if (automaticOff) return `${from} En este cobro está destildado.`
  return from
}

export default function SplitDiscountExplanation({ onClose, ...sale }: SplitDiscountCase & { onClose: () => void }) {
  const { itemTotal, deposit, depositDigital, cash, plain, manual, automatic } = sale
  const columns = [
    { label: 'Sin descuento', quote: plain, cash },
    { label: 'Con descuento', quote: manual, cash },
    ...(automatic ? [{ label: `${formatARS(automatic.cash)} en efectivo`, quote: automatic.quote, cash: automatic.cash }] : []),
  ]
  type Column = (typeof columns)[number]
  const cashIn = (column: Column) => Math.min(column.cash, column.quote.amountDue)
  const minus = (amount: number) => (amount > 0 ? `−${formatARS(amount)}` : '—')
  const rows: { label: string; value: (column: Column) => string; total?: boolean }[] = [
    { label: 'Compra', value: () => formatARS(itemTotal) },
    { label: 'Descuento', value: column => minus(column.quote.discountAmount) },
    ...(deposit > 0 ? [{ label: 'Seña', value: () => minus(deposit) }] : []),
    { label: 'A cobrar', value: column => formatARS(column.quote.amountDue), total: true },
    ...(cash > 0
      ? [
          { label: 'Efectivo', value: (column: Column) => formatARS(cashIn(column)) },
          { label: 'Digital', value: (column: Column) => formatARS(column.quote.amountDue - cashIn(column)) },
        ]
      : []),
  ]

  return (
    <Modal
      open
      onClose={onClose}
      title="¿Por qué cambia el precio?"
      className="letter-scale !max-w-[calc(38rem*var(--letter))]"
      footer={<Button variant="secondary" onClick={onClose}>Volver</Button>}
    >
      <div className="space-y-1.5 text-sm text-muted short:space-y-0">
        <p>{cashRuleText(sale)}</p>
        <p>
          <strong className="font-semibold text-ink">Con descuento:</strong> {manual.discountPercent}% de toda la venta, también lo digital.
        </p>
        {automatic && (
          <p>
            <strong className="font-semibold text-ink">{formatARS(automatic.cash)} en efectivo{deposit > depositDigital && ' más la seña'}</strong> pagan {formatARS(automatic.quote.discountBase)} de la compra.
          </p>
        )}
      </div>
      <table className="mt-4 w-full text-sm tabular-nums text-ink short:mt-1">
        <thead>
          <tr className="text-xs text-muted">
            <td />
            {columns.map(column => (
              <th key={column.label} scope="col" className="pb-1 pl-3 text-right font-medium">{column.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.label} className={cx(row.total ? 'border-y border-line font-semibold' : 'font-normal')}>
              <th scope="row" className="py-1.5 text-left [font-weight:inherit] short:py-0">{row.label}</th>
              {columns.map(column => (
                <td key={column.label} className="whitespace-nowrap py-1.5 pl-3 text-right short:py-0">{row.value(column)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}
