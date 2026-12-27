import { describe, expect, it } from 'vitest'
import {
  computeMerchVisitCorrection,
  merchSnapshotToFormLine,
  merchVisitLineChanges,
  visitOldDebtByStore,
  visitOldDebtTotal,
  type VisitDebtEventRef,
} from '../merchVisitCorrection'
import {
  merchFormLineToDraft,
  resolveMerchVisitLine,
  type MerchVisitLineDraft,
} from '../merchVisit'
import type { MerchIntakeLineSnapshot } from '../merchIntake'

function snapshot(draft: MerchVisitLineDraft): MerchIntakeLineSnapshot {
  const resolved = resolveMerchVisitLine(draft, { id: 'l1', sortOrder: 0 })
  if (!resolved.ok) throw new Error(resolved.error)
  return resolved.line
}

function roundTrip(line: MerchIntakeLineSnapshot): MerchIntakeLineSnapshot {
  const draft = merchFormLineToDraft(merchSnapshotToFormLine(line))
  if ('error' in draft) throw new Error(draft.error)
  return snapshot(draft)
}

const base: MerchVisitLineDraft = {
  productId: null,
  name: 'Producto',
  catalogUnit: null,
  purchasePackLabel: null,
  purchasePackContents: null,
  kg: null,
  packCount: null,
  count: null,
  weightsKg: [],
  unitCost: 0,
}

const cases: Array<[string, MerchVisitLineDraft]> = [
  ['por kilo', { ...base, name: 'Vacío', productId: 'p-1', catalogUnit: 'kg', kg: 12.345, unitCost: 8500.5 }],
  ['por unidad', { ...base, name: 'Chorizo', catalogUnit: 'unit', count: 40, unitCost: 1200 }],
  ['cajón con unidades', { ...base, name: 'Huevos', catalogUnit: 'unit', purchasePackLabel: 'Maple', purchasePackContents: 30, packCount: 3, unitCost: 4500 }],
  ['pollo, un kilo por cajón', { ...base, name: 'Pollo', costUnit: 'pack', weighMode: 'each', packCount: 2, weightsKg: [18.2, 19.4], unitCost: 52000 }],
  ['pollo, peso total', { ...base, name: 'Pollo', costUnit: 'pack', weighMode: 'total', packCount: 3, weightsKg: [55.6], unitCost: 51000 }],
  ['bolsas con kilos', { ...base, name: 'Patitas', productId: 'p-2', costUnit: 'pack', purchasePackLabel: 'Bolsa', packCount: 3, packKg: 2.5, unitCost: 12000 }],
  ['bolsas pesadas juntas', { ...base, name: 'Patitas', productId: 'p-2', costUnit: 'pack', purchasePackLabel: 'Bolsa', weighMode: 'total', packCount: 3, packKg: 5, weightsKg: [14.8], unitCost: 12000 }],
  ['bolsas sin kilos', { ...base, name: 'Patitas', productId: 'p-2', costUnit: 'pack', purchasePackLabel: 'Bolsa', packCount: 3, unitCost: 12000 }],
  ['piezas con precio por kilo', { ...base, name: 'Cerdo', weightsKg: [40.5, 38], unitCost: 3000, moneyRole: 'payable' }],
  ['media res con entrega pagada', { ...base, name: 'Media res', weightsKg: [110, 112], deliveryPaid: 950000 }],
  ['delantero sin precio', { ...base, name: 'Delantero', weightsKg: [60] }],
  ['no se vende', { ...base, name: 'Pan rallado', catalogUnit: 'kg', kg: 5, unitCost: 1500, notForSale: true }],
]

describe('merchSnapshotToFormLine', () => {
  it.each(cases)('%s: vuelve a dar el mismo renglón', (_label, draft) => {
    const original = snapshot(draft)
    const again = roundTrip(original)
    expect(again).toMatchObject({
      template: original.template,
      costTotal: original.costTotal,
      count: original.count,
      netKg: original.netKg,
      weightsKg: original.weightsKg,
      costUnit: original.costUnit,
      unitCost: original.unitCost,
      packCount: original.packCount,
      packKg: original.packKg,
      packLabel: original.packLabel,
      moneyRole: original.moneyRole,
      notForSale: original.notForSale,
      productId: original.productId,
      rubroName: original.rubroName,
    })
  })
})

