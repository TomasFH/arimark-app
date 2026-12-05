import type { DebtPaymentMethod } from '../../src/types/hw-api'

const METHODS: readonly DebtPaymentMethod[] = ['cash', 'debit', 'wallet', 'credit']

/** Medio de pago de un cobro de fiado; null si falta o no es uno conocido. */
export function debtPaymentMethod(value: unknown): DebtPaymentMethod | null {
  return typeof value === 'string' && (METHODS as readonly string[]).includes(value)
    ? value as DebtPaymentMethod
    : null
}
