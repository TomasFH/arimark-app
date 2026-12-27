/**
 * Lo que necesita el formulario de una visita de proveedor: los productos del
 * local y lo que se le compró a ese proveedor la última vez.
 * Lo usan la visita nueva y la corrección de una visita confirmada.
 */
import { useEffect, useState } from 'react'
import { productsForCatalogIntake } from '@carniceria/shared'
import type { PurchaseMemoryMap, VisitCatalogProduct } from '../routes/ProviderVisitMerchBlock'

/** Productos activos y a la venta del local, para elegir en la visita. */
export function useVisitCatalog(storeId: string): VisitCatalogProduct[] {
  const [catalog, setCatalog] = useState<VisitCatalogProduct[]>([])
  useEffect(() => {
    if (!storeId) return
    let alive = true
    void window.hw.getAllProducts(storeId).then(r => {
      if (!alive || !r.ok) return
      setCatalog(productsForCatalogIntake(r.data.filter(p => p.active && p.available)).map(p => ({
        id: p.id,
        name: p.name,
        unit: p.unit,
        pluNumber: p.pluNumber,
        purchasePackLabel: p.purchasePackLabel,
        purchasePackContents: p.purchasePackContents,
      })))
    })
    return () => { alive = false }
  }, [storeId])
  return catalog
}

/** Último precio de compra de cada producto a ese proveedor. Vacío sin proveedor. */
export function usePurchaseMemory(providerId: string | null): PurchaseMemoryMap {
  const [memory, setMemory] = useState<PurchaseMemoryMap>({})
  useEffect(() => {
    if (!providerId) {
      setMemory({})
      return
    }
    let alive = true
    void window.hw.getProviderPurchasePrices({ providerId }).then(r => {
      if (!alive || !r.ok) return
      const map: PurchaseMemoryMap = {}
      for (const row of r.data) {
        map[row.productKey] = {
          unitCost: row.unitCost,
          costUnit: row.costUnit,
          packContents: row.packContents ?? null,
          packKg: row.packKg ?? null,
          packLabel: row.packLabel ?? null,
          weighMode: row.weighMode ?? null,
          name: row.name,
          notForSale: row.notForSale,
        }
      }
      setMemory(map)
    })
    return () => { alive = false }
  }, [providerId])
  return memory
}
