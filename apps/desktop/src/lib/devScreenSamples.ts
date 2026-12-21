/**
 * Datos de prueba para las pantallas — SOLO desarrollo (panel «DEV — SANDBOX»).
 *
 * Carga lo mismo que cargaría una cajera, por los mismos caminos de la app
 * (`window.hw`), así los datos quedan igual que los reales: visitas de mercadería
 * con deuda (Mercadería recibida y Proveedores), entregas de sebo, envíos entre
 * locales y vales. En modo dev la nube está apagada: todo queda en esta PC.
 * Cada parte que no se puede (por ejemplo, falta un segundo local) se saltea y
 * se informa; el resto se carga igual. Todo lleva «[dev]» en el nombre o la nota.
 */
import { civilYmd, transferOccurredAt } from '@carniceria/shared'
import type { HwApi, ProductRow } from '../types/hw-api'

export type DevScreensApi = Pick<HwApi,
  | 'getProducts'
  | 'getStores'
  | 'createStore'
  | 'confirmMerchVisit'
  | 'settleProviderDebt'
  | 'listProviders'
  | 'registerCebo'
  | 'createStoreTransfer'
  | 'confirmStoreTransfer'
  | 'cancelStoreTransfer'
  | 'listEmployees'
  | 'createEmployee'
  | 'registerVale'
>

