import { eq, inArray } from 'drizzle-orm'
import type { getDb } from '../db/client'
import { users } from '../db/schema'
import type { ActiveSession } from '../activeSession'

type Db = ReturnType<typeof getDb>

/** Nombre que deja un perfil remoto que esta PC todavía no conoce. */
function isPlaceholderName(name: string): boolean {
  return name.startsWith('Usuario ')
}

/**
 * Nombre de quien está usando la sesión, para guardarlo en el registro.
 * Se guarda en el momento porque otra PC no puede leer el perfil de una
 * cajera en Firestore. Null si no hay un nombre real.
 */
export function sessionAuthorName(db: Db, session: Pick<ActiveSession, 'userId' | 'displayName'>): string | null {
  const fromSession = session.displayName?.trim()
  if (fromSession) return fromSession
  const row = db.select({ name: users.name }).from(users).where(eq(users.id, session.userId)).get()
  const cached = row?.name.trim()
  return cached && !isPlaceholderName(cached) ? cached : null
}

/**
 * Nombres que esta PC conoce, para registros viejos sin el nombre guardado.
 * Los perfiles de relleno («Usuario 1a2b3c4d») no cuentan.
 */
export function knownUserNames(db: Db, ids: readonly string[]): Map<string, string> {
  const unique = [...new Set(ids.filter(Boolean))]
  if (unique.length === 0) return new Map()
  const rows = db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, unique)).all()
  const names = new Map<string, string>()
  for (const row of rows) {
    const name = row.name.trim()
    if (name && !isPlaceholderName(name)) names.set(row.id, name)
  }
  return names
}
