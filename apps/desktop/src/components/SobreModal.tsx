/**
 * Lo que va en el sobre aparte (Efectivo por digital), uno por uno, con
 * Corregir y Anular. Se abre al tocar «en sobre», que solo aparece si hubo.
 */
import { formatARS } from '../lib/datetime'
import { Button, Modal } from './ui'
import ShiftInjectList from './ShiftInjectList'

interface Props {
  /** Total vigente del sobre, el mismo que se ve arriba de la caja. */
  total: number
  onClose: () => void
  /** Tras corregir o anular: refresca la caja y el sobre. */
  onChanged: () => void
}

export default function SobreModal({ total, onClose, onChanged }: Props) {
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Efectivo por digital"
      footer={<Button className="ml-auto" onClick={onClose}>Cerrar</Button>}
    >
      <div className="space-y-3 text-sm">
        <p className="text-xs text-muted">Va en el sobre aparte. No entra en la caja.</p>
        <ShiftInjectList dense kind="sobre" onChanged={onChanged} listClassName="border-t border-line" />
        <div className="flex items-baseline justify-between gap-3 border-t border-line pt-2">
          <span className="font-semibold text-ink">En el sobre</span>
          <span className="shrink-0 text-lg font-bold tabular-nums text-ink">{formatARS(total)}</span>
        </div>
      </div>
    </Modal>
  )
}
