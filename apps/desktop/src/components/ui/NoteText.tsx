import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const BOX_WIDTH = 320

/**
 * Una nota en un renglón. Si no entra, termina en «…» y al tocarla se abre un
 * cuadrito al lado con el texto entero, sin oscurecer la pantalla. El cuadrito
 * tiene un alto máximo y se desplaza por dentro: un texto enorme no lo rompe.
 */
export function NoteText({ text, className = '' }: { text: string; className?: string }) {
  const [cut, setCut] = useState(false)
  const [open, setOpen] = useState(false)
  const [coords, setCoords] = useState({ top: 0, left: 0 })
  const textRef = useRef<HTMLSpanElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const boxId = useId()

  useLayoutEffect(() => {
    const element = textRef.current
    if (!element) return
    const measure = (): void => setCut(element.scrollWidth > element.clientWidth || text.includes('\n'))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [text])

  useLayoutEffect(() => {
    if (!open || !textRef.current) return
    const rect = textRef.current.getBoundingClientRect()
    const height = boxRef.current?.offsetHeight ?? 0
    const below = rect.bottom + 6
    setCoords({
      left: Math.min(window.innerWidth - BOX_WIDTH - 8, Math.max(8, rect.left - 8)),
      top: below + height > window.innerHeight - 8 ? Math.max(8, rect.top - height - 6) : below,
    })
  }, [open])

  useEffect(() => {
    if (!open) return
    const close = (): void => setOpen(false)
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      close()
    }
    // Al desplazar la lista el cuadrito quedaría suelto; adentro del cuadrito sí se puede.
    const onScroll = (event: Event): void => {
      if (!boxRef.current?.contains(event.target as Node)) close()
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  const line = <span ref={textRef} className="block min-w-0 truncate">{text}</span>
  return (
    <span className={`block min-w-0 ${className}`}>
      <button
        type="button"
        disabled={!cut}
        aria-label={cut ? `Ver la nota entera: ${text}` : undefined}
        aria-expanded={cut ? open : undefined}
        aria-controls={open ? boxId : undefined}
        onClick={() => setOpen(value => !value)}
        className={`block w-full min-w-0 rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${cut ? 'hover:text-ink' : 'cursor-[inherit]'} ${open ? 'text-ink' : ''}`}
      >
        {line}
      </button>
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-50" onClick={() => setOpen(false)} />
          <div
            ref={boxRef}
            id={boxId}
            role="dialog"
            aria-label="Nota"
            style={{ top: coords.top, left: coords.left, width: BOX_WIDTH }}
            className="fixed z-[51] max-h-56 select-text overflow-y-auto whitespace-pre-wrap rounded-xl bg-raised px-4 py-3 text-base leading-snug text-ink shadow-[0_8px_28px_rgba(28,28,30,0.3)] ring-1 ring-line-strong [overflow-wrap:anywhere]"
          >
            {text}
          </div>
        </>,
        document.body,
      )}
    </span>
  )
}
