/**
 * La deuda de ahora lee la caché que el login ya escucha.
 * getLiveCustomerPairs no pide documentos.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockOnSnapshot, mockGetDocs, mockSaveSnapshot, mockWhere } = vi.hoisted(() => ({
  mockOnSnapshot: vi.fn(),
  mockGetDocs: vi.fn(),
  mockSaveSnapshot: vi.fn(),
  mockWhere: vi.fn((field: string, op: string, value: unknown) => `${field}${op}${String(value)}`),
}))

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  collection: vi.fn((_db: unknown, ...parts: string[]) => parts.join('/')),
  query: vi.fn((col: unknown, ...constraints: unknown[]) =>
    constraints.some(c => typeof c === 'string' && c.startsWith('storeId=='))
      ? `${String(col)}?${constraints.filter(c => typeof c === 'string').join('&')}`
      : col),
  where: mockWhere,
  orderBy: vi.fn(),
  onSnapshot: mockOnSnapshot,
  getDocs: mockGetDocs,
  Timestamp: class Timestamp {
    seconds: number
    nanoseconds: number
    constructor(seconds: number, nanoseconds: number) {
      this.seconds = seconds
      this.nanoseconds = nanoseconds
    }
  },
}))

vi.mock('../customerDebtSync', () => ({
  applyRemoteCustomerDebtEvent: vi.fn(),
}))

vi.mock('../providerSync', () => ({
  applyRemoteProviderDebtEvent: vi.fn(),
}))

vi.mock('../debtBalanceSnapshots', () => ({
  saveDebtBalanceSnapshot: mockSaveSnapshot,
}))

vi.mock('../notifyRenderer', () => ({
  notifyRenderer: vi.fn(),
}))

import { storeLiveFiadoBalance } from '@carniceria/shared'
import { startConnectionWatch, stopConnectionWatch, tickConnectionWatch } from '../connectionWatch'
import {
  getLiveCustomerPairs,
  getLiveDebtState,
  isDebtBalanceLiveOffline,
  markDebtBalanceLiveOffline,
  startDebtBalanceLiveSync,
  stopDebtBalanceLiveSync,
} from '../debtBalanceLive'

type Snap = {
  docs: Array<{ id: string; data: () => Record<string, unknown> }>
  metadata?: { fromCache: boolean }
}
type SnapFn = (snap: Snap) => void

/** Los listeners piden cambios de metadatos: (consulta, opciones, callback, error). */
function captureListeners(callbacks: Map<string, SnapFn>) {
  mockOnSnapshot.mockImplementation((target: unknown, options: unknown, cb: SnapFn) => {
    expect(options).toEqual({ includeMetadataChanges: true })
    callbacks.set(String(target), cb)
    return vi.fn()
  })
}

