/**
 * Confirmación antes de guardar cambios de número PLU: resumen en palabras y los
 * dos avisos de la balanza (el número viejo sigue cargado y los tickets ya impresos).
 */
import { Button, Modal } from '../ui'

export interface PluChange {
  productId: string
  from: number | null
  to: number | null
}

export type PluChangeLine =
  | { kind: 'swap'; a: { name: string; plu: number }; b: { name: string; plu: number } }
  | { kind: 'move'; name: string; from: number | null; to: number | null }

/** Junta los intercambios de a dos y deja el resto como movimientos sueltos. */
export function describePluChanges(
  changes: readonly PluChange[],
  nameOf: (productId: string) => string,
): PluChangeLine[] {
  const used = new Set<string>()
  const lines: PluChangeLine[] = []
  for (const c of changes) {
    if (used.has(c.productId)) continue
    const partner = c.from !== null && c.to !== null
      ? changes.find(o => !used.has(o.productId) && o.productId !== c.productId && o.from === c.to && o.to === c.from)
      : undefined
    if (partner && c.from !== null && partner.from !== null) {
      used.add(c.productId)
      used.add(partner.productId)
      lines.push({
        kind: 'swap',
        a: { name: nameOf(c.productId), plu: c.from },
        b: { name: nameOf(partner.productId), plu: partner.from },
      })
      continue
    }
    used.add(c.productId)
    lines.push({ kind: 'move', name: nameOf(c.productId), from: c.from, to: c.to })
  }
  return lines
}

/** Movimientos cuyo número viejo queda libre: en la balanza sigue cargado con el producto. */
export function staleScaleNumbers(
  changes: readonly PluChange[],
  nameOf: (productId: string) => string,
): Array<{ name: string; from: number; to: number | null }> {
  const taken = new Set(changes.map(c => c.to).filter((n): n is number => n !== null))
  return changes
    .filter((c): c is PluChange & { from: number } => c.from !== null && !taken.has(c.from))
    .map(c => ({ name: nameOf(c.productId), from: c.from, to: c.to }))
}

function lineText(line: PluChangeLine): string {
  if (line.kind === 'swap') {
    return `${line.a.name} (${line.a.plu}) ↔ ${line.b.name} (${line.b.plu})`
  }
  const from = line.from === null ? 'sin número' : String(line.from)
  const to = line.to === null ? 'sin número' : String(line.to)
  return `${line.name}: ${from} → ${to}`
}

interface PluMovesConfirmModalProps {
  changes: readonly PluChange[]
  nameOf: (productId: string) => string
  saving: boolean
  error: string | null
  onConfirm: () => void
  onCancel: () => void
}

export default function PluMovesConfirmModal({
  changes,
  nameOf,
  saving,
  error,
  onConfirm,
  onCancel,
}: PluMovesConfirmModalProps) {
  const lines = describePluChanges(changes, nameOf)
  const stale = staleScaleNumbers(changes, nameOf)
  const count = changes.length

  return (
    <Modal
      open
      onClose={() => { if (!saving) onCancel() }}
      size="md"
      title="Guardar cambios de número"
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={onCancel} disabled={saving}>
            Volver
          </Button>
          <Button loading={saving} onClick={onConfirm}>
            {count === 1 ? 'Guardar 1 cambio' : `Guardar ${count} cambios`}
          </Button>
        </>
      }
    >
      <ul className="space-y-1.5">
        {lines.map((line, i) => {
          const text = lineText(line)
          return (
            <li key={i} className="truncate rounded-lg border border-line bg-raised px-3 py-2 text-sm tabular-nums text-ink" title={text}>
              {text}
            </li>
          )
        })}
      </ul>

      <div className="mt-4 space-y-2 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
        {stale.length === 1 && stale[0] && (
          <p>
            En la balanza, {stale[0].name} va a quedar en el {stale[0].from}
            {stale[0].to !== null ? ` y en el ${stale[0].to}` : ''} hasta que se borre. Avisale al carnicero que use el número nuevo.
          </p>
        )}
        {stale.length > 1 && (
          <p>
            En la balanza los números viejos siguen cargados hasta que se borren
            ({stale.slice(0, 3).map(s => `${s.name} en el ${s.from}`).join(', ')}{stale.length > 3 ? ' y otros' : ''}).
            Avisale al carnicero que use los nuevos.
          </p>
        )}
        <p>
          Hacelo con el local cerrado: un ticket impreso antes del cambio se leería como el producto nuevo.
        </p>
        <p>Después de guardar, cargá la balanza en cada local.</p>
      </div>

      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
    </Modal>
  )
}
