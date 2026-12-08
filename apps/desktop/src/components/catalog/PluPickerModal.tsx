/**
 * «Ver números» desde la ventana de producto: el mapa encima del formulario para
 * elegir un número libre sin perder lo escrito.
 */
import { useMemo, useState } from 'react'
import { PLU_BLOCKS } from '@carniceria/shared'
import { Button, Modal } from '../ui'
import PluMap from './PluMap'
import type { AdminProductRow } from '../../types/hw-api'

interface PluPickerModalProps {
  products: readonly AdminProductRow[]
  category: AdminProductRow['category']
  /** Producto que se está editando: su número se puede volver a elegir. */
  ownProductId?: string
  onPick: (plu: number) => void
  onClose: () => void
}

export default function PluPickerModal({ products, category, ownProductId, onPick, onClose }: PluPickerModalProps) {
  const [query, setQuery] = useState('')
  const assignment = useMemo(
    () => new Map(products.map(p => [p.id, p.pluNumber] as const)),
    [products],
  )
  const ownPlu = ownProductId ? (assignment.get(ownProductId) ?? null) : null
  const startBlock = ownPlu !== null
    ? PLU_BLOCKS.find(b => ownPlu >= b.from && ownPlu <= b.to)?.id
    : PLU_BLOCKS.find(b => b.suggestFor === category)?.id

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      frame="workspace"
      title="Elegir número de PLU"
      footer={<Button variant="secondary" className="mr-auto" onClick={onClose}>Volver sin elegir</Button>}
    >
      <p className="mb-3 text-sm text-muted">Tocá un número libre. Los ocupados muestran qué producto los tiene.</p>
      <input
        type="text"
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Buscar número o nombre…"
        aria-label="Buscar número o nombre"
        autoFocus
        className="mb-3 w-full rounded-lg border border-line-strong bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none focus:border-line-accent"
      />
      <PluMap
        products={products}
        assignment={assignment}
        query={query}
        targetMode="pick"
        activeId={ownProductId ?? null}
        onNumberClick={onPick}
        showUnnumbered={false}
        initialOpenBlockId={startBlock ?? null}
      />
    </Modal>
  )
}
