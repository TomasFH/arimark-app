import { useLayoutEffect, useRef, useState } from 'react'

/** Más que esto no entra en dos renglones: arranca de acá y va sacando. */
const MAX_NAMES = 6

/**
 * Los productos de un envío en la lista: hasta dos renglones. Lo que no entra se
 * cuenta al final: «Vacío 4 kg, Asado 10 kg… (+3 más)».
 */
export default function ShipmentProducts({ products, struck = false }: { products: readonly string[]; struck?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const text = products.join(', ')
  const start = Math.min(products.length, MAX_NAMES)
  const [shown, setShown] = useState(start)
  const [width, setWidth] = useState(0)

  // Otro ancho u otro envío: se vuelve a probar desde el principio.
  useLayoutEffect(() => {
    setShown(start)
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    let last = element.clientWidth
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === last) return
      last = element.clientWidth
      setWidth(last)
      setShown(start)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [text, start])

  useLayoutEffect(() => {
    const element = ref.current
    if (element && shown > 1 && element.scrollHeight > element.clientHeight + 1) setShown(shown - 1)
  }, [shown, text, width])

  const hidden = products.length - shown
  return (
    <span
      ref={ref}
      title={text}
      className={`line-clamp-2 min-w-0 flex-1 break-words text-sm font-semibold ${struck ? 'text-muted line-through' : 'text-ink'}`}
    >
      {products.slice(0, shown).join(', ')}
      {hidden > 0 && <span className="font-normal text-muted">{`… (+${hidden} más)`}</span>}
    </span>
  )
}
