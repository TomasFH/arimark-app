import { describe, expect, it } from 'vitest'
import {
  mergeProviderAccountTails,
  providerNotebookMatchesLedger,
  weaveProviderVisits,
  type ProviderAccountEvent,
  type ProviderAccountVisit,
} from '../providerAccountHistory'

function event(partial: Partial<ProviderAccountEvent> & Pick<ProviderAccountEvent, 'id'>): ProviderAccountEvent {
  return {
    type: 'debt',
    amount: 1000,
    storeId: 'cam',
    createdAt: '2026-11-25T12:00:00.000Z',
    createdBy: 'user',
    expenseId: null,
    notes: null,
    correctsIntakeId: null,
    correctsOldDebt: false,
    ...partial,
  }
}

describe('mergeProviderAccountTails', () => {
  it('guarda el corte y deja afuera lo ya plegado', () => {
    const merged = mergeProviderAccountTails({
      slices: [{
        storeId: 'cam',
        openingBalance: 4000,
        hasCheckpoint: true,
        events: [event({ id: 'tail', amount: 500, createdAt: '2026-11-20T12:00:00.000Z' })],
      }],
      unsynced: [],
    })
    expect(merged.openings).toEqual([{ storeId: 'cam', balance: 4000, hasCheckpoint: true, checkpointAt: null }])
    expect(merged.events.map(row => row.id)).toEqual(['tail'])
  })

  it('suma un movimiento de esta PC que todavía no subió, sin duplicar la cola', () => {
    const tail = event({ id: 'tail', createdAt: '2026-11-20T12:00:00.000Z' })
    const pending = event({ id: 'pending', type: 'payment', amount: 300, createdAt: '2026-11-25T15:00:00.000Z' })
    const merged = mergeProviderAccountTails({
      slices: [{ storeId: 'cam', openingBalance: 4000, hasCheckpoint: true, events: [tail] }],
      unsynced: [tail, pending],
    })
    expect(merged.events.map(row => row.id)).toEqual(['pending', 'tail'])
  })
})

function visit(partial: Partial<ProviderAccountVisit> & Pick<ProviderAccountVisit, 'id' | 'paidAmount' | 'debtAmount'>): ProviderAccountVisit {
  return {
    storeId: 'sm',
    createdAt: '2026-11-27T13:00:00.000Z',
    createdBy: 'ana',
    expenseId: 'exp-1',
    concept: 'Pan rallado',
    overpaidAmount: 0,
    revision: null,
    ...partial,
  }
}

describe('weaveProviderVisits', () => {
  it('una visita pagada entera es cargo y abono, y el saldo queda igual', () => {
    const lines = weaveProviderVisits({
      events: [],
      visits: [visit({ id: 'pan', paidAmount: 60_000, debtAmount: 0 })],
    })
    expect(lines.find(line => line.role === 'cargo')).toMatchObject({ amount: 60_000, concept: 'Pan rallado' })
    expect(lines.find(line => line.role === 'abono')).toMatchObject({ amount: 60_000 })
    expect(providerNotebookMatchesLedger([], lines)).toBe(true)
  })

  it('una visita a cuenta es un cargo, sin abono', () => {
    const debt = event({ id: 'deuda', amount: 100_000, expenseId: 'exp-1', storeId: 'sm' })
    const lines = weaveProviderVisits({
      events: [debt],
      visits: [visit({ id: 'cuenta', paidAmount: 0, debtAmount: 100_000, concept: 'Asado' })],
    })
    expect(lines.map(line => line.role)).toEqual(['cargo'])
    expect(lines[0]).toMatchObject({ amount: 100_000 })
    expect(providerNotebookMatchesLedger([debt], lines)).toBe(true)
  })

  it('un pago de deuda vieja queda como abono junto al cargo de la visita', () => {
    const debt = event({ id: 'deuda', amount: 80_000, expenseId: 'exp-1', storeId: 'sm' })
    const oldPayment = event({
      id: 'pago-viejo',
      type: 'payment',
      amount: 15_000,
      expenseId: 'exp-1',
      storeId: 'sm',
    })
    const lines = weaveProviderVisits({
      events: [debt, oldPayment],
      visits: [visit({ id: 'mixta', paidAmount: 20_000, debtAmount: 80_000, concept: 'Vacío' })],
    })
    expect(lines.find(line => line.role === 'cargo')).toMatchObject({ amount: 100_000 })
    expect(lines.find(line => line.id === 'visit-paid:mixta')).toMatchObject({ amount: 20_000, role: 'abono' })
    expect(lines.find(line => line.id === 'pago-viejo')).toMatchObject({ amount: 15_000, role: 'abono' })
    expect(lines.some(line => line.id === 'deuda')).toBe(false)
    expect(providerNotebookMatchesLedger([debt, oldPayment], lines)).toBe(true)
  })
})

