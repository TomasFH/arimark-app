import { useCallback, useEffect, useRef } from 'react'

const CLOSE_DELAY_MS = 150

/**
 * Cierra una lista de sugerencias un instante después de salir del campo, para
 * que el clic en la lista llegue antes. Si la ventana se cierra, no queda nada
 * pendiente.
 */
export function useCloseAfterBlur(): (close: () => void) => void {
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())

  useEffect(() => {
    const pending = timers.current
    return () => {
      pending.forEach(clearTimeout)
      pending.clear()
    }
  }, [])

  return useCallback(close => {
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      close()
    }, CLOSE_DELAY_MS)
    timers.current.add(timer)
  }, [])
}
