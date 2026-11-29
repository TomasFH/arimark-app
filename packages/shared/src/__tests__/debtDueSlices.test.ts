import { describe, expect, it } from 'vitest'
import { customerDueState, type DebtSliceEvent } from '../debtDueSlices'

const NOW_DURING = new Date('2026-11-29T13:26:00.000Z')
const NOW_LAST_MINUTE = new Date('2026-11-30T02:59:00.000Z')
const NOW_NEXT_DAY = new Date('2026-11-30T03:00:00.000Z')
const LEGACY_DUE = '2026-11-29T00:00:00.000Z'

function created(partial: Partial<DebtSliceEvent> & Pick<DebtSliceEvent, 'id' | 'amount'>): DebtSliceEvent {
  return {
    eventType: 'created',
    dueDate: LEGACY_DUE,
    saleId: partial.id,
    createdAt: '2026-11-29T13:00:00.000Z',
    ...partial,
  }
}

describe('tramos del vencimiento', () => {
  it('la deuda anterior se come el pago antes que la deuda con fecha', () => {
    const state = customerDueState({
      openingBalance: 40_000,
      balance: 100_000,
      now: NOW_DURING,
      events: [
        created({ id: 'nueva', amount: 100_000, createdAt: '2026-11-29T13:26:00.000Z' }),
        {
          id: 'pago',
          eventType: 'partial_payment',
          amount: -40_000,
          dueDate: null,
          createdAt: '2026-11-29T14:00:00.000Z',
        },
      ],
    })
    expect(state.nextDueDay).toBe('2026-11-29')
    expect(state.overdue).toBe(false)
    expect(state.labeledEventIds.has('nueva')).toBe(true)
  })

  it('un pago total apaga la fecha y el vence del evento', () => {
    const state = customerDueState({
      openingBalance: 0,
      balance: 0,
      now: NOW_NEXT_DAY,
      events: [
        created({ id: 'vieja', amount: 50_000, createdAt: '2026-11-26T15:00:00.000Z' }),
        {
          id: 'pago',
          eventType: 'paid',
          amount: -50_000,
          dueDate: null,
          createdAt: '2026-11-27T17:27:00.000Z',
        },
      ],
    })
    expect(state.nextDueDay).toBeNull()
    expect(state.overdue).toBe(false)
    expect(state.labeledEventIds.size).toBe(0)
  })

  it('una cancelación consume el tramo de esa venta y deja la otra', () => {
    const state = customerDueState({
      openingBalance: 0,
      balance: 20_000,
      now: NOW_DURING,
      events: [
        created({ id: 'queda', saleId: 'venta-a', amount: 20_000, dueDate: '2026-11-30T03:00:00.000Z', createdAt: '2026-11-28T12:00:00.000Z' }),
        created({ id: 'se-va', saleId: 'venta-b', amount: 100_000, createdAt: '2026-11-29T13:00:00.000Z' }),
        {
          id: 'anula',
          eventType: 'cancelled',
          amount: -100_000,
          dueDate: null,
          saleId: 'venta-b',
          createdAt: '2026-11-29T13:05:00.000Z',
        },
      ],
    })
    expect(state.nextDueDay).toBe('2026-11-30')
    expect(state.labeledEventIds.has('queda')).toBe(true)
    expect(state.labeledEventIds.has('se-va')).toBe(false)
  })

  it('con saldo cero no está vencida aunque quede un tramo con fecha', () => {
    const state = customerDueState({
      openingBalance: 0,
      balance: 0,
      now: NOW_NEXT_DAY,
      events: [created({ id: 'huerfana', amount: 10_000 })],
    })
    expect(state.overdue).toBe(false)
    expect(state.nextDueDay).toBeNull()
    expect(state.labeledEventIds.size).toBe(0)
  })

  it('durante el día de Argentina no está vencida, y a las 00:00 del día siguiente sí', () => {
    const events = [created({ id: 'hoy', amount: 100_000 })]
    const during = customerDueState({ openingBalance: 0, balance: 100_000, now: NOW_LAST_MINUTE, events })
    const after = customerDueState({ openingBalance: 0, balance: 100_000, now: NOW_NEXT_DAY, events })
    expect(during.overdue).toBe(false)
    expect(during.nextDueDay).toBe('2026-11-29')
    expect(after.overdue).toBe(true)
  })
})
