/**
 * Del catálogo del local a los PLUs que se mandan a la Systel.
 *
 * Mismo número de PLU que en la Kretz: el PLU del catálogo es el número en la
 * balanza y el código que sale en la etiqueta. Nombre a 18 letras (mayúsculas,
 * sin tildes), precio en pesos enteros, P o U según se venda por kilo o por unidad.
 * Un precio de $0 sí se manda, como en la Kretz.
 */

import type { ScalePlu } from '../scaleDriver'
import { SYSTEL_MAX_PLU_CODE, SYSTEL_MAX_PRICE } from './frame'
import { findSystelNameCollisions, normalizeSystelName } from './systelName'

export interface SystelCatalogItem {
  pluNumber: number
  name: string
  unit: 'kg' | 'unit'
  /** Precio vigente en el local, en pesos enteros. `null` = sin precio. */
  price: number | null
}

export type SystelSkipReason = 'no_price' | 'price_too_high' | 'bad_name' | 'bad_plu'

export interface SystelCatalogPlan {
  /** En el orden del catálogo, con el nombre como va a quedar en la balanza. */
  sendable: { plu: ScalePlu; catalogName: string }[]
  skipped: { pluNumber: number; name: string; reason: SystelSkipReason }[]
  /** Productos que en la balanza se verían con el mismo nombre. */
  collisions: { systelName: string; products: { pluNumber: number; name: string }[] }[]
}

export function planSystelCatalog(items: readonly SystelCatalogItem[]): SystelCatalogPlan {
  const sendable: SystelCatalogPlan['sendable'] = []
  const skipped: SystelCatalogPlan['skipped'] = []

  for (const item of items) {
    const base = { pluNumber: item.pluNumber, name: item.name }
    const systelName = normalizeSystelName(item.name)
    if (item.price === null) {
      skipped.push({ ...base, reason: 'no_price' })
    } else if (item.price < 0 || item.price > SYSTEL_MAX_PRICE || !Number.isInteger(item.price)) {
      skipped.push({ ...base, reason: 'price_too_high' })
    } else if (!Number.isInteger(item.pluNumber) || item.pluNumber < 1 || item.pluNumber > SYSTEL_MAX_PLU_CODE) {
      skipped.push({ ...base, reason: 'bad_plu' })
    } else if (systelName === '') {
      skipped.push({ ...base, reason: 'bad_name' })
    } else {
      sendable.push({
        catalogName: item.name,
        plu: {
          pluNumber: item.pluNumber,
          name: systelName,
          price: item.price,
          pluCode: item.pluNumber,
          saleType: item.unit === 'unit' ? 'unit' : 'weighed',
        },
      })
    }
  }

  const collisions = findSystelNameCollisions(
    sendable.map(s => ({ name: s.catalogName, pluNumber: s.plu.pluNumber })),
  ).map(c => ({
    systelName: c.systelName,
    products: c.items.map(i => ({ pluNumber: i.pluNumber, name: i.name })),
  }))

  return { sendable, skipped, collisions }
}
