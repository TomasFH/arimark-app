/**
 * Pregunta antes de aplicar un descuento a mano en cobro dividido. Se entiende
 * con apuro: dos botones con lo que se va a cobrar, y cuánto efectivo falta.
 */
import { useEffect } from 'react'
import { formatARS } from '../lib/datetime'
import { Modal, cx } from './ui'

interface Props {
  percent: number
  /** Efectivo ya cargado. */
  cash: number
  dueWithout: number
  dueWith: number
  /** El menor efectivo con el que el descuento sale solo, si se puede alcanzar. */
  automatic: { cash: number; due: number } | null
  onApply: () => void
  onClose: () => void
}

const choiceClass =
  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-5 text-center transition-colors short:py-3'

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

  return (
    <Modal
      open
      onClose={onClose}
      title={`¿Cobrar con ${percent}% de descuento?`}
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
          el total queda en {formatARS(automatic.due)}
        </p>
      )}
    </Modal>
  )
}
