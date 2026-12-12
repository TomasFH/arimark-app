/**
 * Contador de billetes del Menú: la cajera cuenta en cualquier momento del turno
 * y ve si coincide con lo que tiene que haber en la caja. El conteo queda como
 * borrador del turno: si la interrumpen o cierra la ventana, lo retoma. «Borrar
 * conteo» lo limpia. El conteo del cierre es aparte.
 */
import { formatARS, toLocalTime } from '../lib/datetime'
import { compareBillCount, type BillCountComparison } from '../lib/billCountUi'
import { useBillCount } from '../lib/useBillCount'
import BillCountGrid from './BillCountGrid'
import { Button, Modal } from './ui'

const STALE_AFTER_MS = 60 * 60 * 1000

interface Props {
  /** Turno al que pertenece el borrador. */
  shiftId: string
  /** Lo que tiene que haber en la caja ahora. Null si todavía no se calculó. */
  expectedCash: number | null
  onClose: () => void
}

/** Dentro del margen se dice sin alarmar; pasado el margen, se marca. */
function differenceClass(c: Exclude<BillCountComparison, { kind: 'even' }>): string {
  if (!c.beyondMargin) return 'font-medium text-muted'
  return c.kind === 'short' ? 'font-semibold text-danger' : 'font-semibold text-warning'
}

export default function BillCounterModal({ shiftId, expectedCash, onClose }: Props) {
  const count = useBillCount(shiftId)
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
              <span className="font-semibold text-success">Cuadra justo</span>
            )}
            {comparison && comparison.kind !== 'even' && (
              <span className={differenceClass(comparison)}>
                {comparison.kind === 'over' ? 'Te sobran' : 'Te faltan'} {formatARS(comparison.amount)}
              </span>
            )}
          </div>
        )}
        {comparison && comparison.kind !== 'even' && comparison.beyondMargin && (
          <p className="text-xs text-muted">
            Revisá si falta anotar una seña, un gasto, un ingreso o un cobro de fiado.
          </p>
        )}
        {count.savedAt && (
          <p className="text-xs text-subtle">
            Guardado a las {toLocalTime(count.savedAt)}
            {Date.now() - new Date(count.savedAt).getTime() > STALE_AFTER_MS && ' · hace más de 1 hora'}
          </p>
        )}
      </div>
    </Modal>
  )
}
