import { describe, expect, it } from 'vitest'
import { saleTicketViews, type TicketSale } from '../saleTickets'
import {
  buildTalonSummary,
  doubleScanCheck,
  matchTalones,
  parseTalonEntries,
  parseTalonSummary,
  shiftTalonViews,
  talonEntryFromCode,
  type TalonEntry,
} from '../talonControl'
import { parseTicketTotalCode, type SaleTicketRecord } from '../ticketTotal'

let n = 0
function sale(items: TicketSale['items'], extra: Partial<TicketSale> = {}): TicketSale {
  n += 1
  return {
    id: `v${n}`, createdAt: `2026-12-10T1${n % 10}:00:00.000Z`, status: 'confirmed',
    total: items.reduce((s, i) => s + i.subtotal, 0), manualEntry: false, items, ...extra,
  }
}
function talon(amount: number, brand: TalonEntry['brand'] = 'kretz', extra: Partial<TalonEntry> = {}): TalonEntry {
  n += 1
  return { id: `t${n}`, scannedAt: `2026-12-11T10:00:${String(n % 60).padStart(2, '0')}.000Z`, code: null, brand, amount, articles: null, ...extra }
}
function viewsOf(...sales: TicketSale[]) {
  return sales.flatMap(saleTicketViews)
}

describe('matchTalones', () => {
  it('los dos tickets de las fotos dan verde (Kretz 431.516 con código, Systel 175.507)', () => {
    const kretzRecord: SaleTicketRecord = {
      ticketNo: 1, brand: 'kretz', code: '2099904315165', amount: 431516, articles: null,
      linesSum: 431516, status: 'exact', splitByApp: false,
    }
    const k = sale([{ subtotal: 431516, scaleSource: 'kretz', ticketNo: 1 }], { tickets: [kretzRecord] })
    const s = sale(Array.from({ length: 6 }, (_, i) => ({ subtotal: i === 0 ? 175507 - 5 * 1000 : 1000, scaleSource: 'systel' as const })))
    const kt = talonEntryFromCode(parseTicketTotalCode('2099904315165')!, 'tk', '2026-12-11T10:00:00.000Z')
    const st = talonEntryFromCode(parseTicketTotalCode('2206001755071')!, 'ts', '2026-12-11T10:00:01.000Z')
    const { results, withoutTalon } = matchTalones(viewsOf(k, s), [kt, st])
    expect(results.tk).toMatchObject({ state: 'green', viewKey: `${k.id}#1` })
    expect(results.ts).toMatchObject({ state: 'green' })
    expect(withoutTalon).toEqual([])
  })

  it('el redondeo del 8/12 ($1 con 3 productos) da amarillo con la nota de la app', () => {
    const v = sale([{ subtotal: 500, scaleSource: 'kretz' }, { subtotal: 300, scaleSource: 'kretz' }, { subtotal: 200, scaleSource: 'kretz' }])
    const t = talon(1001)
    const { results } = matchTalones(viewsOf(v), [t])
    expect(results[t.id]).toMatchObject({ state: 'yellow', reason: 'rounding', diff: 1, note: 'Diferencia de $1 por el redondeo de la balanza.' })
  })

  it('la Systel no tiene redondeo: $1 de diferencia es parecido, no redondeo', () => {
    const v = sale([{ subtotal: 1000, scaleSource: 'systel' }, { subtotal: 500, scaleSource: 'systel' }])
    const t = talon(1501, 'systel')
    expect(matchTalones(viewsOf(v), [t]).results[t.id]).toMatchObject({ state: 'yellow', reason: 'near' })
  })

  it('huevos repetidos: 3 ventas de $10.000 esperan 3 talones; con 4, sobra uno', () => {
    const sales = [1, 2, 3].map(() => sale([{ subtotal: 10000, scaleSource: 'kretz' }]))
    const talones = [1, 2, 3, 4].map(() => talon(10000))
    const { results, withoutTalon } = matchTalones(viewsOf(...sales), talones)
    expect(talones.map(t => results[t.id]!.state)).toEqual(['green', 'green', 'green', 'red'])
    expect(withoutTalon).toEqual([])
    const two = matchTalones(viewsOf(...sales), talones.slice(0, 2))
    expect(two.withoutTalon).toHaveLength(1)
  })

  it('dos tickets en una venta, con los totales escaneados: cada talón va con el suyo', () => {
    const records: SaleTicketRecord[] = [40500, 10000].map((amount, i) => ({
      ticketNo: i + 1, brand: 'kretz', code: `c${amount}`, amount, articles: null, linesSum: amount, status: 'exact', splitByApp: false,
    }))
    const v = sale([
      { subtotal: 30000, scaleSource: 'kretz', ticketNo: 1 },
      { subtotal: 10500, scaleSource: 'kretz', ticketNo: 1 },
      { subtotal: 10000, scaleSource: 'kretz', ticketNo: 2 },
    ], { tickets: records })
    const a = talon(10000, 'kretz', { code: 'c10000' })
    const b = talon(40500, 'kretz', { code: 'c40500' })
    const { results } = matchTalones(viewsOf(v), [a, b])
    expect(results[a.id]).toMatchObject({ state: 'green', viewKey: `${v.id}#2` })
    expect(results[b.id]).toMatchObject({ state: 'green', viewKey: `${v.id}#1` })
  })

  it('dos tickets cobrados juntos sin escanear los totales: cada talón es una parte, en amarillo', () => {
    const v = sale([{ subtotal: 30000, scaleSource: 'kretz' }, { subtotal: 10500, scaleSource: 'kretz' }, { subtotal: 10000, scaleSource: 'kretz' }])
    const a = talon(40500)
    const b = talon(10000)
    const { results, withoutTalon } = matchTalones(viewsOf(v), [a, b])
    expect(results[a.id]).toMatchObject({ state: 'yellow', reason: 'part' })
    expect(results[b.id]).toMatchObject({ state: 'yellow', reason: 'part' })
    expect(withoutTalon).toEqual([])
  })

  it('una exacta no queda tapada por un parecido escaneado antes (reacomodo)', () => {
    const v1 = sale([{ subtotal: 5000, scaleSource: 'kretz' }])
    const v2 = sale([{ subtotal: 5004, scaleSource: 'kretz' }])
    const near = talon(5004)
    const exact = talon(5000)
    // El de 5004 se escanea primero; los dos terminan verdes.
    const { results } = matchTalones(viewsOf(v1, v2), [near, exact])
    expect(results[near.id]).toMatchObject({ state: 'green', viewKey: `${v2.id}#sin-total` })
    expect(results[exact.id]).toMatchObject({ state: 'green', viewKey: `${v1.id}#sin-total` })
  })

  it('«No es» ofrece la siguiente; sin otra, rojo. «Es esta» pasa a verde con la nota', () => {
    const v1 = sale([{ subtotal: 5000, scaleSource: 'kretz' }])
    const v2 = sale([{ subtotal: 5008, scaleSource: 'kretz' }])
    const views = viewsOf(v1, v2)
    const t = talon(5003)
    const first = matchTalones(views, [t]).results[t.id]
    expect(first).toMatchObject({ state: 'yellow', viewKey: `${v1.id}#sin-total` })
    const second = matchTalones(views, [{ ...t, rejectedKeys: [`${v1.id}#sin-total`] }]).results[t.id]
    expect(second).toMatchObject({ state: 'yellow', viewKey: `${v2.id}#sin-total` })
    const none = matchTalones(views, [{ ...t, rejectedKeys: [`${v1.id}#sin-total`, `${v2.id}#sin-total`] }]).results[t.id]
    expect(none).toEqual({ state: 'red' })
    const ok = matchTalones(views, [{ ...t, confirmedKey: `${v1.id}#sin-total`, confirmedNote: 'Diferencia de $3.' }]).results[t.id]
    expect(ok).toEqual({ state: 'green', viewKey: `${v1.id}#sin-total`, note: 'Diferencia de $3.' })
  })

  it('cada talón con su balanza; las ventas viejas, con cualquiera', () => {
    const kretz = sale([{ subtotal: 7000, scaleSource: 'kretz' }])
    const old = sale([{ subtotal: 8000 }])
    const s1 = talon(7000, 'systel')
    const s2 = talon(8000, 'systel')
    const { results } = matchTalones(viewsOf(kretz, old), [s1, s2])
    expect(results[s1.id]).toEqual({ state: 'red' })
    expect(results[s2.id]).toMatchObject({ state: 'green' })
  })

  it('«Otros» (escrito a mano) se compara igual, y la venta sin talón queda marcada como manual', () => {
    const otros = sale([{ subtotal: 12000, scaleSource: 'typed' }], { manualEntry: true })
    const t = talon(12000)
    expect(matchTalones(viewsOf(otros), [t]).results[t.id]).toMatchObject({ state: 'green' })
    expect(matchTalones(viewsOf(otros), []).withoutTalon[0]!.view.manual).toBe(true)
  })

  it('las bolsas del botón no esperan talón', () => {
    const v = sale([{ subtotal: 9000, scaleSource: 'kretz' }, { subtotal: 300, scaleSource: 'bag_button' }])
    const t = talon(9000)
    const { results, withoutTalon } = matchTalones(viewsOf(v), [t])
    expect(results[t.id]).toMatchObject({ state: 'green' })
    expect(withoutTalon).toEqual([])
  })
})

