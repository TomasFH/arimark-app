const MIN_ZOOM = 0.4

const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms) })

/** Cuánto entra de cada bloque con barra: 1 = se ve entero. */
function visibleRatio(root: HTMLElement): number {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-capture-fit]'))
  return Math.min(1, ...blocks.map(block => (
    block.scrollHeight > block.clientHeight + 1 ? block.clientHeight / block.scrollHeight : 1
  )))
}

/**
 * Copia la pantalla al portapapeles. Si algo quedó abajo de la barra, achica la
 * pantalla un instante para que en la imagen entre todo.
 */
export async function copyScreenImage(root: HTMLElement): Promise<boolean> {
  try {
    let zoom = 1
    for (let i = 0; i < 6; i++) {
      const ratio = visibleRatio(root)
      if (ratio >= 1 || zoom <= MIN_ZOOM) break
      // Con todo más chico, los renglones ocupan menos: de a poco para no pasarse.
      zoom = Math.max(MIN_ZOOM, zoom * Math.max(ratio, 0.85))
      root.style.setProperty('zoom', String(zoom))
    }
    if (zoom < 1) await wait(80)
    return (await window.hw.copyScreenImage()).ok
  } catch {
    return false
  } finally {
    root.style.removeProperty('zoom')
  }
}
