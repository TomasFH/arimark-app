import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockGetDoc, mockSetDoc, mockUpdateDoc } = vi.hoisted(() => ({
  mockGetDoc: vi.fn(),
  mockSetDoc: vi.fn().mockResolvedValue(undefined),
  mockUpdateDoc: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({})),
  doc: vi.fn(() => ({})),
  getDoc: mockGetDoc,
  setDoc: mockSetDoc,
  updateDoc: mockUpdateDoc,
  runTransaction: vi.fn(),
  serverTimestamp: vi.fn(() => 'SERVER_TS'),
}))

vi.mock('../firebase', () => ({ firebaseApp: {}, LICENSE_KEY: 'lic' }))

import { writeDebtEventOnce } from '../lib/debtCheckpointWrite'

const ref = {} as never

describe('writeDebtEventOnce (celu)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('subida tardía: un movimiento que no está en la nube sube con su hora de llegada', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => false, data: () => undefined })
    expect(await writeDebtEventOnce(ref, { id: 'e1', amount: 500 })).toBe('create')
    expect(mockSetDoc).toHaveBeenCalledWith(ref, { id: 'e1', amount: 500, createdAtServer: 'SERVER_TS' })
  })

  it('subida repetida: si ya está en la nube no lo toca', async () => {
    mockGetDoc.mockResolvedValue({ exists: () => true, data: () => ({ id: 'e1', createdAtServer: { seconds: 1, nanoseconds: 0 } }) })
    expect(await writeDebtEventOnce(ref, { id: 'e1', amount: 500 })).toBe('skip')
    expect(mockSetDoc).not.toHaveBeenCalled()
    expect(mockUpdateDoc).not.toHaveBeenCalled()
  })
})
