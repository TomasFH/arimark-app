/** Lo último que pasó, arriba. Igual en todas las listas de movimientos. */
export function newestFirst<T extends { createdAt: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
