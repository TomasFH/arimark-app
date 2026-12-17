// Solo lectura. Cuenta, por turno, cuántas ventas tienen totales de ticket escaneados.
// Uso (desde apps/desktop):  node scripts/contar-tickets.mjs 2026-12-16 2026-12-17
// Pide email y contraseña de un jefe en la terminal. No escribe nada en la nube.
import fs from 'node:fs'
import readline from 'node:readline/promises'
import { initializeApp } from 'firebase/app'
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import { getFirestore, collection, query, where, getDocs } from 'firebase/firestore'

const [from = '2026-12-16', to = '2026-12-17'] = process.argv.slice(2)
const env = Object.fromEntries(
  fs.readFileSync('.env.production', 'utf8').split(/\r?\n/)
    .filter(l => /^VITE_FIREBASE_/.test(l))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).trim()] }),
)
const tenant = JSON.parse(fs.readFileSync('config/business.json', 'utf8')).tenant_id

const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
})
const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
const email = await rl.question('Email de un jefe: ')
const password = await rl.question('Contraseña: ')
rl.close()
await signInWithEmailAndPassword(getAuth(app), email, password)
const db = getFirestore(app)

const stores = Object.fromEntries((await getDocs(collection(db, 'licenses', tenant, 'stores'))).docs
  .map(d => [d.id, d.data().name ?? d.id]))
const shifts = await getDocs(query(collection(db, 'licenses', tenant, 'shifts'),
  where('startedAt', '>=', `${from}T03:00:00.000Z`),
  where('startedAt', '<=', `${to}T23:59:59.999-03:00`)))

for (const s of shifts.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
  const sales = (await getDocs(query(collection(db, 'licenses', tenant, 'sales'), where('shiftId', '==', s.id))))
    .docs.map(d => d.data()).filter(v => v.status !== 'voided')
  const t = n => sales.filter(v => (Array.isArray(v.tickets) ? v.tickets.length : 0) === n).length
  const muchos = sales.filter(v => Array.isArray(v.tickets) && v.tickets.length >= 2).length
  console.log(`\n${new Date(s.startedAt).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })} · ${stores[s.storeId] ?? s.storeId} · ${s.shiftType} · ${s.cashierName ?? s.userId}`)
  console.log(`  Ventas: ${sales.length} · sin ningún total escaneado: ${t(0)} · con 1 total: ${t(1)} · con 2 o más: ${muchos}`)
}
process.exit(0)
