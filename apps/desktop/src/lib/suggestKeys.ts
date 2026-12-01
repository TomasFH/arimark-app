/**
 * Teclado de una lista de sugerencias bajo un campo (Gastos, Saldar deuda):
 * flechas para moverse (da la vuelta), Enter elige, Escape cierra.
 * Con la lista cerrada, una flecha la abre en la primera.
 */
import type { KeyboardEvent } from 'react'

/** Índice marcado dentro de la lista, dando la vuelta en los extremos. */
export function markedIndex(index: number, count: number): number {
  if (count <= 0) return 0
  return ((index % count) + count) % count
}

export function moveSuggest(
  event: KeyboardEvent<HTMLInputElement>,
  open: boolean,
  count: number,
  highlight: number,
  setHighlight: (index: number) => void,
  openList: () => void,
  closeList: () => void,
  pick: (index: number) => void,
): void {
  if (event.altKey || event.ctrlKey || event.metaKey) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    if (!open || count <= 0) {
      openList()
      setHighlight(0)
      return
    }
    const step = event.key === 'ArrowDown' ? 1 : -1
    setHighlight(markedIndex(highlight + step, count))
    return
  }
  if (!open || count <= 0) return
  if (event.key === 'Enter') {
    event.preventDefault()
    pick(markedIndex(highlight, count))
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeList()
  }
}