export interface DevScreensReport {
  done: string[]
  skipped: string[]
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Un renglón de visita «por kilo», igual al que arma el formulario. */
function kgLine(product: ProductRow | undefined, fallbackName: string, kg: number, unitCost: number) {
  return {
    productId: product?.id ?? null,
    name: product?.name ?? fallbackName,
    catalogUnit: 'kg' as const,
    purchasePackLabel: null,
    purchasePackContents: null,
    kg,
    packCount: null,
    count: null,
    weightsKg: [],
    unitCost,
  }
}

function errorText(result: { ok: boolean; error?: string }): string {
  return result.ok ? '' : (result.error ?? 'error sin detalle')
}

export async function seedDevScreens(api: DevScreensApi, sessionStoreId: string, now = new Date()): Promise<DevScreensReport> {
  const report: DevScreensReport = { done: [], skipped: [] }
  const productsResult = await api.getProducts()
  const kgProducts = productsResult.ok ? productsResult.data.filter(p => p.unit === 'kg' && (p.price ?? 0) > 0) : []
  const product = (index: number) => kgProducts.length > 0 ? kgProducts[index % kgProducts.length] : undefined

  // ── Mercadería recibida y Proveedores ─────────────────────────────────────
  // El caso de Guido: deuda vieja, trae mercadería y paga más de lo que trajo.
  const visits: Array<{ label: string; payload: Parameters<DevScreensApi['confirmMerchVisit']>[0] }> = [
    {
      label: 'Oso: visita pagada entera',
      payload: { provider: '[dev] Oso', lines: [kgLine(product(0), 'Bondiola', 5, 4800)], amount: 24_000, acceptPriceUpdates: false },
    },
    {
      label: 'Guido: mercadería a cuenta (deuda vieja)',
      payload: { provider: '[dev] Guido', lines: [kgLine(product(1), 'Asado', 200, 12_203.46)], amount: 0, newDebtAmount: 2_440_692, acceptPriceUpdates: false },
    },
    {
      label: 'Guido: trae $1.187.300 y paga $1.300.000',
      payload: { provider: '[dev] Guido', lines: [kgLine(product(2), 'Vacío', 100, 11_873)], amount: 1_187_300, paysOldDebt: 112_700, acceptPriceUpdates: false },
    },
    {
      label: 'Pollería: paga una parte y queda debiendo',
      payload: { provider: '[dev] Pollería Norte', lines: [kgLine(product(3), 'Pollo', 60, 5000)], amount: 100_000, newDebtAmount: 200_000, acceptPriceUpdates: false },
    },
    {
      label: 'Fiambres: todo a cuenta',
      payload: { provider: '[dev] Fiambres Sur', lines: [kgLine(product(4), 'Chorizo', 30, 6500)], amount: 0, newDebtAmount: 195_000, acceptPriceUpdates: false },
    },
    {
      label: 'Fiambres: otra visita pagada por digital',
      payload: { provider: '[dev] Fiambres Sur', lines: [kgLine(product(5), 'Morcilla', 15, 4200)], amount: 63_000, paymentChannel: 'digital', acceptPriceUpdates: false },
    },
  ]
  let visitsOk = 0
  for (const visit of visits) {
    const result = await api.confirmMerchVisit({ ...visit.payload, notes: '[dev] dato de prueba' })
    if (result.ok) visitsOk += 1
    else report.skipped.push(`Mercadería (${visit.label}): ${errorText(result)}`)
  }
  if (visitsOk > 0) report.done.push(`${visitsOk} visitas de mercadería, de 4 proveedores`)

  const providersResult = await api.listProviders()
  const fiambres = providersResult.ok ? providersResult.data.find(p => p.name === '[dev] Fiambres Sur') : undefined
  if (fiambres) {
    const settle = await api.settleProviderDebt({ providerId: fiambres.id, amount: 50_000 })
    if (settle.ok) report.done.push('un pago de deuda suelto (Saldar) a Fiambres')
    else report.skipped.push(`Saldar a Fiambres: ${errorText(settle)}`)
  }

  // ── Sebo y huesos ─────────────────────────────────────────────────────────
  let ceboOk = 0
  let ceboError = ''
  for (let i = 0; i < 18; i++) {
    const withMoney = i % 4 === 0
    const result = await api.registerCebo({
      quantityKg: 8 + (i * 3.7) % 25,
      bonesKg: i % 3 === 0 ? 4 + (i % 5) : 0,
      notes: `[dev] entrega ${i + 1}`,
      ...(withMoney ? { amount: 5000 + i * 500, paymentMethod: 'cash' as const } : {}),
    })
    if (result.ok) ceboOk += 1
    else ceboError = errorText(result)
  }
  if (ceboOk > 0) report.done.push(`${ceboOk} entregas de sebo y huesos`)
  if (ceboError) report.skipped.push(`Sebo: ${ceboError}`)

  // ── Entre locales ─────────────────────────────────────────────────────────
  const storesResult = await api.getStores()
  let stores = storesResult.ok ? storesResult.data : []
  let other = stores.find(s => s.id !== sessionStoreId)
  if (!other) {
    const created = await api.createStore({ name: '[dev] Otro local' })
    if (created.ok) {
      other = created.data
      stores = [...stores, created.data]
      report.done.push('un segundo local, «[dev] Otro local»')
    } else {
      report.skipped.push(`Entre locales: hace falta un segundo local y no se pudo crear (${errorText(created)}). Entrá como jefe para crearlo.`)
    }
  }
  if (other) {
    const names = ['Asado', 'Vacío', 'Pollo', 'Chorizo', 'Matambre', 'Bondiola', 'Costilla', 'Nalga']
    let transfersOk = 0
    let transferError = ''
    const ids: string[] = []
    for (let i = 0; i < 14; i++) {
      const outgoing = i % 2 === 0
      const result = await api.createStoreTransfer({
        productName: names[i % names.length]!,
        quantity: i % 5 === 0 ? 2 : 3 + (i * 1.5) % 12,
        unit: i % 5 === 0 ? 'cajon' : 'kg',
        fromStoreId: outgoing ? sessionStoreId : other.id,
        toStoreId: outgoing ? other.id : sessionStoreId,
        // La app guarda el envío como «medianoche del día» en hora de Argentina.
        occurredAt: transferOccurredAt(civilYmd(new Date(now.getTime() - (i % 6) * DAY_MS))) ?? '',
        notes: '[dev] envío de prueba',
        estimatedValue: 20_000 + i * 7_500,
      })
      if (result.ok) {
        transfersOk += 1
        ids.push(result.data.id)
      } else {
        transferError = errorText(result)
      }
    }
    // Algunos quedan recibidos (uno con diferencia) y uno cancelado; el resto, pendientes.
    if (ids[1]) await api.confirmStoreTransfer({ id: ids[1], receivedQuantity: 4.5 })
    if (ids[3]) await api.confirmStoreTransfer({ id: ids[3], receivedQuantity: 1 })
    if (ids[4]) await api.cancelStoreTransfer({ id: ids[4] })
    if (transfersOk > 0) report.done.push(`${transfersOk} envíos entre locales (pendientes, recibidos y uno cancelado)`)
    if (transferError) report.skipped.push(`Entre locales: ${transferError}`)
  }

  // ── Vales ─────────────────────────────────────────────────────────────────
  const employeesResult = await api.listEmployees()
  const employees = employeesResult.ok ? [...employeesResult.data] : []
  for (const name of ['[dev] Mauri', '[dev] Lucho']) {
    if (employees.length >= 2) break
    const created = await api.createEmployee({ name, weeklyWage: 250_000, kind: 'butcher', homeStoreId: sessionStoreId })
    if (created.ok) employees.push(created.data)
    else {
      report.skipped.push(`Vales: hacen falta empleados y no se pudieron crear (${errorText(created)}). Entrá como jefe para crearlos.`)
      break
    }
  }
  let valesOk = 0
  let valeError = ''
  for (const employee of employees.slice(0, 2)) {
    for (let i = 0; i < 12; i++) {
      const p = product(i)
      const withProducts = p && i % 3 !== 0
      const quantity = 0.5 + (i % 4) * 0.75
      const subtotal = p ? Math.round(quantity * (p.price ?? 0)) : 0
      const result = withProducts && p
        ? await api.registerVale({
          employeeId: employee.id,
          amount: subtotal,
          description: '[dev] vale con productos',
          items: [{ productId: p.id, productName: p.name, unit: 'kg', quantity, unitPrice: p.price ?? 0, subtotal }],
        })
        : await api.registerVale({ employeeId: employee.id, amount: 5_000 + i * 2_500, description: '[dev] adelanto en efectivo' })
      if (result.ok) valesOk += 1
      else valeError = errorText(result)
    }
  }
  if (valesOk > 0) report.done.push(`${valesOk} vales de empleados`)
  if (valeError) report.skipped.push(`Vales: ${valeError}`)

  return report
}
