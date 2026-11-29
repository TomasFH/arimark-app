import { describe, expect, it } from 'vitest'
import { DEBT_CANCEL_REASON_MAX, isDebtCancelReasonValid } from '../debtCancel'

describe('isDebtCancelReasonValid', () => {
  it('pide al menos 3 letras sin contar espacios', () => {
    expect(isDebtCancelReasonValid('')).toBe(false)
    expect(isDebtCancelReasonValid('   ab  ')).toBe(false)
    expect(isDebtCancelReasonValid('abc')).toBe(true)
  })

  it('no acepta más del máximo', () => {
    expect(isDebtCancelReasonValid('a'.repeat(DEBT_CANCEL_REASON_MAX))).toBe(true)
    expect(isDebtCancelReasonValid('a'.repeat(DEBT_CANCEL_REASON_MAX + 1))).toBe(false)
  })
})