describe('getLiveCustomerPairs', () => {
  const callbacks = new Map<string, SnapFn>()

  beforeEach(() => {
    callbacks.clear()
    mockGetDocs.mockReset()
    mockOnSnapshot.mockReset()
    mockSaveSnapshot.mockReset()
    captureListeners(callbacks)
  })

  afterEach(() => {
    stopDebtBalanceLiveSync()
  })

  it('arma el saldo con lo que el listener ya guardó, sin leer de nuevo', () => {
    startDebtBalanceLiveSync('tenant', { firestore: {} as never })
    expect(getLiveCustomerPairs()).toEqual([])

    const provider = callbacks.get('licenses/tenant/providerDebtCheckpoints')
    const customer = callbacks.get('licenses/tenant/customerDebtCheckpoints')
    expect(provider).toBeTypeOf('function')
    expect(customer).toBeTypeOf('function')

    provider?.({
      docs: [{
        id: 'prov__store-001',
        data: () => ({
          entityId: 'prov',
          storeId: 'store-001',
          saldoAcumulado: 99_000,
          foldedCount: 1,
        }),
      }],
    })
    expect(getLiveCustomerPairs()).toEqual([])

    const listensBefore = mockOnSnapshot.mock.calls.length
    customer?.({
      docs: [{
        id: 'c1__store-001',
        data: () => ({
          entityId: 'c1',
          storeId: 'store-001',
          saldoAcumulado: 10_000,
          checkpointAt: { seconds: 50, nanoseconds: 0 },
          foldedCount: 1,
        }),
      }],
    })
    const tail = [...callbacks.keys()].find(key => key.includes('customerDebtEvents'))
    expect(tail).toBeTruthy()
    callbacks.get(tail ?? '')?.({
      docs: [{
        id: 'pago',
        data: () => ({
          customerId: 'c1',
          storeId: 'store-001',
          eventType: 'partial_payment',
          amount: 3_000,
          createdAtServer: { seconds: 80, nanoseconds: 0 },
          createdAt: '2026-11-01T12:00:00.000Z',
        }),
      }],
    })

    const pairs = getLiveCustomerPairs()
    expect(storeLiveFiadoBalance('store-001', pairs)).toBe(7_000)
    expect(mockGetDocs).not.toHaveBeenCalled()
    expect(mockOnSnapshot.mock.calls.length).toBe(listensBefore + 1)
  })

  it('el resumen suma un evento de fecha vieja que llegó después del corte (subida tardía)', () => {
    startDebtBalanceLiveSync('tenant', { firestore: {} as never })
    const customer = callbacks.get('licenses/tenant/customerDebtCheckpoints')
    const checkpointAt = { seconds: Math.floor(Date.parse('2026-11-20T00:00:00.000Z') / 1000), nanoseconds: 0 }
    customer?.({
      docs: [{
        id: 'c1__store-001',
        data: () => ({
          entityId: 'c1',
          storeId: 'store-001',
          saldoAcumulado: 99_999,
          checkpointAt,
          foldedCount: 1,
        }),
      }],
    })
    const tail = [...callbacks.keys()].find(key => key.includes('customerDebtEvents'))
    callbacks.get(tail ?? '')?.({
      docs: [
        {
          id: 'viejo',
          data: () => ({
            customerId: 'c1',
            storeId: 'store-001',
            eventType: 'created',
            amount: 99_999,
            createdAt: '2026-10-15T10:35:25.298Z',
            createdAtServer: { seconds: checkpointAt.seconds + 10, nanoseconds: 0 },
          }),
        },
        {
          id: 'nuevo',
          data: () => ({
            customerId: 'c1',
            storeId: 'store-001',
            eventType: 'created',
            amount: 22_419,
            createdAt: '2026-11-26T15:09:30.832Z',
            createdAtServer: { seconds: checkpointAt.seconds + 20, nanoseconds: 0 },
          }),
        },
      ],
    })
    expect(storeLiveFiadoBalance('store-001', getLiveCustomerPairs())).toBe(99_999 + 99_999 + 22_419)
  })
})

