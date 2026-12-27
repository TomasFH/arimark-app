import { useEffect, useRef } from 'react'
import { Button, Modal } from './ui'

/** Un Enter pegado a un número es del lector de códigos, no de la persona. */
const SCANNER_ENTER_MS = 100

/**
 * «¿Cerrar la aplicación?». Va delante de cualquier otra ventana y, mientras está,
 * ninguna tecla llega a lo de atrás: un Enter no puede confirmar un cobro tapado.
 */
export default function QuitConfirmModal({ open, onCancel, onConfirm }: {
  open: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const buttonsRef = useRef<HTMLDivElement>(null)
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => {})
  const lastDigitAtRef = useRef(-Infinity)

  onKeyRef.current = event => {
    if (!open) return
    event.stopImmediatePropagation()
    if (/^\d$/.test(event.key)) lastDigitAtRef.current = event.timeStamp
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
      return
    }
    if (/^F\d+$/.test(event.key) && !event.altKey) event.preventDefault()
    if (event.key !== 'Enter') return

    const scanned = event.timeStamp - lastDigitAtRef.current < SCANNER_ENTER_MS
    // Con un botón del aviso enfocado, Enter es ese botón.
    const onButton = event.target instanceof Node && buttonsRef.current?.contains(event.target)
    if (onButton && !scanned) return
    event.preventDefault()
    if (scanned || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return
    onConfirm()
  }

  // Una sola vez, al abrir la app: así recibe las teclas antes que cualquier ventana.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onKeyRef.current(event)
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return (
    <Modal
      open={open}
      onClose={onCancel}
      layer="app"
      size="sm"
      title="¿Cerrar la aplicación?"
      footer={
        <div ref={buttonsRef} className="flex gap-2">
          <Button variant="secondary" onClick={onCancel}>Cancelar</Button>
          <Button onClick={onConfirm}>Cerrar</Button>
        </div>
      }
    />
  )
}
