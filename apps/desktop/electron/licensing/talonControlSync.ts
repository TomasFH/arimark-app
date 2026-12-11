/**
 * El resumen del control de talones va a la ficha del turno en la nube:
 * `licenses/{tenantId}/shifts/{shiftId}`, campo `talonControl`.
 * Una escritura por control (y otra si se reabre y se vuelve a terminar).
 * No es plata de la ficha: las reglas lo dejan escribir aunque esté sellada.
 */
import { doc, getFirestore, setDoc } from 'firebase/firestore'
import log from 'electron-log'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { parseTalonSummary } from '@carniceria/shared'
import { getDb } from '../db/client'
import { shifts, talonControls } from '../db/schema'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'

export async function pushUnsyncedTalonControls(tenantId: string): Promise<void> {
  if (!isFirebaseAvailable()) return
  const db = getDb()
  const pending = db.select().from(talonControls)
    .where(and(isNull(talonControls.syncedAt), isNotNull(talonControls.summaryJson)))
    .all()
  if (pending.length === 0) return
  const firestore = getFirestore(getFirebaseApp())
  for (const row of pending) {
    const summary = parseTalonSummary(row.summaryJson)
    if (!summary) continue
    // Si el turno es de esta PC y todavía no subió, se espera: no se crea una ficha a medias.
    const local = db.select({ syncedAt: shifts.syncedAt }).from(shifts).where(eq(shifts.id, row.shiftId)).get()
    if (local && !local.syncedAt) continue
    try {
      await setDoc(doc(firestore, 'licenses', tenantId, 'shifts', row.shiftId), { talonControl: summary }, { merge: true })
      db.update(talonControls).set({ syncedAt: new Date().toISOString() })
        .where(eq(talonControls.shiftId, row.shiftId)).run()
    } catch (err) {
      log.error('[talonControlSync] No se pudo subir el control de talones', { shiftId: row.shiftId, err })
    }
  }
}
