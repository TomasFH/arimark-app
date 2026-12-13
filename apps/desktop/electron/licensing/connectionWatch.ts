/**
 * Vigila si la PC tiene internet, con lo que dice Windows (sin lecturas a la nube).
 *
 * La conexión con la nube tarda en notar un corte y, cuando vuelve internet,
 * reintenta cada vez más espaciado (un minuto o más). Mientras tanto la app
 * mostraba un saldo viejo como confirmado, o seguía en «sin confirmar» con
 * internet de vuelta. Este vigía:
 *  - al cortarse: avisa enseguida (`onOffline`);
 *  - al volver: avisa enseguida (`onOnline`), para forzar la reconexión;
 *  - en los dos casos, le dice a las pantallas si hay internet (`notify`).
 *
 * No detecta un router conectado sin salida a internet: ese caso sigue con
 * el tiempo límite de cada lectura a la nube.
 */
import log from 'electron-log'

export interface ConnectionWatchDeps {
  isOnline: () => boolean
  onOffline: () => void
  onOnline: () => void | Promise<void>
  notify: (online: boolean) => void
  intervalMs?: number
}

const DEFAULT_INTERVAL_MS = 3_000

let deps: ConnectionWatchDeps | null = null
let online = true
let timer: ReturnType<typeof setInterval> | null = null
let onlineSince: number | null = null

function readOnline(): boolean {
  if (!deps) return true
  try {
    return deps.isOnline()
  } catch (err) {
    log.warn('[connectionWatch] No se pudo leer la conexión de Windows', err)
    return online
  }
}

export function startConnectionWatch(next: ConnectionWatchDeps): void {
  stopConnectionWatch()
  deps = next
  online = readOnline()
  log.info('[connectionWatch] Vigilando la conexión', { online })
  timer = setInterval(tickConnectionWatch, next.intervalMs ?? DEFAULT_INTERVAL_MS)
}

export function stopConnectionWatch(): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  deps = null
  online = true
  onlineSince = null
}

/** Compara con la última lectura y avisa solo si cambió. */
export function tickConnectionWatch(): void {
  if (!deps) return
  const current = deps
  const now = readOnline()
  if (now === online) return
  online = now
  onlineSince = now ? Date.now() : null
  log.info(now ? '[connectionWatch] Volvió internet' : '[connectionWatch] Se cortó internet')
  try {
    if (now) {
      void Promise.resolve(current.onOnline()).catch(err => {
        log.error('[connectionWatch] Falló lo que se hace al volver internet', err)
      })
    } else {
      current.onOffline()
    }
  } catch (err) {
    log.error('[connectionWatch] Falló lo que se hace al cambiar la conexión', err)
  }
  current.notify(now)
}

/** Sin vigía (tests, antes de arrancar) cuenta como conectado. */
export function isConnectionOnline(): boolean {
  return deps ? online : true
}

/**
 * Volvió internet hace menos de `withinMs`. La nube tarda unos segundos en
 * mandar su primera respuesta: mientras tanto conviene preguntarle directo
 * en vez de dar por hecho que sigue cortada.
 */
export function reconnectedRecently(withinMs: number, now = Date.now()): boolean {
  return deps != null && online && onlineSince != null && now - onlineSince < withinMs
}
