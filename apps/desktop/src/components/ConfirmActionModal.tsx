/**
 * Ventana chica, al frente, para confirmar una acción que saca o revierte plata
 * (anular un gasto, por ejemplo). Dos botones: volver y confirmar.
 */
import type { ReactNode } from 'react'
import { Button, Modal } from './ui'

interface Props {
  title: string
  /** Qué se va a hacer y qué pasa después. */
  children: ReactNode
  confirmLabel: string
  cancelLabel?: string
  className?: string
  /** Mientras se guarda: bloquea cerrar y muestra el botón cargando. */
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}

export default function ConfirmActionModal({ title, children, confirmLabel, cancelLabel = 'Volver', className, busy = false, onConfirm, onClose }: Props) {
  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      size="sm"
      title={title}
      className={className}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{cancelLabel}</Button>
          <Button variant="danger" onClick={onConfirm} loading={busy}>{confirmLabel}</Button>
        </>
      }
    >
      <div className="space-y-2 text-sm text-muted">{children}</div>
    </Modal>
  )
}
