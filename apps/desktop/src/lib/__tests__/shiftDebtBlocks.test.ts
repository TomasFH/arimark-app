import { describe, expect, it } from 'vitest'
import { activeTotal, buildDebtBlocks, debtBlocksCount } from '../shiftDebtBlocks'
import type { HistoryDebtRow } from '../../types/hw-api'

function ev(o: Partial<HistoryDebtRow> & Pick<HistoryDebtRow, 'id' | 'eventType' | 'amount'>): HistoryDebtRow {
  return { createdAt: '2026-12-05T13:00:00.000Z', customerName: 'Jorge', notes: null, ...o }
}

describe('buildDebtBlocks', () => {
  it('un cobro anulado queda en su renglón, tachado con motivo y quién, y no suma ni cuenta', () => {
    const model = buildDebtBlocks([
      ev({ id: 'c1', eventType: 'partial_payment', amount: -20000, paymentMethod: 'cash' }),
      ev({ id: 'r1', eventType: 'reopened', amount: 20000, voidsEventId: 'c1', notes: 'Lo cargué dos veces', createdByName: 'Ana', createdAt: '2026-12-05T13:10:00.000Z' }),
      ev({ id: 'c2', eventType: 'paid', amount: -5000, paymentMethod: 'wallet', createdAt: '2026-12-05T14:00:00.000Z' }),
    ])
    expect(model.payments).toHaveLength(2)
    expect(model.payments[0]!.voided).toEqual({ at: '2026-12-05T13:10:00.000Z', by: 'Ana', reason: 'Lo cargué dos veces' })
    expect(model.others).toHaveLength(0)
    expect(activeTotal(model.payments)).toBe(5000)
    expect(debtBlocksCount(model)).toBe(1)
  })

  it('un cobro repartido entre dos locales es un solo renglón', () => {
    const model = buildDebtBlocks([
      ev({ id: 'a', eventType: 'partial_payment', amount: -12000, paymentMethod: 'cash' }),
      ev({ id: 'b', eventType: 'partial_payment', amount: -8000, paymentMethod: 'cash' }),
    ])
    expect(model.payments).toHaveLength(1)
    expect(model.payments[0]!.amount).toBe(20000)
  })

  it('el fiado de una venta anulada queda anulado y su «cancelado» no aparece aparte', () => {
    const model = buildDebtBlocks(
      [
        ev({ id: 'f1', eventType: 'created', amount: 30000, saleId: 'v1' }),
        ev({ id: 'x1', eventType: 'cancelled', amount: -30000, saleId: 'v1', createdByName: 'Ana', createdAt: '2026-12-05T15:00:00.000Z' }),
        ev({ id: 'k1', eventType: 'cancelled', amount: -4000, notes: 'Se le perdonó' }),
      ],
      [{ id: 'v1', status: 'cancelled' }],
    )
    expect(model.created[0]!.voided).toMatchObject({ by: 'Ana', at: '2026-12-05T15:00:00.000Z' })
    expect(activeTotal(model.created)).toBe(0)
    expect(model.others.map(o => o.eventId)).toEqual(['k1'])
  })
})