describe('weaveProviderVisits — corte', () => {
  // Corte del 20/11; la visita es del 18/11.
  const checkpoints = [{ storeId: 'sm', checkpointAt: { seconds: Math.floor(Date.parse('2026-11-20T00:00:00.000Z') / 1000), nanos: 0 } }]
  const folded = { createdAt: '2026-11-18T10:00:00.000Z' }

  it('una visita ya plegada en el corte no se muestra', () => {
    const lines = weaveProviderVisits({
      events: [],
      visits: [visit({ id: 'vieja', paidAmount: 0, debtAmount: 100_000, ...folded })],
      checkpoints,
    })
    expect(lines).toEqual([])
  })

  it('subida tardía: la visita se ve completa si su deuda llegó después del corte', () => {
    const debt = event({ id: 'deuda-tarde', amount: 70_000, expenseId: 'exp-1', storeId: 'sm', ...folded })
    const lines = weaveProviderVisits({
      events: [debt],
      visits: [visit({ id: 'tarde', paidAmount: 30_000, debtAmount: 70_000, ...folded })],
      checkpoints,
    })
    expect(lines.find(line => line.role === 'cargo')).toMatchObject({ amount: 100_000 })
    expect(lines.find(line => line.role === 'abono')).toMatchObject({ amount: 30_000 })
    expect(lines.some(line => line.id === 'deuda-tarde')).toBe(false)
    expect(providerNotebookMatchesLedger([debt], lines)).toBe(true)
  })

  it('la corrección de una visita ya plegada queda como renglón propio', () => {
    const fix = event({
      id: 'correccion', type: 'debt', amount: 5_000, storeId: 'sm', expenseId: 'exp-1',
      correctsIntakeId: 'plegada', createdAt: '2026-11-22T10:00:00.000Z',
    })
    const revision = { reason: 'Faltó un renglón', byName: 'Ana', at: '2026-11-22T10:00:00.000Z', voided: false, originalTotal: 100_000 }
    const lines = weaveProviderVisits({
      events: [fix],
      visits: [visit({ id: 'plegada', paidAmount: 0, debtAmount: 105_000, revision, ...folded })],
      checkpoints,
    })
    expect(lines.map(line => line.id)).toEqual(['correccion'])
    expect(providerNotebookMatchesLedger([fix], lines)).toBe(true)
  })
})

