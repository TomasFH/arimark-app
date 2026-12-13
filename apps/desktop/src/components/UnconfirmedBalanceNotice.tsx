/**
 * Aviso de saldo de deuda que la nube no confirmó (sin internet).
 * `blocksActions`: dice que no se puede ajustar ni compensar.
 * `paymentSaved`: dice que un pago se guarda igual y se sube después.
 */
interface Props {
  blocksActions?: boolean
  paymentSaved?: boolean
  className?: string
}

const TEXT = {
  plain: 'Saldo sin confirmar: falta internet.',
  blocks: 'Saldo sin confirmar: falta internet. No se puede ajustar ni compensar hasta que vuelva.',
  payment: 'Saldo sin confirmar: falta internet. El pago se guarda igual y se sube cuando vuelva.',
}

export default function UnconfirmedBalanceNotice({ blocksActions = false, paymentSaved = false, className = '' }: Props) {
  return (
    <p
      role="status"
      className={`rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs font-medium text-warning ${className}`}
    >
      {paymentSaved ? TEXT.payment : blocksActions ? TEXT.blocks : TEXT.plain}
    </p>
  )
}
