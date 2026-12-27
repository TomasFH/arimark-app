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
import { civilYmd, normalizeCatalogSearch, transferOccurredAt } from '@carniceria/shared'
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

/** Medias reses o delantero: el kilo de cada pieza, sin precio (lo anota un jefe). */
function piecesLine(name: 'Media res' | 'Delantero', weightsKg: number[]) {
  return { ...kgLine(undefined, name, 1, 0), catalogUnit: null, kg: null, weightsKg }
}

/** Pollo: cajones por precio, con el kilo de cada cajón. */
function chickenLine(cratesKg: number[], cratePrice: number) {
  return {
    ...kgLine(undefined, 'Pollo', 1, cratePrice),
    catalogUnit: 'unit' as const,
    purchasePackLabel: 'Cajón',
    kg: null,
    packCount: cratesKg.length,
    weightsKg: cratesKg,
    costUnit: 'pack' as const,
  }
}

const MEDIA_WEIGHTS = [104.5, 98, 112.35, 95.8, 101, 107.6, 99.25, 110, 93.4, 105.15]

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
    {
      label: 'Distribuidora: ocho productos en una visita',
      payload: {
        provider: '[dev] Distribuidora La Esquina',
        lines: Array.from({ length: 8 }, (_, i) => kgLine(product(6 + i), `Producto ${i + 1}`, 5 + i * 2.5, 6000 + i * 500)),
        amount: 0,
        acceptPriceUpdates: false,
      },
    },
    {
      label: 'Frigorífico: 7 medias reses',
      payload: { provider: '[dev] Frigorífico', visitKind: 'media_res', lines: [piecesLine('Media res', MEDIA_WEIGHTS.slice(0, 7))], acceptPriceUpdates: false },
    },
    {
      label: 'Frigorífico: 10 medias reses y 4 delanteros',
      payload: {
        provider: '[dev] Frigorífico',
        visitKind: 'media_res',
        lines: [piecesLine('Media res', MEDIA_WEIGHTS), piecesLine('Delantero', [64.5, 61.2, 66, 59.85])],
        acceptPriceUpdates: false,
      },
    },
    {
      label: 'Avícola: 12 cajones de pollo',
      payload: {
        provider: '[dev] Avícola',
        visitKind: 'chicken',
        lines: [chickenLine(Array.from({ length: 12 }, (_, i) => 18.5 + (i % 5) * 0.65), 52_000)],
        amount: 400_000,
        newDebtAmount: 224_000,
        acceptPriceUpdates: false,
      },
    },
  ]
  let visitsOk = 0
  for (const visit of visits) {
    const result = await api.confirmMerchVisit({ ...visit.payload, notes: '[dev] dato de prueba' })
    if (result.ok) visitsOk += 1
    else report.skipped.push(`Mercadería (${visit.label}): ${errorText(result)}`)
  }
  if (visitsOk > 0) report.done.push(`${visitsOk} visitas de mercadería, de 7 proveedores (con 7 y 10 medias reses)`)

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
    const names = ['Asado', 'Vacío', 'Pollo', 'Chorizo', 'Matambre', 'Bondiola', 'Costilla', 'Nalga', 'Milanesa de carne', 'Tapa de asado con hueso para parrilla']
    // El envío pide un producto del catálogo: el de ese nombre si está, y si no, otro cualquiera.
    const catalog = productsResult.ok ? productsResult.data.filter(p => !p.baseProductId) : []
    const sampleProduct = (index: number) => {
      const name = names[index % names.length]!
      return catalog.find(p => normalizeCatalogSearch(p.name) === normalizeCatalogSearch(name))
        ?? catalog[index % catalog.length]!
    }
    if (catalog.length === 0) report.skipped.push('Entre locales: no hay productos en el catálogo')
    // Cuántos productos lleva cada envío: de uno solo a ocho.
    const sizes = [3, 1, 5, 2, 8, 1, 4, 2, 6, 3, 1, 2]
    let transfersOk = 0
    let transferError = ''
    const shipments: Array<{ ids: string[]; quantities: number[] }> = []
    for (let i = 0; catalog.length > 0 && i < sizes.length; i++) {
      const outgoing = i % 2 === 0
      const items = Array.from({ length: sizes[i]! }, (_, k) => {
        const picked = sampleProduct(i + k)
        const crates = normalizeCatalogSearch(picked.name) === 'pollo'
        const byUnit = picked.unit === 'unit'
        return {
          productId: picked.id,
          quantity: crates ? 2 + k : byUnit ? 3 + ((i + k) % 10) : 3 + ((i + k) * 1.5) % 22,
          unit: crates ? 'cajon' as const : byUnit ? 'u' as const : 'kg' as const,
          estimatedValue: k % 4 === 3 ? null : 20_000 + (i + k) * 7_500,
        }
      })
      const result = await api.createStoreTransfer({
        items,
        fromStoreId: outgoing ? sessionStoreId : other.id,
        toStoreId: outgoing ? other.id : sessionStoreId,
        // La app guarda el envío como «medianoche del día» en hora de Argentina.
        occurredAt: transferOccurredAt(civilYmd(new Date(now.getTime() - (i % 6) * DAY_MS))) ?? '',
        notes: i % 3 === 0 ? '[dev] lo llevó el flete de la mañana' : '[dev] envío de prueba',
      })
      if (result.ok) {
        transfersOk += 1
        shipments.push({ ids: result.data.ids, quantities: items.map(item => item.quantity) })
      } else {
        transferError = errorText(result)
      }
    }
    // Cuatro ya llegaron (dos con diferencia) y uno se canceló; el resto, pendientes.
    for (const [index, difference] of [[1, 0], [2, 1], [3, 0], [8, 2]] as const) {
      const shipment = shipments[index]
      if (!shipment) continue
      const confirmed = await api.confirmStoreTransfer({
        items: shipment.ids.map((id, k) => ({
          id,
          receivedQuantity: k === 0 ? Math.max(0, shipment.quantities[k]! - difference) : shipment.quantities[k]!,
        })),
      })
      if (!confirmed.ok) transferError = errorText(confirmed)
    }
    if (shipments[4]) await api.cancelStoreTransfer({ ids: shipments[4].ids })
    if (transfersOk > 0) report.done.push(`${transfersOk} envíos entre locales, de 1 a 8 productos (pendientes, recibidos y uno cancelado)`)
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
      // De uno a cinco productos por vale.
      const items = Array.from({ length: 1 + i % 5 }, (_, k) => product(i + k)).flatMap((item, k) => {
        if (!item) return []
        const quantity = 0.5 + ((i + k) % 4) * 0.75
        const unitPrice = item.price ?? 0
        return [{ productId: item.id, productName: item.name, unit: 'kg' as const, quantity, unitPrice, subtotal: Math.round(quantity * unitPrice) }]
      })
      const result = withProducts && p
        ? await api.registerVale({
          employeeId: employee.id,
          amount: items.reduce((sum, item) => sum + item.subtotal, 0),
          description: '[dev] vale con productos',
          items,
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