describe('weaveProviderVisits — visita corregida o anulada', () => {
  const revision = {
    reason: 'Se cargó mal el peso', byName: 'Ana', at: '2026-11-27T15:00:00.000Z', voided: false, originalTotal: 1_000_000,
  }

  it('una corrección queda dentro de la visita: un solo cargo con el total nuevo, marcado', () => {
    const debt = event({ id: 'deuda', type: 'debt', amount: 200_000, storeId: 'sm', expenseId: 'exp-1' })
    const fix = event({
      id: 'correccion', type: 'payment', amount: 50_000, storeId: 'sm', expenseId: 'exp-1',
      correctsIntakeId: 'visita-1', createdAt: '2026-11-27T15:00:00.000Z',
    })
    const lines = weaveProviderVisits({
      events: [debt, fix],
      visits: [visit({ id: 'visita-1', paidAmount: 800_000, debtAmount: 150_000, revision })],
    })
    expect(lines.find(line => line.role === 'cargo')).toMatchObject({ amount: 950_000, revision })
    expect(lines.some(line => line.id === 'correccion')).toBe(false)
    expect(lines.some(line => line.id === 'deuda')).toBe(false)
    expect(providerNotebookMatchesLedger([debt, fix], lines)).toBe(true)
  })

  it('una visita anulada se sigue viendo en $0 y el saldo cierra', () => {
    const debt = event({ id: 'deuda', type: 'debt', amount: 200_000, storeId: 'sm', expenseId: 'exp-1' })
    const voidEvent = event({
      id: 'anulacion', type: 'payment', amount: 200_000, storeId: 'sm', expenseId: 'exp-1',
      correctsIntakeId: 'visita-1', createdAt: '2026-11-27T15:00:00.000Z',
    })
    const lines = weaveProviderVisits({
      events: [debt, voidEvent],
      visits: [visit({ id: 'visita-1', paidAmount: 0, debtAmount: 0, revision: { ...revision, voided: true } })],
    })
    expect(lines.find(line => line.role === 'cargo')).toMatchObject({ amount: 0, revision: { voided: true } })
    expect(lines.some(line => line.role === 'abono')).toBe(false)
    expect(lines.some(line => line.id === 'deuda' || line.id === 'anulacion')).toBe(false)
    expect(providerNotebookMatchesLedger([debt, voidEvent], lines)).toBe(true)
  })

  it('lo entregado de más queda en el abono y el saldo queda a favor', () => {
    const debt = event({ id: 'deuda', type: 'debt', amount: 200_000, storeId: 'sm', expenseId: 'exp-1' })
    const fix = event({
      id: 'correccion', type: 'payment', amount: 300_000, storeId: 'sm', expenseId: 'exp-1', correctsIntakeId: 'visita-1',
    })
    const lines = weaveProviderVisits({
      events: [debt, fix],
      visits: [visit({ id: 'visita-1', paidAmount: 700_000, debtAmount: 0, overpaidAmount: 100_000, revision })],
    })
    expect(lines.find(line => line.role === 'cargo')).toMatchObject({ amount: 700_000 })
    expect(lines.find(line => line.id === 'visit-paid:visita-1')).toMatchObject({ amount: 800_000 })
    expect(providerNotebookMatchesLedger([debt, fix], lines)).toBe(true)
  })

  it('la corrección del pago de deuda anterior se ve como renglón propio y el saldo cierra', () => {
    const debt = event({ id: 'deuda', type: 'debt', amount: 200_000, storeId: 'sm', expenseId: 'exp-1' })
    const oldPayment = event({ id: 'pago-viejo', type: 'payment', amount: 50_000, storeId: 'sm', expenseId: 'exp-1' })
    const oldFix = event({
      id: 'correccion-vieja', type: 'debt', amount: 30_000, storeId: 'sm', expenseId: 'exp-1',
      correctsIntakeId: 'visita-1', correctsOldDebt: true, notes: 'Corrección del pago de deuda anterior: se anotó de más',
    })
    const lines = weaveProviderVisits({
      events: [debt, oldPayment, oldFix],
      visits: [visit({ id: 'visita-1', paidAmount: 800_000, debtAmount: 200_000, revision })],
    })
    expect(lines.find(line => line.id === 'correccion-vieja')).toMatchObject({ amount: 30_000, type: 'debt' })
    expect(providerNotebookMatchesLedger([debt, oldPayment, oldFix], lines)).toBe(true)
  })

  it('el pago de deuda vieja del mismo gasto sigue a la vista', () => {
    const debt = event({ id: 'deuda', type: 'debt', amount: 200_000, storeId: 'sm', expenseId: 'exp-1' })
    const oldPayment = event({ id: 'pago-viejo', type: 'payment', amount: 50_000, storeId: 'sm', expenseId: 'exp-1' })
    const fix = event({
      id: 'correccion', type: 'payment', amount: 50_000, storeId: 'sm', expenseId: 'exp-1', correctsIntakeId: 'visita-1',
    })
    const lines = weaveProviderVisits({
      events: [debt, oldPayment, fix],
      visits: [visit({ id: 'visita-1', paidAmount: 800_000, debtAmount: 150_000, revision })],
    })
    expect(lines.find(line => line.id === 'pago-viejo')).toMatchObject({ amount: 50_000, role: 'abono' })
    expect(providerNotebookMatchesLedger([debt, oldPayment, fix], lines)).toBe(true)
  })
})
