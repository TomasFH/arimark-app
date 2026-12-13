import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { mockSetDoc, mockGetDoc, mockDoc } = vi.hoisted(() => ({
  mockSetDoc: vi.fn(),
  mockGetDoc: vi.fn(),
  mockDoc: vi.fn((..._args: unknown[]) => ({})),
}))

vi.mock('firebase/firestore', () => ({
  doc: mockDoc,
  getDoc: mockGetDoc,
  getFirestore: vi.fn(() => ({})),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
  setDoc: mockSetDoc,
}))

vi.mock('../firebase', () => ({
  getFirebaseApp: vi.fn(() => ({})),
  isFirebaseAvailable: vi.fn(() => true),
}))

vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

import { isFirebaseAvailable } from '../firebase'
import {
  STORE_HEARTBEAT_INTERVAL_MS,
  readStoreLastSeen,
  startStoreHeartbeat,
  stopStoreHeartbeat,
  storeHeartbeatDocId,
} from '../storeHeartbeat'

describe('storeHeartbeat', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    vi.mocked(isFirebaseAvailable).mockReturnValue(true)
    mockSetDoc.mockResolvedValue(undefined)
  })

  afterEach(() => {
    stopStoreHeartbeat()
    vi.useRealTimers()
  })

  it('avisa al arrancar y después cada 15 minutos, en el documento del local', async () => {
    startStoreHeartbeat('LIC', 'store-cam')
    expect(mockSetDoc).toHaveBeenCalledTimes(1)
    expect(mockDoc).toHaveBeenCalledWith(expect.anything(), 'licenses', 'LIC', 'ops', storeHeartbeatDocId('store-cam'))
    expect(mockSetDoc.mock.calls[0]?.[1]).toMatchObject({ storeId: 'store-cam', lastSeenAt: 'SERVER_TS' })
    await vi.advanceTimersByTimeAsync(STORE_HEARTBEAT_INTERVAL_MS)
    expect(mockSetDoc).toHaveBeenCalledTimes(2)
  })

  it('sin internet no apila avisos: espera a que salga el anterior', async () => {
    mockSetDoc.mockReturnValue(new Promise(() => undefined))
    startStoreHeartbeat('LIC', 'store-cam')
    await vi.advanceTimersByTimeAsync(STORE_HEARTBEAT_INTERVAL_MS * 3)
    expect(mockSetDoc).toHaveBeenCalledTimes(1)
  })

  it('al cerrar sesión deja de avisar', async () => {
    startStoreHeartbeat('LIC', 'store-cam')
    stopStoreHeartbeat()
    await vi.advanceTimersByTimeAsync(STORE_HEARTBEAT_INTERVAL_MS * 2)
    expect(mockSetDoc).toHaveBeenCalledTimes(1)
  })

  it('sin Firebase no escribe nada', () => {
    vi.mocked(isFirebaseAvailable).mockReturnValue(false)
    startStoreHeartbeat('LIC', 'store-cam')
    expect(mockSetDoc).not.toHaveBeenCalled()
  })

  it('lee la última conexión, o null si el local nunca avisó', async () => {
    const at = new Date('2026-12-12T21:30:00.000Z')
    mockGetDoc.mockResolvedValueOnce({ exists: () => true, data: () => ({ lastSeenAt: { toDate: () => at } }) })
    await expect(readStoreLastSeen('LIC', 'store-cam')).resolves.toBe(at.toISOString())

    mockGetDoc.mockResolvedValueOnce({ exists: () => true, data: () => ({ lastSeenAt: null, lastSeenLocal: '2026-12-12T20:00:00.000Z' }) })
    await expect(readStoreLastSeen('LIC', 'store-cam')).resolves.toBe('2026-12-12T20:00:00.000Z')

    mockGetDoc.mockResolvedValueOnce({ exists: () => false, data: () => undefined })
    await expect(readStoreLastSeen('LIC', 'store-cam')).resolves.toBeNull()
  })
})
