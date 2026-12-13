import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  runTransaction,
  serverTimestamp,
  type DocumentReference,
} from 'firebase/firestore'
import { firebaseApp, LICENSE_KEY } from '../firebase'
import {
  DEBT_CHECKPOINT_TAILS_COL,
  debtCheckpointDocId,
  planDebtEventUpload,
  type DebtCheckpointKind,
  type DebtEventUploadPlan,
} from '@carniceria/shared'

const firestore = getFirestore(firebaseApp)

export function debtEventServerTimestampFields(): { createdAtServer: ReturnType<typeof serverTimestamp> } {
  return { createdAtServer: serverTimestamp() }
}

/**
 * Sube un movimiento de deuda una sola vez (una lectura por movimiento).
 * Si ya está en la nube no se toca: volver a ponerle la hora de llegada
 * lo haría contar otra vez en el corte. Misma regla que la PC.
 */
export async function writeDebtEventOnce(
  ref: DocumentReference,
  payload: Record<string, unknown>,
): Promise<DebtEventUploadPlan> {
  const snap = await getDoc(ref)
  const plan = planDebtEventUpload(snap.exists() ? snap.data() as Record<string, unknown> : undefined)
  if (plan === 'create') {
    await setDoc(ref, { ...payload, ...debtEventServerTimestampFields() })
  } else if (plan === 'stamp') {
    await updateDoc(ref, debtEventServerTimestampFields())
  }
  return plan
}

export async function touchDebtCheckpointTail(input: {
  kind: DebtCheckpointKind
  entityId: string
  storeId: string
}): Promise<void> {
  if (!input.entityId || !input.storeId) return
  const ref = doc(
    firestore,
    'licenses',
    LICENSE_KEY,
    DEBT_CHECKPOINT_TAILS_COL,
    debtCheckpointDocId(input.entityId, input.storeId),
  )
  await runTransaction(firestore, async tx => {
    const snap = await tx.get(ref)
    const payload: Record<string, unknown> = {
      kind: input.kind,
      entityId: input.entityId,
      storeId: input.storeId,
      lastEventAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }
    if (!snap.exists() || snap.data()?.['firstEventAt'] == null) {
      payload['firstEventAt'] = serverTimestamp()
    }
    tx.set(ref, payload, { merge: true })
  })
}
