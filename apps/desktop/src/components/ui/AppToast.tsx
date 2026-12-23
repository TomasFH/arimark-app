/**
 * Avisos emergentes, arriba al centro (en la franja de arriba, que en el medio está vacía).
 * Fondo suave del color del tono. La venta no usa la pila: se avisa dentro del panel del
 * total con `InlineToast`, con el mismo diseño. Viven fuera de los modales: el modal puede
 * cerrarse y el cartel sigue hasta desaparecer. Colores del tema (claro y oscuro).
 * Se apilan hasta 3 (el más viejo se va primero). Con el mouse encima la cuenta se
 * pausa; la cruz lo cierra al instante.
 *
 * Puede llevar un botón («Deshacer»). `onExpire` avisa, una sola vez, que el cartel se
 * fue sin que lo tocaran: por tiempo, por la cruz o desplazado por otros más nuevos.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export type ToastTone = 'success' | 'warning' | 'danger'

export const TOAST_DURATION_MS: Record<ToastTone, number> = {
  success: 4000,
  warning: 6000,
  danger: 8000,
}
/** Lo que dura la animación de salida (ver `.animate-toast-out` en index.css). */
export const TOAST_EXIT_MS = 180
export const TOAST_MAX = 3

interface Toast {
  id: number
  message: string
  tone: ToastTone
  action?: ToastAction
}

export interface ToastAction {
  label: string
  onClick: () => void
}

interface Host {
  add: (toast: Toast) => void
  remove: (id: number) => void
}
let host: Host | null = null
let lastId = 0
/** Avisos que todavía se pueden deshacer. */
const onExpireById = new Map<number, () => void>()

function expire(id: number): void {
  const run = onExpireById.get(id)
  onExpireById.delete(id)
  run?.()
}

export function showAppToast(
  message: string,
  tone: ToastTone = 'success',
  options: { action?: ToastAction; onExpire?: () => void } = {},
): number {
  lastId += 1
  const id = lastId
  if (options.onExpire) onExpireById.set(id, options.onExpire)
  if (host) host.add({ id, message, tone, action: options.action })
  else expire(id)
  return id
}

/** Saca un aviso sin deshacer ni avisar que venció. */
export function dismissAppToast(id: number): void {
  onExpireById.delete(id)
  host?.remove(id)
}

