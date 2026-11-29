import '@testing-library/jest-dom'

// Node 25+ expone localStorage vacío si no hay --localstorage-file.
// jsdom no lo pisa, y las pantallas que leen el modo de billetes se caen.
if (typeof globalThis.localStorage?.getItem !== 'function') {
  const data = new Map<string, string>()
  const storage: Storage = {
    get length() { return data.size },
    clear() { data.clear() },
    getItem(key) { return data.has(key) ? (data.get(key) ?? null) : null },
    key(index) { return [...data.keys()][index] ?? null },
    removeItem(key) { data.delete(key) },
    setItem(key, value) { data.set(String(key), String(value)) },
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: storage })
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, 'localStorage', { configurable: true, writable: true, value: storage })
  }
}
