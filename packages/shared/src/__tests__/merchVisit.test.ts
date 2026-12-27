import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAPLE_PACK_CONTENTS,
  coerceMerchVisitKind,
  coerceProviderIntakeKind,
  emptyChickenFormLine,
  emptyMediaResFormLine,
  emptyMerchVisitFormLine,
  formatMerchCostUnit,
  formatMerchVisitQty,
  formatPackKgTotal,
  formatRecallCostUnit,
  formatWeighMode,
  formatPurchaseUnitCostInput,
  lineCostTotal,
  merchFormLineToDraft,
  merchProductKey,
  merchVisitReceiptItems,
  merchVisitTotal,
  parseMerchVisitFormLines,
  purchasePriceChanges,
  purchaseRecallChanges,
  resolveMerchVisitLine,
  type MerchVisitFormLine,
} from '../merchVisit'
import { merchLineToFirestore, packLabelPlural, parseMerchLineSnapshot, type MerchIntakeLineSnapshot } from '../merchIntake'

describe('merchVisit', () => {
  it('bondiola: kilos × último costo', () => {
    const r = resolveMerchVisitLine({
      productId: 'prod-bondiola',
      name: 'Bondiola',
      catalogUnit: 'kg',
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: 5,
      packCount: null,
      count: null,
      weightsKg: [],
      unitCost: 4800,
    }, { id: 'l1', sortOrder: 0 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.line.costTotal).toBe(24000)
    expect(r.line.netKg).toBe(5)
    expect(r.line.costUnit).toBe('kg')
    expect(r.line.productId).toBe('prod-bondiola')
  })

  it('maple: 3 cajones × 12 maples y precio por cajón', () => {
    const r = resolveMerchVisitLine({
      productId: 'prod-maple',
      name: 'Maple',
      catalogUnit: 'unit',
      purchasePackLabel: 'Cajón',
      purchasePackContents: DEFAULT_MAPLE_PACK_CONTENTS,
      kg: null,
      packCount: 3,
      count: null,
      weightsKg: [],
      unitCost: 9000,
    }, { id: 'l1', sortOrder: 0 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.line.packCount).toBe(3)
    expect(r.line.unitCount).toBe(36)
    expect(r.line.costTotal).toBe(27000)
    expect(r.line.costUnit).toBe('pack')
    expect(r.line.netKg).toBeNull()
  })

  it('media res: kilos de cada pieza, sin cobrar por kg', () => {
    const r = resolveMerchVisitLine({
      productId: null,
      name: 'Media res',
      catalogUnit: null,
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: null,
      packCount: null,
      count: null,
      weightsKg: [100, 98],
      unitCost: 0,
    }, { id: 'l1', sortOrder: 0 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.line.count).toBe(2)
    expect(r.line.netKg).toBe(198)
    expect(r.line.costTotal).toBe(0)
    expect(r.line.rubroId).toBe('custom:media res')
  })

  it('delantero: piezas y kilos, sin precio y fuera de la media res', () => {
    const r = resolveMerchVisitLine({
      productId: null,
      name: 'Delantero',
      catalogUnit: null,
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: null,
      packCount: null,
      count: 1,
      weightsKg: [64.5],
      unitCost: 0,
      moneyRole: 'none',
    }, { id: 'l1', sortOrder: 0 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.line.rubroId).toBe('custom:delantero')
    expect(r.line.count).toBe(1)
    expect(r.line.netKg).toBe(64.5)
    expect(r.line.costTotal).toBe(0)
    expect(r.line.moneyRole).toBe('none')
  })

  it('pollo: kilos por cajón y precio por cajón, no por kg', () => {
    const r = resolveMerchVisitLine({
      productId: null,
      name: 'Pollo',
      catalogUnit: 'unit',
      purchasePackLabel: 'Cajón',
      purchasePackContents: null,
      kg: null,
      packCount: 2,
      count: null,
      weightsKg: [18.5, 19],
      unitCost: 9000,
      costUnit: 'pack',
    }, { id: 'l1', sortOrder: 0 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.line.packCount).toBe(2)
    expect(r.line.count).toBe(2)
    expect(r.line.netKg).toBe(37.5)
    expect(r.line.costUnit).toBe('pack')
    expect(r.line.costTotal).toBe(18_000)
  })

  it('primera vez no lista cambio de precio; si cambia, sí', () => {
    expect(purchasePriceChanges(
      [{ productKey: 'p:1', name: 'Bondiola', unitCost: 4800 }],
      {},
    )).toEqual([])
    expect(purchasePriceChanges(
      [{ productKey: 'p:1', name: 'Bondiola', unitCost: 5000 }],
      { 'p:1': 4800 },
    )).toEqual([{ productKey: 'p:1', name: 'Bondiola', previous: 4800, next: 5000 }])
    expect(purchasePriceChanges(
      [{ productKey: 'p:1', name: 'Bondiola', unitCost: 4800 }],
      { 'p:1': 4800 },
    )).toEqual([])
  })

  it('clave de producto de catálogo vs nombre libre', () => {
    expect(merchProductKey('abc', 'Bondiola')).toBe('p:abc')
    expect(merchProductKey(null, 'Media Res')).toBe('c:media res')
  })

  it('acepta insumos como tipo de proveedor, no como visita de mercadería', () => {
    expect(coerceProviderIntakeKind('insumos')).toBe('insumos')
    expect(coerceProviderIntakeKind('catalog')).toBe('catalog')
    expect(coerceMerchVisitKind('insumos')).toBeNull()
    expect(coerceMerchVisitKind('chicken')).toBe('chicken')
  })

  it('total de la tanda suma renglones', () => {
    expect(merchVisitTotal([{ costTotal: 24000 }, { costTotal: 27000 }])).toBe(51000)
  })

  it('5 kg × $4800,50 redondea la línea al peso y conserva el unitario', () => {
    const r = resolveMerchVisitLine({
      productId: 'prod-bondiola',
      name: 'Bondiola',
      catalogUnit: 'kg',
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: 5,
      packCount: null,
      count: null,
      weightsKg: [],
      unitCost: 4800.5,
    }, { id: 'l1', sortOrder: 0 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.line.unitCost).toBe(4800.5)
    expect(r.line.costTotal).toBe(24003)
    expect(lineCostTotal('kg', 4800.5, 5)).toBe(24003)
  })

  it('3 cajones × $9000,40 redondea la línea al peso', () => {
    const r = resolveMerchVisitLine({
      productId: 'prod-maple',
      name: 'Maple',
      catalogUnit: 'unit',
      purchasePackLabel: 'Cajón',
      purchasePackContents: DEFAULT_MAPLE_PACK_CONTENTS,
      kg: null,
      packCount: 3,
      count: null,
      weightsKg: [],
      unitCost: 9000.4,
    }, { id: 'l1', sortOrder: 0 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.line.unitCost).toBe(9000.4)
    expect(r.line.costTotal).toBe(27001)
    expect(lineCostTotal('pack', 9000.4, 3)).toBe(27001)
  })

  it('no pierde centavos del unitario ni reescala un entero', () => {
    const noisy = resolveMerchVisitLine({
      productId: 'prod-bondiola',
      name: 'Bondiola',
      catalogUnit: 'kg',
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: 1,
      packCount: null,
      count: null,
      weightsKg: [],
      unitCost: 4800.505,
    }, { id: 'l1', sortOrder: 0 })
    expect(noisy.ok).toBe(true)
    if (!noisy.ok) return
    expect(noisy.line.unitCost).toBe(4800.51)

    const whole = resolveMerchVisitLine({
      productId: 'prod-maple',
      name: 'Maple',
      catalogUnit: 'unit',
      purchasePackLabel: 'Cajón',
      purchasePackContents: DEFAULT_MAPLE_PACK_CONTENTS,
      kg: null,
      packCount: 1,
      count: null,
      weightsKg: [],
      unitCost: 9000,
    }, { id: 'l2', sortOrder: 0 })
    expect(whole.ok).toBe(true)
    if (!whole.ok) return
    expect(whole.line.unitCost).toBe(9000)
    expect(whole.line.costTotal).toBe(9000)

    const draft = merchFormLineToDraft(emptyMerchVisitFormLine({
      name: 'Bondiola',
      catalogUnit: 'kg',
      kgRaw: '5',
      unitCostRaw: '4.800,50',
    }))
    expect(draft).toMatchObject({ unitCost: 4800.5 })
    expect(formatPurchaseUnitCostInput(4800.5)).toBe('4.800,50')
    expect(formatPurchaseUnitCostInput(9000)).toBe('9.000,00')
    expect(emptyChickenFormLine(9000.4).unitCostRaw).toBe('9.000,40')
  })

  it('kilos de 1.000 para arriba: el punto es de miles, no una coma', () => {
    const line = (kgRaw: string) => merchFormLineToDraft(emptyMerchVisitFormLine({
      name: 'Bondiola', catalogUnit: 'kg', kgRaw, unitCostRaw: '1.000',
    }))
    expect(line('1.250')).toMatchObject({ kg: 1250 })
    expect(line('1.250,5')).toMatchObject({ kg: 1250.5 })
    expect(line('12.500')).toMatchObject({ kg: 12500 })
    expect(line('1,25')).toMatchObject({ kg: 1.25 })
    expect(line('12.5')).toMatchObject({ kg: 12.5 })
    expect(line('0.490')).toMatchObject({ kg: 0.49 })
    const resolved = resolveMerchVisitLine(line('1.250') as Parameters<typeof resolveMerchVisitLine>[0], { id: 'l', sortOrder: 0 })
    expect(resolved.ok && resolved.line.costTotal).toBe(1_250_000)
  })

  it('cantidad del comprobante: pollo, maple, kg y media res', () => {
    const pollo = resolveMerchVisitLine({
      productId: null,
      name: 'Pollo',
      catalogUnit: 'unit',
      purchasePackLabel: 'Cajón',
      purchasePackContents: null,
      kg: null,
      packCount: 2,
      count: null,
      weightsKg: [18.5, 19],
      unitCost: 9000,
      costUnit: 'pack',
    }, { id: 'l1', sortOrder: 0 })
    expect(pollo.ok).toBe(true)
    if (!pollo.ok) return
    expect(formatMerchVisitQty(pollo.line)).toBe('2 cajones · 18,5 kg · 19 kg')
    expect(pollo.line.weighMode).toBe('each')

    const maple = resolveMerchVisitLine({
      productId: 'prod-maple',
      name: 'Maple',
      catalogUnit: 'unit',
      purchasePackLabel: 'Cajón',
      purchasePackContents: DEFAULT_MAPLE_PACK_CONTENTS,
      kg: null,
      packCount: 3,
      count: null,
      weightsKg: [],
      unitCost: 9000,
    }, { id: 'l1', sortOrder: 0 })
    expect(maple.ok).toBe(true)
    if (!maple.ok) return
    expect(formatMerchVisitQty(maple.line)).toBe('3 cajones')

    const bondiola = resolveMerchVisitLine({
      productId: 'prod-bondiola',
      name: 'Bondiola',
      catalogUnit: 'kg',
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: 5,
      packCount: null,
      count: null,
      weightsKg: [],
      unitCost: 4800,
    }, { id: 'l1', sortOrder: 0 })
    expect(bondiola.ok).toBe(true)
    if (!bondiola.ok) return
    expect(formatMerchVisitQty(bondiola.line)).toBe('5 kg')

    const media = resolveMerchVisitLine({
      productId: null,
      name: 'Media res',
      catalogUnit: null,
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: null,
      packCount: null,
      count: null,
      weightsKg: [100, 98],
      unitCost: 0,
    }, { id: 'l1', sortOrder: 0 })
    expect(media.ok).toBe(true)
    if (!media.ok) return
    expect(formatMerchVisitQty(media.line)).toBe('2 u · 198 kg')

    expect(merchVisitReceiptItems([{
      productId: null,
      name: 'Pollo',
      catalogUnit: 'unit',
      purchasePackLabel: 'Cajón',
      purchasePackContents: null,
      kg: null,
      packCount: 2,
      count: null,
      weightsKg: [18.5, 19],
      unitCost: 9000,
      costUnit: 'pack',
    }])).toEqual([{ name: 'Pollo', qty: '2 cajones · 18,5 kg · 19 kg' }])
  })

  it('pollo en peso total cobra los cajones y no exige un kilo por cajón', () => {
    const r = resolveMerchVisitLine({
      productId: 'prod-pollo',
      name: 'Pollo',
      catalogUnit: 'unit',
      purchasePackLabel: 'Cajón',
      purchasePackContents: null,
      kg: null,
      packCount: 3,
      count: null,
      weightsKg: [55],
      unitCost: 9000,
      costUnit: 'pack',
      weighMode: 'total',
    }, { id: 'l1', sortOrder: 0 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.line.costTotal).toBe(27_000)
    expect(r.line.netKg).toBe(55)
    expect(r.line.weighMode).toBe('total')
    expect(formatMerchVisitQty(r.line)).toBe('3 cajones · peso total 55 kg')
  })

  it('media res con precio arranca como costo informado y se paga si lo piden', () => {
    const informed = resolveMerchVisitLine({
      productId: null,
      name: 'Media res',
      catalogUnit: null,
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: null,
      packCount: null,
      count: null,
      weightsKg: [100],
      unitCost: 2500,
    }, { id: 'l1', sortOrder: 0 })
    expect(informed.ok).toBe(true)
    if (!informed.ok) return
    expect(informed.line.moneyRole).toBe('informed')
    expect(informed.line.costTotal).toBe(250_000)
    expect(merchVisitTotal([informed.line])).toBe(0)

    const payable = resolveMerchVisitLine({
      productId: null,
      name: 'Media res',
      catalogUnit: null,
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: null,
      packCount: null,
      count: null,
      weightsKg: [100],
      unitCost: 2500,
      moneyRole: 'payable',
    }, { id: 'l2', sortOrder: 0 })
    expect(payable.ok).toBe(true)
    if (!payable.ok) return
    expect(merchVisitTotal([payable.line, informed.line])).toBe(250_000)
  })

  it('no se vende suma y no es un producto', () => {
    const r = resolveMerchVisitLine({
      productId: null,
      name: 'Lavandina',
      catalogUnit: 'unit',
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: null,
      packCount: null,
      count: 2,
      weightsKg: [],
      unitCost: 1500,
      notForSale: true,
    }, { id: 'l1', sortOrder: 0 })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.line.notForSale).toBe(true)
    expect(r.line.productId).toBeNull()
    expect(r.line.costTotal).toBe(3000)
    expect(merchVisitTotal([r.line])).toBe(3000)
  })

  it('el recuerdo pregunta unidad, equivalencia y pesada, y avisa el duplicado', () => {
    expect(purchaseRecallChanges([
      {
        productKey: 'p:maple',
        name: 'Maple',
        unitCost: 9000,
        costUnit: 'pack',
        packContents: 12,
        weighMode: null,
      },
    ], {
      'p:maple': { unitCost: 9000, costUnit: 'unit', packContents: null, weighMode: null },
    })).toEqual([{
      productKey: 'p:maple',
      name: 'Maple',
      price: null,
      costUnit: { previous: 'unit', next: 'pack' },
      packContents: { previous: null, next: 12 },
      packKg: null,
      packLabel: null,
      weighMode: null,
      label: 'Cajón',
      previousLabel: 'Cajón',
      duplicate: false,
    }])
    expect(purchaseRecallChanges([
      { productKey: 'p:maple', name: 'Maple', unitCost: 9000, costUnit: 'pack', packContents: 12, weighMode: 'each' },
      { productKey: 'p:maple', name: 'Maple', unitCost: 8000, costUnit: 'pack', packContents: 12, weighMode: 'each' },
    ], {
      'p:maple': { unitCost: 9000, costUnit: 'pack', packContents: 12, weighMode: 'each' },
    })[0]?.duplicate).toBe(true)
  })

  it('la media res usa el monto de la entrega y sin monto queda sin precio', () => {
    const paidLine = emptyMediaResFormLine()
    paidLine.countRaw = '1'
    paidLine.weightRaws = ['100']
    paidLine.deliveryPaidRaw = '450.000'
    const paidDraft = merchFormLineToDraft(paidLine)
    expect(paidDraft).toMatchObject({ deliveryPaid: 450_000, unitCost: 0, moneyRole: 'informed' })
    if ('error' in paidDraft) return
    const paid = resolveMerchVisitLine(paidDraft, { id: 'p', sortOrder: 0 })
    expect(paid.ok).toBe(true)
    if (!paid.ok) return
    expect(paid.line.costTotal).toBe(450_000)
    expect(paid.line.unitCost).toBe(0)
    expect(paid.line.moneyRole).toBe('informed')
    expect(merchVisitTotal([paid.line])).toBe(0)

    const emptyLine = emptyMediaResFormLine()
    emptyLine.countRaw = '1'
    emptyLine.weightRaws = ['90']
    const emptyDraft = merchFormLineToDraft(emptyLine)
    expect(emptyDraft).toMatchObject({ deliveryPaid: null, moneyRole: 'none' })
    if ('error' in emptyDraft) return
    const unpriced = resolveMerchVisitLine(emptyDraft, { id: 'u', sortOrder: 0 })
    expect(unpriced.ok).toBe(true)
    if (!unpriced.ok) return
    expect(unpriced.line.costTotal).toBe(0)
    expect(unpriced.line.moneyRole).toBe('none')

    const perKg = resolveMerchVisitLine({
      productId: null,
      name: 'Media res',
      catalogUnit: null,
      purchasePackLabel: null,
      purchasePackContents: null,
      kg: null,
      packCount: null,
      count: null,
      weightsKg: [100],
      unitCost: 2000,
      moneyRole: 'informed',
    }, { id: 'k', sortOrder: 0 })
    expect(perKg.ok).toBe(true)
    if (!perKg.ok) return
    expect(perKg.line.costTotal).toBe(200_000)
  })
})

describe('envases con kilos (bolsas de patitas)', () => {
  /** Guido trae 3 bolsas de patitas de 5 kg, a $12.000 la bolsa. */
  function patitas(partial: Partial<MerchVisitFormLine> = {}): MerchVisitFormLine {
    return emptyMerchVisitFormLine({
      productId: 'prod-patitas',
      name: 'Patitas de pollo',
      catalogUnit: 'unit',
      costUnit: 'pack',
      purchasePackLabel: 'Bolsa',
      packCountRaw: '3',
      packKgRaw: '5',
      unitCostRaw: '12.000,00',
      moneyRole: 'payable',
      ...partial,
    })
  }

  function resolved(line: MerchVisitFormLine): MerchIntakeLineSnapshot {
    const draft = merchFormLineToDraft(line)
    if ('error' in draft) throw new Error(draft.error)
    const result = resolveMerchVisitLine(draft, { id: 'l1', sortOrder: 0 })
    if (!result.ok) throw new Error(result.error)
    return result.line
  }

  it('3 bolsas × 5 kg = 15 kg, y se paga por bolsa, no por kilo', () => {
    const line = resolved(patitas())
    expect(line).toMatchObject({
      packCount: 3, count: 3, packKg: 5, netKg: 15, packLabel: 'Bolsa',
      costUnit: 'pack', unitCost: 12_000, costTotal: 36_000, unitCount: null, weighMode: null, weightsKg: [],
    })
    expect(formatMerchVisitQty(line)).toBe('3 bolsas · 15 kg')
    expect(formatPackKgTotal(3, 5, 'Bolsa')).toBe('3 bolsas × 5 kg = 15 kg')
  })

  it('admite 2,5 kg por bolsa', () => {
    const line = resolved(patitas({ packKgRaw: '2,5' }))
    expect(line).toMatchObject({ packKg: 2.5, netKg: 7.5, costTotal: 36_000 })
    expect(formatPackKgTotal(3, 2.5, 'Bolsa')).toBe('3 bolsas × 2,5 kg = 7,5 kg')
    // Suma sin restos de coma flotante.
    expect(resolved(patitas({ packKgRaw: '0,1' })).netKg).toBe(0.3)
  })

  it('el peso total pisa la cuenta de los kilos y no toca la plata', () => {
    const line = resolved(patitas({ weighMode: 'total', weightRaws: ['14,8'] }))
    expect(line).toMatchObject({ netKg: 14.8, packKg: 5, packCount: 3, costTotal: 36_000 })
    expect(formatMerchVisitQty(line)).toBe('3 bolsas · peso total 14,8 kg')
  })

  it('sin los kilos se guarda igual, sin inventar kilos', () => {
    const line = resolved(patitas({ packKgRaw: '' }))
    expect(line).toMatchObject({ packKg: null, netKg: null, packCount: 3, costTotal: 36_000 })
    expect(formatMerchVisitQty(line)).toBe('3 bolsas')
    expect(formatPackKgTotal(3, null, 'Bolsa')).toBeNull()
  })

  it('rechaza kilos por envase imposibles y nombra el envase', () => {
    const draft = merchFormLineToDraft(patitas())
    if ('error' in draft) throw new Error(draft.error)
    expect(resolveMerchVisitLine({ ...draft, packKg: -1 }, { id: 'l', sortOrder: 0 }))
      .toEqual({ ok: false, error: 'Revisá los kilos de cada bolsa de Patitas de pollo.' })
    expect(resolveMerchVisitLine({ ...draft, packCount: null }, { id: 'l', sortOrder: 0 }))
      .toEqual({ ok: false, error: 'Indicá cuántas bolsas de Patitas de pollo.' })
    expect(resolveMerchVisitLine({ ...draft, packCount: null, purchasePackLabel: null }, { id: 'l', sortOrder: 0 }))
      .toEqual({ ok: false, error: 'Indicá cuántos cajones de Patitas de pollo.' })
    expect(merchFormLineToDraft(patitas({ unitCostRaw: '' })))
      .toEqual({ error: 'Indicá el precio por bolsa de Patitas de pollo.' })
  })

  it('paquete de bolsas para clientes: sigue por unidades', () => {
    const line = resolved(patitas({
      productId: 'bolsa-blanca', name: 'Bolsa blanca', purchasePackLabel: 'Paquete', purchasePackContents: 100, packKgRaw: '',
    }))
    expect(line).toMatchObject({ packCount: 3, packContents: 100, unitCount: 300, packKg: null, netKg: null, costTotal: 36_000 })
    expect(formatMerchVisitQty(line)).toBe('3 paquetes')
  })

  it('el pollo en cajones pesado no toma kilos por envase', () => {
    const pollo = { name: 'Pollo', productId: null, purchasePackLabel: 'Cajón', packCountRaw: '2', packKgRaw: '20' }
    const each = resolved(patitas({ ...pollo, weighMode: 'each', weightRaws: ['18,5', '19'] }))
    expect(each).toMatchObject({ template: 'pieces_weight', packKg: null, netKg: 37.5, weightsKg: [18.5, 19], costTotal: 24_000 })
    expect(formatMerchVisitQty(each)).toBe('2 cajones · 18,5 kg · 19 kg')
    const total = resolved(patitas({ ...pollo, weighMode: 'total', weightRaws: ['37,5'] }))
    expect(total).toMatchObject({ template: 'weight', packKg: null, netKg: 37.5, costTotal: 24_000 })
    expect(formatMerchVisitQty(total)).toBe('2 cajones · peso total 37,5 kg')
  })

  it('pregunta si cambiaron los kilos o el envase, y no si es la primera vez que se anota el nombre', () => {
    const now = {
      productKey: 'p:patitas', name: 'Patitas', unitCost: 12_000, costUnit: 'pack' as const,
      packContents: null, weighMode: null, packKg: 5, packLabel: 'Bolsa',
    }
    const memory = { unitCost: 12_000, costUnit: 'pack' as const, packContents: null, weighMode: null }
    expect(purchaseRecallChanges([now], { 'p:patitas': { ...memory, packKg: 5, packLabel: 'bolsa' } })).toEqual([])
    expect(purchaseRecallChanges([now], { 'p:patitas': { ...memory, packKg: 5 } })).toEqual([])
    expect(purchaseRecallChanges([now], { 'p:patitas': { ...memory, packKg: 4, packLabel: 'Caja' } })[0]).toMatchObject({
      price: null, packKg: { previous: 4, next: 5 }, packLabel: { previous: 'Caja', next: 'Bolsa' }, label: 'Bolsa', previousLabel: 'Caja',
    })
    // Lo que quedó de Guido: «por unidad», sin kilos.
    expect(purchaseRecallChanges([now], { 'p:patitas': { ...memory, costUnit: 'unit' } })[0]).toMatchObject({
      costUnit: { previous: 'unit', next: 'pack' }, packKg: { previous: null, next: 5 }, packLabel: null, label: 'Bolsa',
    })
  })

  it('va y vuelve de la nube, y un renglón viejo sin el campo se lee igual', () => {
    const line = resolved(patitas({ packKgRaw: '2,5' }))
    const cloud = merchLineToFirestore(line)
    expect(cloud['packKg']).toBe(2.5)
    expect(parseMerchLineSnapshot(cloud, 0, 'v1')).toEqual(line)
    const { packKg: _packKg, ...old } = cloud
    expect(parseMerchLineSnapshot(old, 0, 'v1')).toEqual({ ...line, packKg: null })
  })

  it('un borrador guardado antes de los kilos por envase se abre igual', () => {
    const { packKgRaw: _packKgRaw, ...old } = patitas()
    expect(parseMerchVisitFormLines(JSON.stringify([old]))[0]?.packKgRaw).toBe('')
    expect(parseMerchVisitFormLines(JSON.stringify([patitas()]))[0]?.packKgRaw).toBe('5')
  })

  it('los textos usan el nombre del envase, y sin nombre siguen diciendo cajón', () => {
    expect([formatMerchCostUnit('pack'), formatMerchCostUnit('pack', 'Bolsa')]).toEqual(['$/cajón', '$/bolsa'])
    expect([formatRecallCostUnit('pack'), formatRecallCostUnit('pack', 'Caja')]).toEqual(['cajón', 'caja'])
    expect([formatWeighMode('each'), formatWeighMode('each', 'Bolsa')]).toEqual(['uno por uno', 'una por una'])
    expect(['Cajón', 'Bolsa', 'Caja', 'Paquete', 'Maple', 'Cajón de 12'].map(packLabelPlural))
      .toEqual(['cajones', 'bolsas', 'cajas', 'paquetes', 'maples', 'cajones de 12'])
  })
})
