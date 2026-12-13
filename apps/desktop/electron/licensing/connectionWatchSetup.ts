/**
 * Arranca el vigía de conexión con lo que hace la app en cada cambio:
 *  - se corta: los saldos en vivo pasan a «sin confirmar»;
 *  - vuelve: la nube reconecta ya (sin esperar sus reintentos espaciados) y
 *    la sesión abierta sin internet se revalida en el momento.
 */
import { net } from 'electron'
import { getFirestore, disableNetwork, enableNetwork } from 'firebase/firestore'
import log from 'electron-log'
import { startConnectionWatch } from './connectionWatch'
import { markDebtBalanceLiveOffline } from './debtBalanceLive'
import { getFirebaseApp, isFirebaseAvailable } from './firebase'
import { notifyRenderer } from './notifyRenderer'
import { tickOfflineSessionWatch } from '../offlineSessionWatch'
import { IPC } from '../ipc/channels'

/** Apagar y prender la red de la nube reinicia sus reintentos: reconecta ya. */
async function reconnectFirestore(): Promise<void> {
  const db = getFirestore(getFirebaseApp())
  await disableNetwork(db)
  await enableNetwork(db)
  log.info('[connectionWatch] Nube reconectada')
}

export function startAppConnectionWatch(): void {
  startConnectionWatch({
    isOnline: () => (typeof net.isOnline === 'function' ? net.isOnline() : true),
    onOffline: () => {
      if (isFirebaseAvailable()) markDebtBalanceLiveOffline()
    },
    onOnline: async () => {
      if (!isFirebaseAvailable()) return
      void tickOfflineSessionWatch()
      await reconnectFirestore()
    },
    notify: online => notifyRenderer(IPC.CONNECTION_CHANGED, { online }),
  })
}
