/**
 * Cuánto desplazar la lista del control de talones para mostrar una fila.
 *
 * Arriba de la lista hay un encabezado fijo (el campo del lector y el aviso del último talón)
 * que tapa lo que queda debajo. Centrar la fila en toda la ventana la dejaba corrida: con la
 * pregunta del dudoso abierta, el comienzo de la fila (hora y total de la venta) quedaba tapado.
 *
 * Regla: si la fila entra en la parte visible (debajo del encabezado), se centra ahí. Si no
 * entra, su comienzo queda justo debajo del encabezado.
 */
export type TalonScrollInput = {
  /** Distancia del comienzo de la fila al comienzo del contenido de la lista (px). */
  rowTop: number
  rowHeight: number
  /** Alto visible de la lista, encabezado incluido (px). */
  viewportHeight: number
  /** Cuánto del alto visible tapa el encabezado fijo (px). */
  headerHeight: number
  /** Aire entre el encabezado y la fila cuando la fila no entra (px). */
  gap?: number
}

export function talonScrollTop({ rowTop, rowHeight, viewportHeight, headerHeight, gap = 8 }: TalonScrollInput): number {
  const header = Math.max(0, headerHeight)
  const visible = Math.max(0, viewportHeight - header)
  const target = rowHeight + gap * 2 <= visible
    ? rowTop - header - (visible - rowHeight) / 2
    : rowTop - header - gap
  return Math.max(0, Math.round(target))
}

/** El primer contenedor de arriba que se desplaza por sí mismo (la ventana del control). */
export function scrollParentOf(node: HTMLElement): HTMLElement | null {
  let current = node.parentElement
  while (current) {
    const overflowY = window.getComputedStyle(current).overflowY
    if ((overflowY === 'auto' || overflowY === 'scroll') && current.scrollHeight > current.clientHeight) return current
    current = current.parentElement
  }
  return null
}