describe('saldo en vivo confirmado o no', () => {
  const callbacks = new Map<string, SnapFn>()
  const providerCheckpoint = {
    id: 'oso__camarones',
    data: () => ({
      entityId: 'oso',
      storeId: 'camarones',
      saldoAcumulado: 3_403_162,
      checkpointAt: { seconds: 50, nanoseconds: 0 },
      foldedCount: 4,
    }),
  }
  const payment = {
    id: 'pago-12-12',
    data: () => ({
      providerId: 'oso',
      storeId: 'camarones',
      type: 'payment',
      amount: 3_403_162,
      createdAtServer: { seconds: 80, nanoseconds: 0 },
      createdAt: '2026-12-12T12:00:00.000Z',
    }),
  }

  function eventsKey(): string {
    return [...callbacks.keys()].find(key => key.includes('providerDebtEvents')) ?? ''
  }

  beforeEach(() => {
    callbacks.clear()
    mockOnSnapshot.mockReset()
    mockSaveSnapshot.mockReset()
    captureListeners(callbacks)
  })

  afterEach(() => {
    stopDebtBalanceLiveSync()
  })

  it('confirma el par cuando llega del servidor y guarda ese saldo en la PC', () => {
    startDebtBalanceLiveSync('tenant', { firestore: {} as never })
    callbacks.get('licenses/tenant/providerDebtCheckpoints')?.({ docs: [providerCheckpoint], metadata: { fromCache: false } })
    expect(getLiveDebtState('provider', 'oso', 'camarones')).toEqual({ balance: 3_403_162, confirmed: false })

    callbacks.get(eventsKey())?.({ docs: [payment], metadata: { fromCache: false } })
    expect(getLiveDebtState('provider', 'oso', 'camarones')).toEqual({ balance: 0, confirmed: true })
    expect(mockSaveSnapshot).toHaveBeenLastCalledWith('provider', 'oso', 'camarones', 0)
  })

  it('al cortarse internet queda el último saldo, sin confirmar y sin guardarlo de nuevo', () => {
    startDebtBalanceLiveSync('tenant', { firestore: {} as never })
    const checkpoints = callbacks.get('licenses/tenant/providerDebtCheckpoints')
    checkpoints?.({ docs: [providerCheckpoint], metadata: { fromCache: false } })
    callbacks.get(eventsKey())?.({ docs: [payment], metadata: { fromCache: false } })
    mockSaveSnapshot.mockClear()

    checkpoints?.({ docs: [providerCheckpoint], metadata: { fromCache: true } })
    expect(getLiveDebtState('provider', 'oso', 'camarones')).toEqual({ balance: 0, confirmed: false })
    expect(isDebtBalanceLiveOffline('provider')).toBe(true)
    expect(mockSaveSnapshot).not.toHaveBeenCalled()

    checkpoints?.({ docs: [providerCheckpoint], metadata: { fromCache: false } })
    expect(getLiveDebtState('provider', 'oso', 'camarones')).toEqual({ balance: 0, confirmed: true })
    expect(isDebtBalanceLiveOffline('provider')).toBe(false)
  })

  it('un error del listener deja el par sin confirmar', () => {
    startDebtBalanceLiveSync('tenant', { firestore: {} as never })
    callbacks.get('licenses/tenant/providerDebtCheckpoints')?.({ docs: [providerCheckpoint], metadata: { fromCache: false } })
    callbacks.get(eventsKey())?.({ docs: [payment], metadata: { fromCache: false } })
    const call = mockOnSnapshot.mock.calls.find(args => String(args[0]).includes('providerDebtEvents'))
    const onError = call?.[3] as ((err: unknown) => void) | undefined
    onError?.(new Error('client is offline'))
    expect(getLiveDebtState('provider', 'oso', 'camarones')?.confirmed).toBe(false)
  })

  it('si Windows avisa el corte, queda sin confirmar aunque la nube todavía no lo note', () => {
    startDebtBalanceLiveSync('tenant', { firestore: {} as never })
    const checkpoints = callbacks.get('licenses/tenant/providerDebtCheckpoints')
    checkpoints?.({ docs: [providerCheckpoint], metadata: { fromCache: false } })
    callbacks.get(eventsKey())?.({ docs: [payment], metadata: { fromCache: false } })
    expect(getLiveDebtState('provider', 'oso', 'camarones')?.confirmed).toBe(true)

    markDebtBalanceLiveOffline()
    expect(getLiveDebtState('provider', 'oso', 'camarones')).toEqual({ balance: 0, confirmed: false })
    expect(isDebtBalanceLiveOffline('provider')).toBe(true)
    expect(isDebtBalanceLiveOffline('customer')).toBe(true)

    // Al reconectar, la nube contesta del servidor y vuelve a confirmar.
    checkpoints?.({ docs: [providerCheckpoint], metadata: { fromCache: false } })
    expect(getLiveDebtState('provider', 'oso', 'camarones')?.confirmed).toBe(true)
  })

  it('recién vuelto internet, le pregunta a la nube aunque el listener no contestó', () => {
    let windowsOnline = true
    startConnectionWatch({ isOnline: () => windowsOnline, onOffline: vi.fn(), onOnline: vi.fn(), notify: vi.fn() })
    startDebtBalanceLiveSync('tenant', { firestore: {} as never })
    windowsOnline = false
    tickConnectionWatch()
    markDebtBalanceLiveOffline()
    expect(isDebtBalanceLiveOffline('provider')).toBe(true)

    windowsOnline = true
    tickConnectionWatch()
    expect(isDebtBalanceLiveOffline('provider')).toBe(false)
    stopConnectionWatch()
  })

  it('el aviso de corte no hace nada con el saldo en vivo apagado', () => {
    markDebtBalanceLiveOffline()
    expect(isDebtBalanceLiveOffline('provider')).toBe(false)
  })

  it('para una cajera, de fiados escucha solo su local', () => {
    startDebtBalanceLiveSync('tenant', { firestore: {} as never, customerStoreId: 'camarones' })
    const keys = [...callbacks.keys()]
    expect(keys).toContain('licenses/tenant/providerDebtCheckpoints')
    expect(keys).toContain('licenses/tenant/customerDebtCheckpoints?storeId==camarones')
    expect(keys).not.toContain('licenses/tenant/customerDebtCheckpoints')
  })

  it('con otro local vuelve a escuchar con el alcance nuevo', () => {
    startDebtBalanceLiveSync('tenant', { firestore: {} as never, customerStoreId: 'camarones' })
    startDebtBalanceLiveSync('tenant', { firestore: {} as never, customerStoreId: 'camarones' })
    expect(mockOnSnapshot).toHaveBeenCalledTimes(3)
    startDebtBalanceLiveSync('tenant', { firestore: {} as never, customerStoreId: 'san-martin' })
    expect(mockOnSnapshot).toHaveBeenCalledTimes(6)
    expect([...callbacks.keys()]).toContain('licenses/tenant/customerDebtCheckpoints?storeId==san-martin')
  })
})
