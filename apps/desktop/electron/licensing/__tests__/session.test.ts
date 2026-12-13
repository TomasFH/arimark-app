import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
}))

vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(),
}))

vi.mock('../firebase', () => ({
  getFirebaseApp: vi.fn(),
}))

const secretStore = new Map<string, string>()

vi.mock('../../secureStorage', () => ({
  getSecret: vi.fn((key: string) => secretStore.get(key) ?? null),
  setSecret: vi.fn((key: string, val: string) => { secretStore.set(key, val) }),
  deleteSecret: vi.fn((key: string) => { secretStore.delete(key) }),
  SECRET_KEYS: {
    ADMIN_SESSION_TOKEN: 'admin-session-token',
    LAST_LICENSE_VERIFIED_AT: 'last-license-verified-at',
    FIREBASE_ANON_UID: 'firebase-anon-uid',
    OFFLINE_CREDENTIALS: 'offline-credentials',
  },
}))

vi.mock('../../offlineAuth', () => ({
  cacheCredentials: vi.fn(),
  validateOffline: vi.fn(() => null),
}))

import { getDoc } from 'firebase/firestore'
import { signInWithEmailAndPassword } from 'firebase/auth'
import { signInWithRole, signInAutoDetect, loginAdmin, logoutAdmin, getStoredAdminSession, isNetworkAuthError, reverifyOnlineOnly, classifyReverifyError } from '../session'
import { cacheCredentials, validateOffline } from '../../offlineAuth'

function firebaseErr(code: string): Error & { code: string } {
  const err = new Error(`Firebase: Error (${code}).`) as Error & { code: string }
  err.code = code
  return err
}

describe('signInWithRole — modo dev', () => {
  beforeEach(() => {
    process.env['APP_ENV'] = 'dev'
    secretStore.clear()
    vi.clearAllMocks()
  })

  it('acepta cualquier credencial y fabrica un perfil determinístico', async () => {
    const result = await signInWithRole('LIC-001', 'cajera1@dev.local', 'cualquier-cosa', 'cashier')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.profile.uid).toBe('dev-cashier-cajera1@dev.local')
      expect(result.profile.role).toBe('cashier')
      expect(result.profile.active).toBe(true)
    }
  })

  it('fabrica perfiles distintos para cashier y admin con el mismo email', async () => {
    const cashier = await signInWithRole('LIC-001', 'x@dev.local', 'pw', 'cashier')
    const admin = await signInWithRole('LIC-001', 'x@dev.local', 'pw', 'admin')
    expect(cashier.ok && cashier.profile.uid).not.toBe(admin.ok && admin.profile.uid)
  })
})

describe('signInWithRole — modo producción', () => {
  beforeEach(() => {
    process.env['APP_ENV'] = 'production'
    secretStore.clear()
    vi.clearAllMocks()
  })

  it('rechaza si Firebase Auth falla (credenciales o red)', async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(new Error('auth/wrong-password'))

    const result = await signInWithRole('LIC-001', 'cajera1@negocio.com', 'wrong', 'cashier')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/Credenciales incorrectas/)
  })

  it('rechaza si no existe el perfil en Firestore', async () => {
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
      user: { uid: 'uid-001', email: 'cajera1@negocio.com', getIdToken: vi.fn().mockResolvedValue('tok') },
    } as unknown as Awaited<ReturnType<typeof signInWithEmailAndPassword>>)
    vi.mocked(getDoc).mockResolvedValue({ exists: () => false } as unknown as Awaited<ReturnType<typeof getDoc>>)

    const result = await signInWithRole('LIC-001', 'cajera1@negocio.com', 'pw', 'cashier')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/no autorizado/i)
  })

  it('rechaza si el perfil está inactivo', async () => {
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
      user: { uid: 'uid-001', email: 'cajera1@negocio.com', getIdToken: vi.fn().mockResolvedValue('tok') },
    } as unknown as Awaited<ReturnType<typeof signInWithEmailAndPassword>>)
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ role: 'cashier', authorizedStores: ['store-1'], displayName: 'Cajera', active: false }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>)

    const result = await signInWithRole('LIC-001', 'cajera1@negocio.com', 'pw', 'cashier')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/desactivado/i)
  })

  it('rechaza si el rol del perfil no coincide con el esperado', async () => {
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
      user: { uid: 'uid-001', email: 'cajera1@negocio.com', getIdToken: vi.fn().mockResolvedValue('tok') },
    } as unknown as Awaited<ReturnType<typeof signInWithEmailAndPassword>>)
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ role: 'admin', authorizedStores: [], displayName: 'Alguien', active: true }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>)

    const result = await signInWithRole('LIC-001', 'alguien@negocio.com', 'pw', 'cashier')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/permiso/i)
  })

  it('retorna ok con el perfil resuelto cuando todo es válido', async () => {
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
      user: { uid: 'uid-001', email: 'cajera1@negocio.com', getIdToken: vi.fn().mockResolvedValue('tok') },
    } as unknown as Awaited<ReturnType<typeof signInWithEmailAndPassword>>)
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ role: 'cashier', authorizedStores: ['store-1', 'store-2'], displayName: 'Cajera Uno', active: true }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>)

    const result = await signInWithRole('LIC-001', 'cajera1@negocio.com', 'pw', 'cashier')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.profile.uid).toBe('uid-001')
      expect(result.profile.authorizedStores).toEqual(['store-1', 'store-2'])
      expect(result.profile.displayName).toBe('Cajera Uno')
    }
    expect(cacheCredentials).toHaveBeenCalledWith(
      'cajera1@negocio.com',
      'pw',
      expect.objectContaining({ uid: 'uid-001', role: 'cashier' }),
    )
  })

  it('signInAutoDetect rechaza rol butcher con mensaje de celular', async () => {
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
      user: { uid: 'uid-carn', email: 'carn@negocio.com', getIdToken: vi.fn().mockResolvedValue('tok') },
    } as unknown as Awaited<ReturnType<typeof signInWithEmailAndPassword>>)
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ role: 'butcher', authorizedStores: ['store-1'], displayName: 'Juan', active: true }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>)

    const result = await signInAutoDetect('LIC-001', 'carn@negocio.com', 'pw')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/celular/i)
  })

  it('si displayName viene vacío usa el local-part del email', async () => {
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
      user: { uid: 'uid-001', email: 'cajera.prueba@negocio.com', getIdToken: vi.fn().mockResolvedValue('tok') },
    } as unknown as Awaited<ReturnType<typeof signInWithEmailAndPassword>>)
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ role: 'cashier', authorizedStores: ['store-1'], displayName: '  ', active: true }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>)

    const result = await signInWithRole('LIC-001', 'cajera.prueba@negocio.com', 'pw', 'cashier')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.profile.displayName).toBe('cajera.prueba')
  })
})

