/**
 * Solo en desarrollo: avisa cuando hay que cerrar y abrir la app.
 *
 * Al cambiar el código, las pantallas se actualizan solas, pero este proceso
 * (el que guarda en la base) sigue con la versión con la que arrancó. Ahí las
 * dos partes no se entienden y todo da «Payload inválido» sin motivo aparente.
 */
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import type { BrowserWindow } from 'electron'
import log from 'electron-log'

const SETTLE_MS = 1500

const SHOW_NOTICE = `(() => {
  if (document.getElementById('dev-stale-notice')) return
  const bar = document.createElement('div')
  bar.id = 'dev-stale-notice'
  bar.textContent = 'Desarrollo: hay código nuevo. Cerrá y abrí la app.'
  bar.style.cssText = 'position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;padding:4px 12px;border-radius:999px;background:#b45309;color:#fff;font:600 12px system-ui'
  document.body.append(bar)
})()`

/** Huella del código compilado: el compilador reescribe archivos iguales al arrancar, y eso no cuenta. */
export function compiledFingerprint(dirs: string[]): string {
  const hash = crypto.createHash('sha1')
  for (const dir of dirs) {
    const files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter(file => file.endsWith('.js') && !file.includes('__tests__'))
      .sort()
    for (const file of files) hash.update(file).update(fs.readFileSync(path.join(dir, file)))
  }
  return hash.digest('hex')
}

export function watchStaleMainProcess(win: BrowserWindow, dirs: string[]): void {
  try {
    const initial = compiledFingerprint(dirs)
    let timer: NodeJS.Timeout | undefined
    let stale = false
    const show = (): void => {
      if (!stale || win.isDestroyed()) return
      win.webContents.executeJavaScript(SHOW_NOTICE).catch(() => undefined)
    }
    const check = (): void => {
      try {
        if (stale || compiledFingerprint(dirs) === initial) return
        stale = true
        log.warn('[dev] Hay código nuevo del proceso principal: cerrá y abrí la app')
        show()
      } catch {
        // Un archivo a medio escribir: el próximo cambio vuelve a mirar.
      }
    }
    const watchers = dirs.map(dir => fs.watch(dir, { recursive: true }, () => {
      clearTimeout(timer)
      timer = setTimeout(check, SETTLE_MS)
    }))
    win.webContents.on('did-finish-load', show)
    win.once('closed', () => {
      clearTimeout(timer)
      watchers.forEach(watcher => watcher.close())
    })
  } catch (err) {
    log.warn('[dev] No se pudo vigilar el código compilado', err)
  }
}
