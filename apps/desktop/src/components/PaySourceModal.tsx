/**
 * Un jefe con una caja abierta salda una deuda: elige si la plata sale de esa
 * caja o de afuera. Sin caja abierta no se pregunta: siempre es de afuera.
 */
import { Modal } from './ui'

interface Props {
  /** Desde el panel de los jefes: de qué local es su caja abierta. */
  storeName?: string
  onShiftCash: () => void
  onOutside: () => void
  onClose: () => void
}

const choiceClass =
  'flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-line bg-raised px-3 py-5 text-center text-ink transition-colors hover:border-line-strong hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 short:py-3'

export default function PaySourceModal({ storeName, onShiftCash, onOutside, onClose }: Props) {
  return (
    <Modal open onClose={onClose} title="¿De dónde sale la plata?" className="!max-w-[calc(28rem*var(--letter))]">
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={onShiftCash} className={choiceClass}>
          <span className="text-base font-semibold">{storeName ? `De la caja de ${storeName}` : 'De esta caja'}</span>
          <span className="text-sm text-muted">Se descuenta del turno</span>
        </button>
        <button type="button" onClick={onOutside} className={choiceClass}>
          <span className="text-base font-semibold">De afuera</span>
          <span className="text-sm text-muted">La caja no se toca</span>
        </button>
      </div>
    </Modal>
  )
}
