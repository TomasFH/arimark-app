/**
 * Estado de sesión activa en el proceso main.
 *
 * Se establece tras el login exitoso de una cajera y se limpia al logout.
 * Los handlers de turnos, ventas y tickets lo consultan para saber quién
 * está operando y en qué turno, sin necesidad de recibirlo en cada payload IPC.
 */

export interface ActiveSession {
  userId: string
  storeId: string
  /** Rol del usuario en sesión. */
  role: 'cashier' | 'admin'
  /** ID del turno abierto, null si aún no se abrió turno en esta sesión. */
  shiftId: string | null
  /** Nombre visible del usuario (displayName de Firestore). Se usa en el upsert de la tabla users. */
  displayName?: string
  /** Email de la cuenta (para recachear hash al cambiar contraseña / re-verify). */
  email?: string
  /** true cuando el login se validó contra el hash local (sin Firebase). */
  offlineSession?: boolean
}

let _session: ActiveSession | null = null

type ActiveUserListener = (userId: string | null) => void
const _userListeners = new Set<ActiveUserListener>()

/**
 * Avisa cuando entra, cambia o sale la usuaria de la sesión activa
 * (no cuando solo cambian otros datos de la misma usuaria).
 * Devuelve la función para dejar de escuchar.
 */
export function onActiveUserChange(listener: ActiveUserListener): () => void {
  _userListeners.add(listener)
  return () => { _userListeners.delete(listener) }
}

export function setActiveSession(session: ActiveSession | null): void {
  const previousUserId = _session?.userId ?? null
  _session = session
  const nextUserId = session?.userId ?? null
  if (previousUserId === nextUserId) return
  for (const listener of _userListeners) listener(nextUserId)
}

export function getActiveSession(): ActiveSession | null {
  return _session
}

/**
 * Actualiza solo el shiftId de la sesión activa.
 * Llamar cuando la cajera abre un turno.
 */
export function updateActiveShift(shiftId: string | null): void {
  if (_session) {
    _session = { ..._session, shiftId }
  }
}

/**
 * Actualiza el storeId de la sesión activa.
 * Llamar cuando el usuario selecciona un local tras el login.
 */
export function updateActiveStore(storeId: string): void {
  if (_session) {
    _session = { ..._session, storeId }
  }
}
