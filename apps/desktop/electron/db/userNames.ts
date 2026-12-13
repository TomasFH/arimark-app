/**
 * Nombre de una usuaria (cajera o jefe) según la copia de perfiles de esta PC.
 * Null si esta PC nunca la vio.
 */
import { inArray } from 'drizzle-orm'
import { getDb } from './client'
import { users } from './schema'

export function userNamesById(ids: readonly string[]): Map<string, string> {
  const unique = [...new Set(ids.filter(id => id.length > 0))]
  if (unique.length === 0) return new Map()
  const rows = getDb().select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, unique)).all()
  return new Map(rows.filter(row => row.name.trim().length > 0).map(row => [row.id, row.name]))
}

export function userNameById(id: string): string | null {
  return userNamesById([id]).get(id) ?? null
}