describe('doubleScanCheck', () => {
  it('pregunta si ya están todas las ventas de ese monto', () => {
    const views = viewsOf(sale([{ subtotal: 10000, scaleSource: 'kretz' }]), sale([{ subtotal: 10000, scaleSource: 'kretz' }]))
    const first = talon(10000)
    const second = talon(10000)
    expect(doubleScanCheck(views, [], first)).toBeNull()
    expect(doubleScanCheck(views, [first], second)).toBeNull()
    expect(doubleScanCheck(views, [first, second], talon(10000))).toEqual({ salesWithAmount: 2 })
  })

  it('un talón repetido sin ninguna venta de ese monto también pregunta', () => {
    const t = talon(777)
    expect(doubleScanCheck([], [t], talon(777))).toEqual({ salesWithAmount: 0 })
  })
})

describe('resumen del control', () => {
  it('cuenta verdes, dudosos y rojos, y guarda solo lo que dio mal', () => {
    const v1 = sale([{ subtotal: 5000, scaleSource: 'kretz' }])
    const v2 = sale([{ subtotal: 6000, scaleSource: 'kretz' }, { subtotal: 1000, scaleSource: 'kretz' }])
    const v3 = sale([{ subtotal: 2500 }], { manualEntry: true })
    const views = viewsOf(v1, v2, v3)
    const entries = [talon(5000), talon(7001), talon(99999)]
    const matching = matchTalones(views, entries)
    const summary = buildTalonSummary(entries, matching, { userId: 'u1', name: 'Ana' }, '2026-12-11T12:00:00.000Z')
    expect(summary).toMatchObject({ talonCount: 3, green: 1, doubtful: 1, noSale: 1, salesWithoutTalon: 1, doneByName: 'Ana' })
    expect(summary.problems.map(p => [p.kind, p.amount, p.manual ?? false])).toEqual([
      ['doubtful', 7001, false], ['no_sale', 99999, false], ['no_talon', 2500, true],
    ])
    expect(parseTalonSummary(JSON.stringify(summary))).toEqual(summary)
    expect(parseTalonSummary('basura')).toBeNull()
  })

  it('el borrador se lee y descarta lo roto', () => {
    const t = talon(100)
    expect(parseTalonEntries(JSON.stringify([t, { id: 1 }]))).toEqual([t])
    expect(parseTalonEntries('x')).toEqual([])
  })
})

