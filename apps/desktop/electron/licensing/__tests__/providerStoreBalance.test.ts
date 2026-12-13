import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DebtBalanceTimeoutError,
  providerBalanceFromSources,
  withDebtReadTimeout,
} from '../providerStoreBalance'

// Camarones, 12/12: esa PC guardaba $1.780.914 del 22/10 que la nube ya había saldado.
const OLD_LOCAL = { type: 'debt' as const, amount: 1_780_914, syncedAt: '2026-10-22T00:00:00.000Z' }

describe('providerBalanceFromSources', () => {
  it('sin Firebase suma todo el ledger local y está confirmado', () => {
    const reading = providerBalanceFromSources({
      firebaseOn: false,
      live: { balance: 255_978, confirmed: true },
      remoteBalance: 255_978,
      snapshot: null,
      events: [OLD_LOCAL, { type: 'debt', amount: 255_978, syncedAt: '2026-11-25T00:00:00.000Z' }],
    })
    expect(reading).toMatchObject({ balance: 2_036_892, confirmed: true, source: 'ledger' })
  })

  it('con el listener conectado no vuelve a sumar lo ya plegado', () => {
    const reading = providerBalanceFromSources({
      firebaseOn: true,
      live: { balance: 255_978, confirmed: true },
      remoteBalance: null,
      snapshot: null,
      events: [OLD_LOCAL, { type: 'debt', amount: 255_978, syncedAt: '2026-11-25T00:00:00.000Z' }],
    })
    expect(reading).toMatchObject({ balance: 255_978, confirmed: true, source: 'live' })
  })

  it('suma un movimiento local que todavía no se subió', () => {
    const reading = providerBalanceFromSources({
      firebaseOn: true,
      live: { balance: 255_978, confirmed: true },
      remoteBalance: null,
      snapshot: null,
      events: [OLD_LOCAL, { type: 'payment', amount: 255_978, syncedAt: null }],
    })
    expect(reading.balance).toBe(0)
    expect(reading.confirmed).toBe(true)
  })

  it('si el listener no tiene el par, usa la lectura del checkpoint', () => {
    const reading = providerBalanceFromSources({
      firebaseOn: true,
      live: null,
      remoteBalance: 0,
      snapshot: null,
      events: [OLD_LOCAL],
    })
    expect(reading).toMatchObject({ balance: 0, confirmed: true, source: 'cloud' })
  })

  it('sin internet no suma la historia local: último saldo de la nube más lo pendiente, sin confirmar', () => {
    const reading = providerBalanceFromSources({
      firebaseOn: true,
      live: null,
      remoteBalance: null,
      snapshot: { balance: 3_403_162, confirmedAt: '2026-12-11T23:00:00.000Z' },
      events: [OLD_LOCAL, { type: 'payment', amount: 3_403_162, syncedAt: null }],
    })
    expect(reading).toEqual({
      balance: 0,
      confirmed: false,
      source: 'last-known',
      lastConfirmedAt: '2026-12-11T23:00:00.000Z',
    })
  })

  it('el listener que perdió la conexión da su último saldo, sin confirmar', () => {
    const reading = providerBalanceFromSources({
      firebaseOn: true,
      live: { balance: 996_053, confirmed: false },
      remoteBalance: null,
      snapshot: { balance: 1, confirmedAt: '2026-12-01T00:00:00.000Z' },
      events: [OLD_LOCAL, { type: 'debt', amount: 1_000, syncedAt: null }],
    })
    expect(reading).toMatchObject({ balance: 997_053, confirmed: false, source: 'last-known' })
  })

  it('si la nube nunca confirmó el par, la suma local queda marcada sin confirmar', () => {
    const reading = providerBalanceFromSources({
      firebaseOn: true,
      live: null,
      remoteBalance: null,
      snapshot: null,
      events: [OLD_LOCAL],
    })
    expect(reading).toMatchObject({ balance: 1_780_914, confirmed: false, source: 'local', lastConfirmedAt: null })
  })
})

describe('withDebtReadTimeout', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('corta la espera cuando la nube no contesta', async () => {
    vi.useFakeTimers()
    const never = new Promise<number>(() => {})
    const read = withDebtReadTimeout(never, 4_000)
    const assertion = expect(read).rejects.toBeInstanceOf(DebtBalanceTimeoutError)
    await vi.advanceTimersByTimeAsync(4_000)
    await assertion
  })

  it('devuelve la respuesta si llega a tiempo', async () => {
    await expect(withDebtReadTimeout(Promise.resolve(42), 4_000)).resolves.toBe(42)
  })
})
