import { formatARS } from './datetime'

/**
 * Cómo se lee el saldo con un proveedor en un local.
 * Positivo: el local le debe. Negativo: el proveedor le debe al local (saldo a favor).
 */
export function providerBalanceLabel(balance: number): string {
  if (balance > 0) return `Le debemos ${formatARS(balance)}`
  if (balance < 0) return `Saldo a favor ${formatARS(-balance)}`
  return 'Sin deuda'
}
