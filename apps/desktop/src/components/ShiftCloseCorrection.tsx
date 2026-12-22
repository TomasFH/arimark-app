/**
 * Ventana para corregir el cierre de un turno. Se abre desde «Corregir cierre»,
 * en la cuenta de la caja del Historial.
 */
import { useState } from 'react'
import { Modal } from './ui'
import ShiftCloseAmountsForm from './ShiftCloseAmountsForm'

interface Props {
  open: boolean
  /** Qué turno se corrige: «Lunes 22/12 · Mañana». */
  shiftTitle: string
  /** Valor guardado. Null = no se escribió. El formulario arranca de acá, así un guardado no inventa el cálculo. */
  cashLeft: number | null
  withdrawn: number | null
  onSubmit: (patch: { cashLeft?: number; withdrawn?: number }, reason: string) => Promise<void>
  onClose: () => void
}

export default function ShiftCloseCorrection({ open, shiftTitle, cashLeft, withdrawn, onSubmit, onClose }: Props) {
  const [saving, setSaving] = useState(false)
  if (!open) return null
  return (
    <Modal open onClose={saving ? () => {} : onClose} closeOnOverlay={!saving} size="md" title="Corregir cierre">
      <p className="mb-4 truncate text-base text-muted" title={shiftTitle}>{shiftTitle}</p>
      <ShiftCloseAmountsForm
        mode="correct"
        initialCashLeft={cashLeft}
        initialWithdrawn={withdrawn}
        submitLabel="Guardar"
        requireReason
        onCancel={onClose}
        onSubmit={async (patch, reason) => {
          setSaving(true)
          try {
            await onSubmit(patch, reason ?? '')
            onClose()
          } finally {
            setSaving(false)
          }
        }}
      />
    </Modal>
  )
}