describe('loginAdmin / AdminSession — modo dev', () => {
  beforeEach(() => {
    process.env['APP_ENV'] = 'dev'
    secretStore.clear()
    vi.clearAllMocks()
  })

  it('login admin en dev siempre retorna ok', async () => {
    const result = await loginAdmin('LIC-001', 'admin@test.com', 'any-password')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.session.uid).toBe('dev-admin-admin@test.com')
  })

  it('recupera sesión admin almacenada', async () => {
    await loginAdmin('LIC-001', 'admin@test.com', 'pwd')
    const session = getStoredAdminSession()
    expect(session).not.toBeNull()
    expect(session?.email).toBe('admin@test.com')
  })

  it('logout elimina la sesión', async () => {
    await loginAdmin('LIC-001', 'admin@test.com', 'pwd')
    await logoutAdmin()
    const session = getStoredAdminSession()
    expect(session).toBeNull()
  })
})

describe('loginAdmin — modo producción', () => {
  beforeEach(() => {
    process.env['APP_ENV'] = 'production'
    secretStore.clear()
    vi.clearAllMocks()
  })

  it('retorna error con credenciales incorrectas', async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(new Error('auth/wrong-password'))

    const result = await loginAdmin('LIC-001', 'admin@test.com', 'wrong')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/Credenciales incorrectas/)
  })

  it('retorna error si el perfil no tiene rol admin', async () => {
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
      user: { uid: 'uid-002', email: 'cajera@test.com', getIdToken: vi.fn().mockResolvedValue('tok') },
    } as unknown as Awaited<ReturnType<typeof signInWithEmailAndPassword>>)
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ role: 'cashier', authorizedStores: ['store-1'], displayName: 'Cajera', active: true }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>)

    const result = await loginAdmin('LIC-001', 'cajera@test.com', 'correct-password')
    expect(result.ok).toBe(false)
  })

  it('retorna ok con credenciales correctas y perfil admin', async () => {
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
      user: { uid: 'real-admin-uid', email: 'admin@test.com', getIdToken: vi.fn().mockResolvedValue('tok') },
    } as unknown as Awaited<ReturnType<typeof signInWithEmailAndPassword>>)
    vi.mocked(getDoc).mockResolvedValue({
      exists: () => true,
      data: () => ({ role: 'admin', authorizedStores: [], displayName: 'Admin', active: true }),
    } as unknown as Awaited<ReturnType<typeof getDoc>>)

    const result = await loginAdmin('LIC-001', 'admin@test.com', 'correct-password')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.session.uid).toBe('real-admin-uid')
  })
})

