/**
 * Respaldo de Firestore (solo lectura). No escribe ni borra nada en la nube.
 *
 * Guarda cada documento con sus campos tal como los devuelve Firestore
 * (con el tipo de cada valor), para poder restaurarlo exacto si hiciera falta.
 *
 * Uso, desde apps/desktop:
 *   node scripts/firestoreBackup.mjs --count   → solo cuenta (casi no gasta lecturas)
 *   node scripts/firestoreBackup.mjs           → descarga todo
 *
 * Queda en <raíz del repo>/backups/firestore-AAAA-MM-DD_HH-MM/ (carpeta fuera de git).
 * Plan Spark: cada documento descargado es una lectura (tope 50.000 por día).
 * Por eso primero cuenta y corta si pasa de MAX_READS sin `--force`.
 *
 * Login: el de Firebase CLI (`pnpm exec firebase login`).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const PROJECT_ID = 'arimark-7f418'
const ROOT = `projects/${PROJECT_ID}/databases/(default)/documents`
const API = 'https://firestore.googleapis.com/v1'
const PAGE_SIZE = 300
const MAX_READS = 15_000
const FIREBASE_TOOLS_CONFIG_CANDIDATES = [
  path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json'),
  path.join(os.homedir(), 'AppData', 'Roaming', 'configstore', 'firebase-tools.json'),
]

/** Colecciones de las reglas. Las que aparezcan además en la nube se suman solas. */
const KNOWN_COLLECTIONS = [
  'licenses', 'stores', 'installations', 'users', 'activity_log', 'catalog', 'revisions',
  'sync', 'shifts', 'sales', 'expenses', 'cebo', 'merch', 'vales', 'salaryPayments',
  'providers', 'providerDebtEvents', 'providerDebtCheckpoints', 'ceboEntries',
  'merchandiseIntakes', 'merchandiseIntakeRubros', 'providerPurchasePrices', 'employees',
  'attendance', 'employeeVales', 'stockCounts', 'orders', 'customers', 'customerDebtEvents',
  'customerDebtCheckpoints', 'debtCheckpointTails', 'ops', 'specialCustomers',
  'specialCustomerPrices', 'shiftRevisions', 'storeTransfers',
]

const args = new Set(process.argv.slice(2).filter(a => a !== '--'))
const countOnly = args.has('--count')
const force = args.has('--force')

function getAccessToken() {
  const configPath = FIREBASE_TOOLS_CONFIG_CANDIDATES.find(p => fs.existsSync(p))
  if (!configPath) throw new Error('No se encontró el login de Firebase. Corré `pnpm exec firebase login`.')
  const tokens = JSON.parse(fs.readFileSync(configPath, 'utf8')).tokens
  if (tokens?.access_token && tokens.expires_at && Date.now() < tokens.expires_at - 60_000) {
    return tokens.access_token
  }
  throw new Error('El login de Firebase está vencido. Corré `pnpm exec firebase projects:list` y reintentá.')
}

async function call(token, url, body) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status} — ${(await res.text()).slice(0, 400)}`)
  return res.json()
}

async function listCollectionIds(token, parent) {
  const ids = []
  let pageToken
  do {
    const body = await call(token, `${API}/${parent}:listCollectionIds`, { pageSize: 300, pageToken })
    ids.push(...(body.collectionIds ?? []))
    pageToken = body.nextPageToken
  } while (pageToken)
  return ids
}

/** Cuenta una colección en todos los niveles. Cuesta una lectura cada 1000 documentos. */
async function countGroup(token, collectionId) {
  const body = await call(token, `${API}/${ROOT}:runAggregationQuery`, {
    structuredAggregationQuery: {
      structuredQuery: { from: [{ collectionId, allDescendants: true }] },
      aggregations: [{ alias: 'n', count: {} }],
    },
  })
  return Number(body[0]?.result?.aggregateFields?.n?.integerValue ?? 0)
}

/** Todos los documentos de una colección, en cualquier nivel, de a páginas. */
async function readGroup(token, collectionId) {
  const docs = []
  let last = null
  for (;;) {
    const structuredQuery = {
      from: [{ collectionId, allDescendants: true }],
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: PAGE_SIZE,
      ...(last ? { startAt: { values: [{ referenceValue: last }], before: false } } : {}),
    }
    const rows = await call(token, `${API}/${ROOT}:runQuery`, { structuredQuery })
    const page = rows.filter(row => row.document).map(row => row.document)
    docs.push(...page)
    if (page.length < PAGE_SIZE) return docs
    last = page[page.length - 1].name
  }
}

/** `licenses/arimark-001/sync/s1/shifts/x/sales/y` → `licenses_{id}_sync_{id}_shifts_{id}_sales`. */
function collectionPattern(name) {
  const parts = name.slice(ROOT.length + 1).split('/')
  parts.pop()
  return parts.map((part, i) => (i % 2 === 1 ? '{id}' : part)).join('_')
}

function stamp() {
  const d = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`
}

async function main() {
  const token = getAccessToken()

  // Colecciones: las de las reglas más las que existan en la raíz y bajo cada licencia.
  const ids = new Set(KNOWN_COLLECTIONS)
  for (const id of await listCollectionIds(token, ROOT)) ids.add(id)
  const licenses = await call(token, `${API}/${ROOT}/licenses?pageSize=50&mask.fieldPaths=__name__`)
  for (const lic of licenses.documents ?? []) {
    for (const id of await listCollectionIds(token, lic.name)) ids.add(id)
  }

  const counts = {}
  let total = 0
  for (const id of [...ids].sort()) {
    const n = await countGroup(token, id)
    if (n > 0) counts[id] = n
    total += n
  }
  console.log('Documentos por colección (todos los niveles):')
  for (const [id, n] of Object.entries(counts)) console.log(`  ${id.padEnd(28)} ${n}`)
  console.log(`Total: ${total} lecturas para descargar todo.`)

  if (countOnly) return
  if (total > MAX_READS && !force) {
    console.log(`Son más de ${MAX_READS}. No descargo sin --force (cuidar el tope diario del plan Spark).`)
    process.exit(2)
  }

  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
  const outDir = path.join(repoRoot, 'backups', `firestore-${stamp()}`)
  fs.mkdirSync(outDir, { recursive: true })

  const byPattern = new Map()
  const seen = new Set()
  for (const id of Object.keys(counts)) {
    const docs = await readGroup(token, id)
    for (const doc of docs) {
      if (seen.has(doc.name)) continue
      seen.add(doc.name)
      const pattern = collectionPattern(doc.name)
      if (!byPattern.has(pattern)) byPattern.set(pattern, [])
      byPattern.get(pattern).push({
        path: doc.name.slice(ROOT.length + 1),
        createTime: doc.createTime,
        updateTime: doc.updateTime,
        fields: doc.fields ?? {},
      })
    }
    console.log(`  ${id}: ${docs.length} descargados`)
  }

  const manifest = { project: PROJECT_ID, takenAt: new Date().toISOString(), documents: seen.size, files: {} }
  for (const [pattern, docs] of [...byPattern.entries()].sort()) {
    const file = `${pattern}.json`
    fs.writeFileSync(path.join(outDir, file), JSON.stringify(docs, null, 1), 'utf8')
    manifest.files[file] = docs.length
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
  console.log(`Listo: ${seen.size} documentos en ${outDir}`)
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
