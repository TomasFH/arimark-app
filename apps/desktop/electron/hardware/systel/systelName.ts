/**
 * Nombres de PLU para la Systel Cuora Max: 18 letras, mayúsculas, sin tildes.
 *
 * La balanza acepta un subconjunto de caracteres ("máscara del equipo"). Hasta
 * verlo en campo, la app manda solo letras A-Z, dígitos, espacio y `.,-/`.
 */

export const SYSTEL_NAME_LENGTH = 18

const ALLOWED_NAME = /^[A-Z0-9 .,\-/]+$/
const DISALLOWED_CHAR = /[^A-Z0-9 .,\-/]/g
const COMBINING_MARKS = /[̀-ͯ]/g

/**
 * Deja el nombre listo para la balanza: `ñ`→N, sin tildes, en mayúsculas,
 * otros signos como espacio, sin espacios dobles y cortado a 18.
 * Puede devolver `''` si no queda ninguna letra usable.
 */
export function normalizeSystelName(name: string): string {
  const plain = name
    .replace(/[ñÑ]/g, 'N')
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .toUpperCase()
  const clean = plain.replace(DISALLOWED_CHAR, ' ').replace(/\s+/g, ' ').trim()
  return clean.slice(0, SYSTEL_NAME_LENGTH).trimEnd()
}

/** `true` si el nombre ya está normalizado y entra en el campo de 18. */
export function isSystelName(name: string): boolean {
  return (
    name.length > 0
    && name.length <= SYSTEL_NAME_LENGTH
    && ALLOWED_NAME.test(name)
    && name === name.trim()
  )
}

export interface SystelNameCollision<T> {
  /** Nombre como lo va a mostrar la balanza. */
  systelName: string
  /** Productos que quedan con ese mismo nombre (dos o más). */
  items: T[]
}

/**
 * Productos que, una vez normalizados, quedan con el mismo nombre en la balanza.
 * Se muestran al admin para que confirme antes de enviar.
 */
export function findSystelNameCollisions<T extends { name: string }>(
  items: readonly T[],
): SystelNameCollision<T>[] {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const systelName = normalizeSystelName(item.name)
    const group = groups.get(systelName)
    if (group) group.push(item)
    else groups.set(systelName, [item])
  }
  const collisions: SystelNameCollision<T>[] = []
  for (const [systelName, group] of groups) {
    if (group.length > 1) collisions.push({ systelName, items: group })
  }
  return collisions
}
