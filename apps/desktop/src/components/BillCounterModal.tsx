/**
 * Contador de billetes del Menú: la cajera cuenta en cualquier momento del turno
 * y ve si coincide con lo que tiene que haber en la caja. No guarda nada: al
 * cerrar la ventana el conteo se descarta (el del cierre es el que queda).
 */
import { formatARS } from '../lib/datetime'
import { compareBillCount } from '../lib/billCountUi'
import { useBillCount } from '../lib/useBillCount'
import BillCountGrid from './BillCountGrid'
import { Button, Modal } from './ui'

interface Props {
  /** Lo que tiene que haber en la caja ahora. Null si todavía no se calculó. */
  expectedCash: number | null
  onClose: () => void
}

export default function BillCounterModal({ expectedCash, onClose }: Props) {
  const count = useBillCount()
  const comparison = expectedCash !== null && count.hasInput && !count.hasError
    ? compareBillCount(count.countedTotal, expectedCash)
    : null

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Contador de billetes"
      footer={
        <>
          <Button variant="ghost" onClick={count.reset} disabled={!count.hasInput}>Borrar conteo</Button>
          <Button className="ml-auto" onClick={onClose}>Cerrar</Button>
        </>
      }
    >
      <div className="space-y-3">
        <BillCountGrid
          rows={count.rows}
          mode={count.mode}
          onModeChange={count.setMode}
          onUpdate={count.updateRow}
          countedTotal={count.countedTotal}
          title="Billetes en la caja"
          columns={2}
        />

        {expectedCash !== null && (
          <div className="flex items-baseline justify-between gap-3 rounded-lg bg-raised px-4 py-2.5 text-sm">
            <span className="text-muted">Tiene que haber {formatARS(expectedCash)}</span>
            {comparison?.kind === 'even' && (
              <span className="font-semibold text-success">Cuadra</span>
            )}
            {comparison?.kind === 'over' && (
              <span className="font-semibold text-ink">Te sobran {formatARS(comparison.amount)}</span>
            )}
            {comparison?.kind === 'short' && (
              <span className="font-semibold text-danger">Te faltan {formatARS(comparison.amount)}</span>
            )}
          </div>
        )}
        {comparison !== null && comparison.kind !== 'even' && (
          <p className="text-xs text-muted">
            Revisá si falta anotar una seña, un gasto, un ingreso o un cobro de fiado.
          </p>
        )}
      </div>
    </Modal>
  )
}
