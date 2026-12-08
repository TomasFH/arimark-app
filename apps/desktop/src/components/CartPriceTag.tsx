/**
 * Etiqueta de la línea del carrito cuando el precio no es el de la lista.
 * Lo mismo queda guardado en la venta para que los jefes lo vean.
 * Ámbar y no rojo: la fila marcada del carrito ya es coral.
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
      className="shrink-0 rounded border border-[color-mix(in_srgb,var(--warning)_35%,transparent)] bg-warning-soft text-warning px-1 py-0.5 text-[10px] font-medium"
      title={title}
    >
      {noList ? 'sin precio de lista' : 'precio cambiado'}
    </span>
  )
}
