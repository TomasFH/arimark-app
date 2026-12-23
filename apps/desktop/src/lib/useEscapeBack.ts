/**
 * Escape hace lo mismo que el botón «Volver» de arriba a la izquierda.
 *
 * Primero le toca a lo que esté más cerca: una ventana o un menú abierto se
 * cierra y la pantalla no se mueve. Si se está escribiendo en un campo, el
 * primer Escape sale del campo y recién el segundo vuelve, para no irse sin querer.
 */
import { useEffect, useRef, type RefObject } from 'react'

const TEXT_TYPES = new Set(['text', 'search', 'tel', 'email', 'number', 'password', 'url'])

/** Pantallas que quedan montadas pero no se ven (`App.tsx`). */
function isHidden(el: Element): boolean {
  return el.closest('[aria-hidden="true"], .hidden') != null
}

function overlayOpen(): boolean {
  return [...document.querySelectorAll('[role="dialog"], .fixed.inset-0')].some(el => !isHidden(el))
}

/** Un campo con algo escrito, o una lista o fecha en uso. */
function fieldInUse(el: Element | null): el is HTMLElement {
  if (el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLTextAreaElement) return el.value !== ''
  if (!(el instanceof HTMLInputElement)) return false
  if (TEXT_TYPES.has(el.type)) return el.value !== ''
  return el.type === 'date' || el.type === 'month' || el.type === 'time'
}

export function useEscapeBack(buttonRef: RefObject<HTMLElement | null>, onBack: () => void): void {
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack

  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || event.repeat || event.defaultPrevented) return
      const button = buttonRef.current
      if (!button || isHidden(button) || overlayOpen()) return
      event.preventDefault()
      const field = document.activeElement
      if (fieldInUse(field)) {
        field.blur()
        return
      }
      onBackRef.current()
    }
    // En `window`: las ventanas y los menús escuchan en `document` y van antes.
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [buttonRef])
}