describe('shiftTalonViews', () => {
  it('la venta olvidada (a mano, sin productos) cuenta por lo cobrado y queda verde', () => {
    const forgotten = sale([], { manualEntry: true, total: 8500 })
    const cancelled = sale([{ subtotal: 8500, scaleSource: 'kretz' }], { status: 'cancelled' })
    const views = shiftTalonViews([forgotten, cancelled])
    expect(views).toHaveLength(1)
    expect(views[0]).toMatchObject({ amount: 8500, manual: true, brand: null })
    const t = talon(8500)
    expect(matchTalones(views, [t]).results[t.id]?.state).toBe('green')
  })
})

describe('talón explicado', () => {
  const explained = { reason: 'cancelled' as const, note: 'Lo anuló el carnicero', at: '2026-12-11T18:00:00.000Z', byName: 'Ana' }

  it('queda aparte: no toma la venta de otro talón y no cuenta como sin venta', () => {
    const views = viewsOf(sale([{ subtotal: 5000, scaleSource: 'kretz' }]))
    const viejo = talon(5000, 'kretz', { explained })
    const bueno = talon(5000)
    const matching = matchTalones(views, [viejo, bueno])
    expect(matching.results[viejo.id]).toEqual({ state: 'explained' })
    expect(matching.results[bueno.id]?.state).toBe('green')

    const summary = buildTalonSummary([viejo, bueno], matching, { userId: 'u', name: 'Ana' }, '2026-12-11T19:00:00.000Z')
    expect(summary).toMatchObject({ talonCount: 2, green: 1, noSale: 0, explained: 1 })
    expect(summary.problems).toEqual([
      { kind: 'explained', amount: 5000, at: viejo.scannedAt, reason: 'cancelled', note: 'Lo anuló el carnicero', byName: 'Ana' },
    ])
  })

  it('el resumen guardado conserva los explicados; uno viejo sin el dato da 0', () => {
    const views = viewsOf()
    const viejo = talon(7000, 'kretz', { explained })
    const summary = buildTalonSummary([viejo], matchTalones(views, [viejo]), { userId: 'u', name: 'Ana' }, '2026-12-11T19:00:00.000Z')
    const parsed = parseTalonSummary(JSON.stringify(summary))
    expect(parsed?.explained).toBe(1)
    expect(parsed?.problems[0]?.kind).toBe('explained')
    const old = parseTalonSummary({ ...summary, explained: undefined, problems: [] })
    expect(old?.explained).toBeUndefined()
  })
})
