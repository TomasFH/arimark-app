import { useEffect } from 'react'

/**
 * Para una ventana abierta sobre el cobro: Enter (el del lector también) y las
 * teclas F no llegan al cobro de atrás. Enter sobre un botón enfocado sí funciona.
 */
export function useBlockPaymentKeys(): void {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const enter = event.key === 'Enter'
        && !(event.target instanceof Element && event.target.closest('button') != null)
      if (!enter && !/^F\d+$/.test(event.key)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
}
