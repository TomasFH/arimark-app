/**
 * Formulario para corregir el cierre. Los montos se leen en la fila «Caja»
 * del detalle; el botón «Corregir cierre» va en el título de esa fila.
 */
import { CollapseReveal } from './ui'
import ShiftCloseAmountsForm from './ShiftCloseAmountsForm'

interface Props {
  open: boolean
  /** Valor guardado. Null = no se escribió. El formulario arranca de acá, así un guardado no inventa el cálculo. */
  cashLeft: number | null
  withdrawn: number | null
  onSubmit: (patch: { cashLeft?: number; withdrawn?: number }, reason: string) => Promise<void>
  onDone: () => void
}

export default function ShiftCloseCorrection({ open, cashLeft, withdrawn, onSubmit, onDone }: Props) {
  return (
    <CollapseReveal open={open}>
      {open && (
        <div className="pt-3">
          <ShiftCloseAmountsForm
            mode="correct"
            initialCashLeft={cashLeft}
            initialWithdrawn={withdrawn}
            submitLabel="Guardar"
            requireReason
            onSubmit={async (patch, reason) => {
              await onSubmit(patch, reason ?? '')
              onDone()
            }}
          />
        </div>
      )}
    </CollapseReveal>
  )
}
