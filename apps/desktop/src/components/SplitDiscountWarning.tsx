/**
 * Pregunta antes de aplicar un descuento a mano en cobro dividido. Se entiende
 * con apuro: dos botones con lo que se va a cobrar, y cuánto efectivo falta.
 */
import { useState } from 'react'
import { formatARS } from '../lib/datetime'
import { useBlockPaymentKeys } from '../lib/useBlockPaymentKeys'
import HelpButton from './HelpButton'
import SplitDiscountExplanation, { type SplitDiscountCase } from './SplitDiscountExplanation'
import { Modal, ModalCloseButton, cx } from './ui'

interface Props extends SplitDiscountCase {
  onApply: () => void
  onClose: () => void
}

const choiceClass =
  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-5 text-center transition-colors short:py-3'

export default function SplitDiscountWarning({ onApply, onClose, ...sale }: Props) {
  const { cash, automatic } = sale
  const dueWithout = sale.plain.amountDue
  const dueWith = sale.manual.amountDue
  const title = `¿Cobrar con ${sale.rule.percent}% de descuento?`
  const [explaining, setExplaining] = useState(false)

  useBlockPaymentKeys()

  return (
    <>
    <Modal
      open
      onClose={onClose}
      title={title}
      header={(
        <>
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight text-ink" title={title}>{title}</h2>
          <HelpButton label="¿Por qué cambia el precio?" onClick={() => setExplaining(true)} />
          <ModalCloseButton onClick={onClose} />
        </>
      )}
      className="letter-scale !max-w-[calc(28rem*var(--letter))]"
    >
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={onClose} className={cx(choiceClass, 'border-line bg-raised text-ink hover:bg-hover')}>
          <span className="text-sm font-semibold">Sin descuento</span>
          <span className="whitespace-nowrap text-2xl font-bold tabular-nums tracking-tight">{formatARS(dueWithout)}</span>
        </button>
        <button type="button" onClick={onApply} className={cx(choiceClass, 'border-danger/40 bg-danger-soft text-danger-ink hover:border-current')}>
          <span className="text-sm font-semibold">Con descuento</span>
          <span className="whitespace-nowrap text-2xl font-bold tabular-nums tracking-tight">{formatARS(dueWith)}</span>
          <span className="text-sm font-semibold">{formatARS(dueWithout - dueWith)} menos</span>
        </button>
      </div>
      {automatic && (
        <p className="mt-3 text-center text-sm text-muted">
          {cash > 0 ? 'O pedile ' : 'O pedile que pague '}
          <strong className="font-semibold text-ink">{formatARS(automatic.cash - cash)}{cash > 0 && ' más'} en efectivo</strong>{': '}
          el total queda en {formatARS(automatic.quote.amountDue)}
        </p>
      )}
    </Modal>
    {explaining && <SplitDiscountExplanation {...sale} onClose={() => setExplaining(false)} />}
    </>
  )
}
