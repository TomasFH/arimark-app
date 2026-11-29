/**
 * El nombre del equipo dentro del `deviceHint` que escribe la PC
 * (`hostname/plataforma/arquitectura`). Vacío si no hay dato.
 */
export function deviceNameFromHint(hint: string | null | undefined): string {
  if (!hint) return ''
  return hint.split('/')[0]?.trim() ?? ''
}
