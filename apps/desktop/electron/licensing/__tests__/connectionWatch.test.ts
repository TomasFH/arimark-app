/**
 * Vigía de conexión: avisa una sola vez por cada corte y cada vuelta.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('electron-log', () => ({
  default: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))

import {
  isConnectionOnline,
  reconnectedRecently,
  startConnectionWatch,
  stopConnectionWatch,
  tickConnectionWatch,
} from '../connectionWatch'

describe('connectionWatch', () => {
  let online = true
  const onOffline = vi.fn()
  const onOnline = vi.fn()
  const notify = vi.fn()

  function start() {
    startConnectionWatch({ isOnline: () => online, onOffline, onOnline, notify, intervalMs: 1_000 })
  }

  beforeEach(() => {
    online = true
    onOffline.mockReset()
    onOnline.mockReset()
    notify.mockReset()
  })

  afterEach(() => {
    stopConnectionWatch()
    vi.useRealTimers()
  })

  it('sin vigía cuenta como conectado', () => {
    expect(isConnectionOnline()).toBe(true)
  })

  it('arranca con lo que dice Windows, sin avisar', () => {
    online = false
    start()
    expect(isConnectionOnline()).toBe(false)
    expect(notify).not.toHaveBeenCalled()
    expect(onOffline).not.toHaveBeenCalled()
  })

  it('al cortarse avisa una vez, y al volver otra', () => {
    start()
    tickConnectionWatch()
    expect(notify).not.toHaveBeenCalled()

    online = false
    tickConnectionWatch()
    tickConnectionWatch()
    expect(onOffline).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenLastCalledWith(false)
    expect(isConnectionOnline()).toBe(false)

    online = true
    tickConnectionWatch()
    expect(onOnline).toHaveBeenCalledTimes(1)
    expect(notify).toHaveBeenLastCalledWith(true)
    expect(isConnectionOnline()).toBe(true)
  })

  it('mira solo cada tanto', () => {
    vi.useFakeTimers()
    start()
    online = false
    vi.advanceTimersByTime(999)
    expect(notify).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(notify).toHaveBeenCalledWith(false)
  })

  it('si falla lo que se hace al volver, igual avisa a las pantallas', async () => {
    onOnline.mockRejectedValueOnce(new Error('la nube no reconectó'))
    online = false
    start()
    online = true
    tickConnectionWatch()
    await Promise.resolve()
    expect(notify).toHaveBeenCalledWith(true)
  })

  it('si Windows no contesta, se queda con la última lectura', () => {
    start()
    startConnectionWatch({
      isOnline: () => { throw new Error('sin respuesta') },
      onOffline,
      onOnline,
      notify,
    })
    tickConnectionWatch()
    expect(isConnectionOnline()).toBe(true)
    expect(notify).not.toHaveBeenCalled()
  })

  it('recuerda por un rato que internet acaba de volver', () => {
    vi.useFakeTimers()
    online = false
    start()
    expect(reconnectedRecently(30_000)).toBe(false)
    online = true
    tickConnectionWatch()
    expect(reconnectedRecently(30_000)).toBe(true)
    vi.advanceTimersByTime(30_000)
    expect(reconnectedRecently(30_000)).toBe(false)
  })

  it('al cortarse de nuevo deja de contar como recién vuelto', () => {
    online = false
    start()
    online = true
    tickConnectionWatch()
    online = false
    tickConnectionWatch()
    expect(reconnectedRecently(30_000)).toBe(false)
  })
})
