import type { ReactNode } from 'react'

/** Lugar que el campo le deja al signo. Va en la clase del campo de adentro. */
export const MONEY_FIELD_PADDING = '!pl-7'

/** Campo de plata con el «$» fijo adelante. El signo es un dibujo: no se escribe ni se borra. */
export default function MoneyField({ children }: { children: ReactNode }) {
  return (
    <span className="relative block">
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex select-none items-center text-muted">$</span>
      {children}
    </span>
  )
}
