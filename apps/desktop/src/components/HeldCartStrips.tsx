/** Una franja por cada carrito en espera, arriba de la caja. */
import { useEffect, useState } from 'react'
import ConfirmActionModal from './ConfirmActionModal'
import { Button } from './ui'
import { heldCartTotal, heldSince, type HeldCart } from '../lib/heldCarts'
import { formatARS } from '../lib/datetime'

interface Props {
  carts: HeldCart[]
  onResume: (id: string) => void
  onDiscard: (id: string) => void
  /** La ventana de confirmar está abierta: la caja deja de escuchar el lector. */
  onConfirmingChange: (open: boolean) => void
}

function summary(cart: HeldCart): string {
  const n = cart.items.length
  return `${formatARS(heldCartTotal(cart))} · ${n} producto${n === 1 ? '' : 's'}`
}

export default function HeldCartStrips({ carts, onResume, onDiscard, onConfirmingChange }: Props) {
  const [discardId, setDiscardId] = useState<string | null>(null)
  const discarding = carts.find(c => c.id === discardId)
  const [, setTick] = useState(0)

  // «hace 5 min» avanza solo.
  useEffect(() => {
    const interval = setInterval(() => setTick(t => t + 1), 30_000)
    return () => clearInterval(interval)
  }, [])

  function askDiscard(id: string | null): void {
    setDiscardId(id)
    onConfirmingChange(id !== null)
  }

  if (carts.length === 0) return null

  return (
    <div className="shrink-0 space-y-1.5 px-6 pt-3" aria-label="Carritos en espera">
      {carts.map(cart => {
        const text = `En espera: ${summary(cart)} · ${heldSince(cart.heldAt)}`
        return (
          <div key={cart.id} className="flex min-w-0 items-center gap-2 rounded-lg bg-warning-soft px-3 py-1.5">
            <p className="min-w-0 flex-1 truncate text-sm font-medium text-warning" title={text}>{text}</p>
            <Button variant="secondary" size="sm" className="shrink-0" onClick={() => onResume(cart.id)}>
              Retomar
            </Button>
            <button
              type="button"
              onClick={() => askDiscard(cart.id)}
              title="Descartar"
              aria-label="Descartar carrito en espera"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-danger"
            >
              ×
            </button>
          </div>
        )
      })}
      {discarding && (
        <ConfirmActionModal
          title="Descartar carrito"
          confirmLabel="Descartar"
          onClose={() => askDiscard(null)}
          onConfirm={() => { onDiscard(discarding.id); askDiscard(null) }}
        >
          <p>{summary(discarding)}. No se puede recuperar.</p>
        </ConfirmActionModal>
      )}
    </div>
  )
}
