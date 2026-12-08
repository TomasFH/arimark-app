/**
 * Etiqueta de la línea del carrito cuando el precio no es el de la lista.
 * Lo mismo queda guardado en la venta para que el admin lo vea.
 */
import { formatARS } from '../lib/datetime'
import type { CartPriceCheck } from '../lib/cartPrice'

export default function CartPriceTag({ check, unit }: { check: CartPriceCheck | null; unit: 'kg' | 'unit' }) {
  if (!check) return null
  const per = unit === 'kg' ? 'kg' : 'u.'
  const noList = check.flag === 'no_list'
  const title = noList
    ? 'Este producto no tiene precio de lista. Queda anotado en la venta.'
    : `Lista ${formatARS(check.listPrice ?? 0)}/${per} · se cobra ${formatARS(check.charged)}/${per}. Queda anotado en la venta.`
  return (
    <span
      className="shrink-0 rounded px-1 py-0.5 text-[10px] text-danger bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"
      title={title}
    >
      {noList ? 'sin precio de lista' : 'precio cambiado'}
    </span>
  )
}