const TONE_STYLE: Record<ToastTone, { border: string; tint: string; ink: string; icon: string }> = {
  success: {
    border: 'border-[color:var(--toast-success-line)]',
    tint: 'bg-[color:var(--toast-success-tint)]',
    ink: 'text-[color:var(--toast-success-ink)]',
    icon: 'M5 13l4 4L19 7',
  },
  warning: {
    border: 'border-[color:var(--toast-warning-line)]',
    tint: 'bg-[color:var(--toast-warning-tint)]',
    ink: 'text-[color:var(--toast-warning-ink)]',
    icon: 'M12 8v5m0 3.5v.01M10.3 4.2L2.6 18a2 2 0 001.7 3h15.4a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z',
  },
  danger: {
    border: 'border-[color:var(--toast-danger-line)]',
    tint: 'bg-[color:var(--toast-danger-tint)]',
    ink: 'text-[color:var(--toast-danger-ink)]',
    icon: 'M12 7v6m0 3.5v.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  },
}

function ToastCard({ toast, paused, onRemove }: { toast: Toast; paused: boolean; onRemove: (id: number) => void }) {
  const duration = TOAST_DURATION_MS[toast.tone]
  const remaining = useRef(duration)
  const [leaving, setLeaving] = useState(false)
  const style = TONE_STYLE[toast.tone]

  // Cuenta regresiva: al pausar se guarda lo que faltaba y se sigue desde ahí.
  useEffect(() => {
    if (paused || leaving) return
    const startedAt = Date.now()
    const timer = window.setTimeout(() => setLeaving(true), remaining.current)
    return () => {
      window.clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt))
    }
  }, [paused, leaving])

  useEffect(() => {
    if (!leaving) return
    expire(toast.id)
    const timer = window.setTimeout(() => onRemove(toast.id), TOAST_EXIT_MS)
    return () => window.clearTimeout(timer)
  }, [leaving, onRemove, toast.id])

  return (
    <div
      role={toast.tone === 'danger' ? 'alert' : 'status'}
      data-tone={toast.tone}
      className={`pointer-events-auto overflow-hidden rounded-lg border bg-panel text-ink shadow-[0_8px_20px_rgba(28,28,30,0.14)] ${style.border} ${leaving ? 'animate-toast-out' : 'animate-toast-in'}`}
    >
      <div className={style.tint}>
        <div className="flex min-w-0 items-center gap-2 py-1.5 pl-2.5 pr-1.5">
          <svg className={`h-4 w-4 shrink-0 ${style.ink}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d={style.icon} />
          </svg>
          <p className="line-clamp-2 min-w-0 flex-1 text-sm font-medium" title={toast.message}>{toast.message}</p>
          {toast.action && (
            <button
              type="button"
              disabled={leaving}
              onClick={() => {
                onExpireById.delete(toast.id)
                toast.action!.onClick()
                setLeaving(true)
              }}
              className={`shrink-0 rounded-md px-2 py-0.5 text-sm font-semibold underline underline-offset-2 hover:bg-hover ${style.ink}`}
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => setLeaving(true)}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-hover hover:text-ink"
            aria-label="Cerrar aviso"
            title="Cerrar"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className={`h-0.5 motion-reduce:hidden ${style.ink}`} aria-hidden>
          <div
            data-testid="toast-bar"
            className="toast-countdown h-full bg-current"
            style={{ animationDuration: `${duration}ms`, animationPlayState: paused || leaving ? 'paused' : 'running' }}
          />
        </div>
      </div>
    </div>
  )
}

/**
 * Un aviso suelto, dentro de una pantalla (por ejemplo, la venta en el panel del total).
 * Mismo diseño y misma cuenta que la pila. Quien lo usa lo ubica sin empujar nada
 * (posición absoluta sobre un espacio libre) y lo saca en `onDone`.
 */
export function InlineToast({ id, message, tone = 'success', onDone }: { id: number; message: string; tone?: ToastTone; onDone: () => void }) {
  const [paused, setPaused] = useState(false)
  const done = useCallback(() => onDone(), [onDone])
  return (
    <div onMouseEnter={() => setPaused(true)} onMouseMove={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <ToastCard key={id} toast={{ id, message, tone }} paused={paused} onRemove={done} />
    </div>
  )
}

export function AppToastHost() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const [paused, setPaused] = useState(false)

  useEffect(() => {
    // Un error que se repite (apretar F1 varias veces) reemplaza al anterior, no se apila.
    const add = (toast: Toast) => setToasts(prev => [
      ...prev.filter(t => toast.tone !== 'danger' || t.tone !== 'danger' || t.message !== toast.message),
      toast,
    ].slice(-TOAST_MAX))
    const own: Host = { add, remove: id => setToasts(prev => prev.filter(t => t.id !== id)) }
    host = own
    return () => {
      if (host === own) host = null
    }
  }, [])

  // Los que salieron desplazados por otros más nuevos también vencen.
  useEffect(() => {
    for (const id of [...onExpireById.keys()]) {
      if (!toasts.some(t => t.id === id)) expire(id)
    }
  }, [toasts])

  const remove = useCallback((id: number) => {
    setToasts(prev => prev.filter(t => t.id !== id))
    // Si el cartel desaparece bajo el mouse no llega «salió»: se reanuda acá y el
    // próximo movimiento encima de otro cartel vuelve a pausar.
    setPaused(false)
  }, [])

  if (toasts.length === 0) return null

  return createPortal(
    <div
      data-testid="toast-stack"
      onMouseEnter={() => setPaused(true)}
      onMouseMove={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="pointer-events-none fixed left-1/2 top-3 z-[80] flex w-[min(24rem*var(--letter),calc(100vw-2rem))] -translate-x-1/2 flex-col gap-1.5"
    >
      {toasts.map(toast => (
        <ToastCard key={toast.id} toast={toast} paused={paused} onRemove={remove} />
      ))}
    </div>,
    document.body,
  )
}