describe('login offline (DT-02)', () => {
  beforeEach(() => {
    process.env['APP_ENV'] = 'production'
    secretStore.clear()
    vi.clearAllMocks()
    vi.mocked(validateOffline).mockReturnValue(null)
  })

  it('isNetworkAuthError solo cubre fallos de red', () => {
    expect(isNetworkAuthError(firebaseErr('auth/network-request-failed'))).toBe(true)
    expect(isNetworkAuthError(firebaseErr('auth/timeout'))).toBe(true)
    expect(isNetworkAuthError(firebaseErr('auth/wrong-password'))).toBe(false)
    expect(isNetworkAuthError(firebaseErr('auth/invalid-credential'))).toBe(false)
    expect(isNetworkAuthError(new Error('auth/wrong-password'))).toBe(false)
  })

  it('si Firebase falla por red y el hash local coincide, entra offline', async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(firebaseErr('auth/network-request-failed'))
    vi.mocked(validateOffline).mockReturnValue({
      userId: 'uid-001',
      email: 'cajera1@negocio.com',
      name: 'Cajera Uno',
      role: 'cashier',
      authorizedStores: ['store-1'],
    })

    const result = await signInWithRole('LIC-001', 'cajera1@negocio.com', 'pw', 'cashier')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.offlineSession).toBe(true)
      expect(result.profile.uid).toBe('uid-001')
    }
  })

  it('si Firebase falla por red y no hay hash, el error es genérico', async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(firebaseErr('auth/network-request-failed'))
    vi.mocked(validateOffline).mockReturnValue(null)

    const result = await signInWithRole('LIC-001', 'cajera1@negocio.com', 'pw', 'cashier')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/Credenciales incorrectas/)
  })

  it('credenciales incorrectas con red NO caen al hash local', async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(firebaseErr('auth/invalid-credential'))
    vi.mocked(validateOffline).mockReturnValue({
      userId: 'uid-001',
      email: 'cajera1@negocio.com',
      name: 'Cajera',
      role: 'cashier',
      authorizedStores: [],
    })

    const result = await signInWithRole('LIC-001', 'cajera1@negocio.com', 'wrong', 'cashier')
    expect(result.ok).toBe(false)
    expect(validateOffline).not.toHaveBeenCalled()
  })

  it('signInAutoDetect también entra offline ante auth/network-request-failed', async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(firebaseErr('auth/network-request-failed'))
    vi.mocked(validateOffline).mockReturnValue({
      userId: 'uid-admin',
      email: 'admin@negocio.com',
      name: 'Admin',
      role: 'admin',
      authorizedStores: [],
    })

    const result = await signInAutoDetect('LIC-001', 'admin@negocio.com', 'pw')
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.offlineSession).toBe(true)
      expect(result.profile.role).toBe('admin')
    }
  })

  it('reverifyOnlineOnly no cae al hash: red → still_offline, disabled → disabled', async () => {
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(firebaseErr('auth/network-request-failed'))
    await expect(reverifyOnlineOnly('LIC-001', 'a@b.com', 'pw')).resolves.toBe('still_offline')

    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(firebaseErr('auth/user-disabled'))
    await expect(reverifyOnlineOnly('LIC-001', 'a@b.com', 'pw')).resolves.toBe('disabled')
  })

  it('reverifyOnlineOnly no corta la sesión por un error pasajero (12/12)', async () => {
    for (const code of ['auth/too-many-requests', 'auth/internal-error', 'unavailable', 'deadline-exceeded']) {
      vi.mocked(signInWithEmailAndPassword).mockRejectedValue(firebaseErr(code))
      await expect(reverifyOnlineOnly('LIC-001', 'a@b.com', 'pw')).resolves.toBe('still_offline')
    }
    vi.mocked(signInWithEmailAndPassword).mockRejectedValue(new Error('sin código'))
    await expect(reverifyOnlineOnly('LIC-001', 'a@b.com', 'pw')).resolves.toBe('still_offline')
  })

  it('reverifyOnlineOnly: un perfil que no llegó del servidor no corta la sesión', async () => {
    vi.mocked(signInWithEmailAndPassword).mockResolvedValue({
      user: { uid: 'uid-1', email: 'a@b.com', getIdToken: vi.fn().mockResolvedValue('t') },
    } as never)
    vi.mocked(getDoc).mockResolvedValue({ exists: () => false, metadata: { fromCache: true } } as never)
    await expect(reverifyOnlineOnly('LIC-001', 'a@b.com', 'pw')).resolves.toBe('still_offline')

    vi.mocked(getDoc).mockResolvedValue({ exists: () => false, metadata: { fromCache: false } } as never)
    await expect(reverifyOnlineOnly('LIC-001', 'a@b.com', 'pw')).resolves.toBe('invalid')
  })

  it('classifyReverifyError solo corta con errores definitivos', () => {
    expect(classifyReverifyError(firebaseErr('auth/user-disabled'))).toBe('disabled')
    expect(classifyReverifyError(firebaseErr('auth/wrong-password'))).toBe('invalid')
    expect(classifyReverifyError(firebaseErr('auth/invalid-credential'))).toBe('invalid')
    expect(classifyReverifyError(firebaseErr('auth/user-not-found'))).toBe('invalid')
    expect(classifyReverifyError(firebaseErr('permission-denied'))).toBe('invalid')
    expect(classifyReverifyError(firebaseErr('auth/network-request-failed'))).toBe('still_offline')
    expect(classifyReverifyError(firebaseErr('unavailable'))).toBe('still_offline')
    expect(classifyReverifyError('raro')).toBe('still_offline')
  })
})
