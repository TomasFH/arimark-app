import { useEffect, useState } from 'react'

/**
 * Si la PC tiene internet, según el proceso principal. Arranca como
 * conectada (no muestra un cartel de más mientras pregunta).
 */
export function useConnectionOnline(): boolean {
  const [online, setOnline] = useState(true)

  useEffect(() => {
    let active = true
    if (window.hw?.getConnectionState) {
      void window.hw.getConnectionState().then(r => {
        if (active && r.ok) setOnline(r.data.online)
      })
    }
    const unsubscribe = window.hw?.onConnectionChanged?.(next => setOnline(next))
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  return online
}