describe('computeMerchVisitCorrection', () => {
  const before = { paidAmount: 800_000, debtAmount: 200_000, paymentChannel: 'cash' as const }

  it('baja el total: la deuda baja y la caja no cambia si lo pagado sigue igual', () => {
    expect(computeMerchVisitCorrection({ before, newTotal: 950_000, newPaid: 800_000 })).toEqual({
      ok: true, paidAmount: 800_000, debtAmount: 150_000, overpaidAmount: 0, debtDelta: -50_000, oldDebtDelta: 0, cashDelta: 0,
    })
  })

  it('cambia lo pagado: la caja se mueve por la diferencia', () => {
    expect(computeMerchVisitCorrection({ before, newTotal: 1_000_000, newPaid: 900_000 })).toEqual({
      ok: true, paidAmount: 900_000, debtAmount: 100_000, overpaidAmount: 0, debtDelta: -100_000, oldDebtDelta: 0, cashDelta: 100_000,
    })
  })

  it('anular deja todo en cero y devuelve lo pagado', () => {
    expect(computeMerchVisitCorrection({ before, newTotal: 0, newPaid: 0 })).toEqual({
      ok: true, paidAmount: 0, debtAmount: 0, overpaidAmount: 0, debtDelta: -200_000, oldDebtDelta: 0, cashDelta: -800_000,
    })
  })

  it('pagado por digital no mueve la caja', () => {
    const result = computeMerchVisitCorrection({
      before: { ...before, paymentChannel: 'digital' }, newTotal: 1_000_000, newPaid: 1_000_000,
    })
    expect(result).toMatchObject({ ok: true, cashDelta: 0, debtDelta: -200_000 })
  })

  it('si lo entregado supera el total corregido, el resto queda a favor y la caja no cambia', () => {
    // Se cargó $1.000.000 pagando $800.000; en realidad eran $700.000.
    expect(computeMerchVisitCorrection({ before, newTotal: 700_000, newPaid: 800_000 })).toEqual({
      ok: true, paidAmount: 700_000, debtAmount: 0, overpaidAmount: 100_000, debtDelta: -300_000, oldDebtDelta: 0, cashDelta: 0,
    })
  })

  it('una segunda corrección tiene en cuenta lo que ya había quedado a favor', () => {
    const afterFirst = { paidAmount: 700_000, debtAmount: 0, overpaidAmount: 100_000, paymentChannel: 'cash' as const }
    // Ahora resulta que eran $750.000: queda $50.000 a favor, no $150.000.
    expect(computeMerchVisitCorrection({ before: afterFirst, newTotal: 750_000, newPaid: 800_000 })).toEqual({
      ok: true, paidAmount: 750_000, debtAmount: 0, overpaidAmount: 50_000, debtDelta: 50_000, oldDebtDelta: 0, cashDelta: 0,
    })
  })

  it('no acepta montos negativos', () => {
    expect(computeMerchVisitCorrection({ before, newTotal: 500_000, newPaid: -1 }).ok).toBe(false)
  })
})

describe('pago de deuda anterior al corregir', () => {
  const before = { paidAmount: 800_000, debtAmount: 200_000, oldDebtPaid: 50_000, paymentChannel: 'cash' as const }

  it('bajarlo devuelve la diferencia a la caja y no toca la deuda de la visita', () => {
    expect(computeMerchVisitCorrection({ before, newTotal: 1_000_000, newPaid: 800_000, newOldDebtPaid: 20_000 }))
      .toMatchObject({ ok: true, debtDelta: 0, oldDebtDelta: -30_000, cashDelta: -30_000 })
  })

  it('sin el campo, el pago de deuda anterior no cambia', () => {
    expect(computeMerchVisitCorrection({ before, newTotal: 1_000_000, newPaid: 800_000 }))
      .toMatchObject({ ok: true, oldDebtDelta: 0, cashDelta: 0 })
  })

  it('por digital no mueve la caja', () => {
    expect(computeMerchVisitCorrection({
      before: { ...before, paymentChannel: 'digital' }, newTotal: 1_000_000, newPaid: 800_000, newOldDebtPaid: 90_000,
    })).toMatchObject({ ok: true, oldDebtDelta: 40_000, cashDelta: 0 })
  })

  it('no acepta un pago negativo', () => {
    expect(computeMerchVisitCorrection({ before, newTotal: 1_000_000, newPaid: 800_000, newOldDebtPaid: -1 }).ok).toBe(false)
  })
})

describe('visitOldDebtByStore', () => {
  const ev = (partial: Partial<VisitDebtEventRef>): VisitDebtEventRef => ({
    type: 'payment', amount: 0, storeId: 'cam', correctsIntakeId: null, correctsOldDebt: false, ...partial,
  })

  it('suma los pagos y sus correcciones; ignora la deuda y las correcciones de mercadería', () => {
    const events = [
      ev({ type: 'debt', amount: 200_000 }),
      ev({ amount: 50_000 }),
      ev({ amount: 10_000, storeId: 'sm' }),
      ev({ amount: 30_000, correctsIntakeId: 'v1' }),
      ev({ type: 'debt', amount: 20_000, correctsIntakeId: 'v1', correctsOldDebt: true }),
      ev({ amount: 5_000, correctsIntakeId: 'v1', correctsOldDebt: true }),
    ]
    expect(Object.fromEntries(visitOldDebtByStore(events))).toEqual({ cam: 35_000, sm: 10_000 })
    expect(visitOldDebtTotal(events)).toBe(45_000)
  })
})

describe('merchVisitLineChanges', () => {
  const vacio = snapshot({ ...base, name: 'Vacío', productId: 'p-1', catalogUnit: 'kg', kg: 10, unitCost: 8000 })
  const chorizo = snapshot({ ...base, name: 'Chorizo', catalogUnit: 'unit', count: 40, unitCost: 1200 })
  const pan = snapshot({ ...base, name: 'Pan rallado', catalogUnit: 'kg', kg: 5, unitCost: 1500 })

  it('marca lo que cambió, lo nuevo y lo que se sacó', () => {
    const vacioMenos = snapshot({ ...base, name: 'Vacío', productId: 'p-1', catalogUnit: 'kg', kg: 8, unitCost: 8000 })
    const changes = merchVisitLineChanges([vacio, chorizo], [vacioMenos, pan])
    expect(changes.map(change => change.kind)).toEqual(['changed', 'added', 'removed'])
    expect(changes[0]).toMatchObject({ kind: 'changed', before: { costTotal: 80_000 }, line: { costTotal: 64_000 } })
    expect(changes[2]).toMatchObject({ kind: 'removed', before: { rubroName: 'Chorizo' } })
  })

  it('lo que no cambió queda igual', () => {
    expect(merchVisitLineChanges([vacio, chorizo], [vacio, chorizo]).map(change => change.kind))
      .toEqual(['same', 'same'])
  })

  it('anulada: todo lo de antes queda tachado', () => {
    expect(merchVisitLineChanges([vacio, chorizo], []).map(change => change.kind))
      .toEqual(['removed', 'removed'])
  })
})
