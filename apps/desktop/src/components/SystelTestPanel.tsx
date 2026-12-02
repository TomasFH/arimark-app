/**
 * Pestaña «Systel» del panel de desarrollo. Solo modo dev.
 *
 * Prueba la Systel Cuora Max sin tocar nada de Kretz: elige el COM, lee la firma,
 * lee el formato de etiqueta y manda un PLU de prueba que después relee.
 * Todo lo que se habla con la balanza queda en el registro de abajo y en `systel.log`.
 */

import { useEffect, useState } from 'react'
import type { SystelConnection, SystelToolResult } from '../types/hw-api'

const STORAGE_KEY = 'dev:systel-test'

interface Saved {
  port: string
  address: string
  sector: string
}

function loadSaved(): Saved {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (raw) return { port: '', address: '20', sector: '2', ...(JSON.parse(raw) as Partial<Saved>) }
  } catch {
    // Se arranca con los valores de fábrica.
  }
  return { port: '', address: '20', sector: '2' }
}

const input = 'w-full rounded border border-line bg-input px-2 py-1 text-[11px] text-ink focus:border-line-accent focus:outline-none'
const button = 'w-full rounded bg-raised px-2 py-1.5 text-left text-[11px] font-semibold text-ink hover:bg-hover disabled:opacity-50'
const label = 'block text-[10px] text-muted'

function money(value: number): string {
  return `$${value.toLocaleString('es-AR')}`
}

export default function SystelTestPanel() {
  const [saved, setSaved] = useState<Saved>(loadSaved)
  const [ports, setPorts] = useState<{ path: string; label: string }[]>([])
  const [logFile, setLogFile] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [summary, setSummary] = useState<{ ok: boolean; text: string } | null>(null)
  const [lines, setLines] = useState<string[]>([])
  const [plu, setPlu] = useState({ pluNumber: '999', name: 'PRUEBA 999', price: '15000', pluCode: '999', saleType: 'weighed' as 'weighed' | 'unit' })
  const [readNumber, setReadNumber] = useState('999')

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
  }, [saved])

  async function refreshPorts() {
    const result = await window.hw.systelListPorts()
    if (!result.ok) {
      setSummary({ ok: false, text: `No se pudieron listar los COM: ${result.error}` })
      return
    }
    setPorts(result.data.ports)
    setLogFile(result.data.logFile)
    if (!saved.port && result.data.ports.length === 1) {
      setSaved(prev => ({ ...prev, port: result.data.ports[0]!.path }))
    }
  }

  useEffect(() => { void refreshPorts() }, [])

  function connection(): SystelConnection | null {
    const address = Number(saved.address)
    if (!saved.port) {
      setSummary({ ok: false, text: 'Elegí el COM de la balanza.' })
      return null
    }
    if (!Number.isInteger(address) || address < 0 || address > 255) {
      setSummary({ ok: false, text: 'La dirección tiene que ser un número de 0 a 255 (en el local era 20).' })
      return null
    }
    return { port: saved.port, address }
  }

  async function run<T>(title: string, call: () => Promise<SystelToolResult<T>>, describe: (data: T) => string) {
    setBusy(true)
    setSummary(null)
    try {
      const result = await call()
      const stamp = new Date().toLocaleTimeString('es-AR')
      setLines(prev => [...prev, `— ${stamp} · ${title}`, ...result.log].slice(-400))
      setSummary(result.ok ? { ok: true, text: describe(result.data) } : { ok: false, text: result.error })
    } catch (err) {
      setSummary({ ok: false, text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(false)
    }
  }

  function readSignature() {
    const conn = connection()
    if (!conn) return
    void run('Leer balanza', () => window.hw.systelReadSignature(conn), s =>
      `Contesta. Protocolo ${s.protocol}, ${s.priceDecimals} decimales, ${s.maxPlus} PLUs, ${s.capacityGrams / 1000} kg.` +
      (s.protocol === '0060' && s.priceDecimals === 0 ? ' Es la versión probada: se puede mandar el PLU.' : ' No es la versión probada: la app no va a escribir.'))
  }

  function readConfig() {
    const conn = connection()
    if (!conn) return
    void run('Leer formato de etiqueta', () => window.hw.systelReadConfig(conn), c =>
      `Pesable: ${c.weighedFormat ?? 'no encontrado'} · Unitario: ${c.unitFormat ?? 'no encontrado'}. ` +
      'Si el pesable empieza con 23, ya está el prefijo nuevo.')
  }

  function readPlu() {
    const conn = connection()
    if (!conn) return
    const pluNumber = Number(readNumber)
    void run(`Leer PLU ${readNumber}`, () => window.hw.systelReadPlu({ ...conn, pluNumber }), p =>
      p
        ? `PLU ${p.pluNumber}: «${p.name}», ${money(p.price1)}, código ${p.pluCode}, ${p.saleType === 'U' ? 'unitario' : 'pesable'}, sector ${p.sector}, EAN tipo ${p.eanType} ${p.eanFormat}.`
        : `La balanza no tiene el PLU ${readNumber}.`)
  }

  function testPlu() {
    const conn = connection()
    if (!conn) return
    const payload = {
      ...conn,
      sector: Number(saved.sector),
      plu: {
        pluNumber: Number(plu.pluNumber),
        name: plu.name,
        price: Number(plu.price),
        pluCode: Number(plu.pluCode),
        saleType: plu.saleType,
      },
    }
    void run(`Mandar PLU ${plu.pluNumber}`, () => window.hw.systelTestPlu(payload), t =>
      !t.read
        ? 'La balanza dijo ACK pero al releer no aparece el PLU. Mirá el registro.'
        : t.differences.length === 0
          ? `Quedó igual a lo enviado: «${t.read.name}», ${money(t.read.price1)}. Imprimí una etiqueta y escaneala en la caja.`
          : `La balanza guardó distinto: ${t.differences.join(', ')}. Mirá el registro.`)
  }

  async function copyLog() {
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setSummary({ ok: true, text: 'Registro copiado.' })
    } catch {
      setSummary({ ok: false, text: 'No se pudo copiar. El registro también está en el archivo de abajo.' })
    }
  }

  return (
    <div className="space-y-3 text-[11px]">
      <p className="text-[10px] text-muted">
        Cerrá la app instalada y el programa de Systel antes de probar: si alguno tiene el COM abierto, acá no anda.
      </p>

      <div className="space-y-1.5">
        <div className="flex items-end gap-1.5">
          <div className="min-w-0 flex-1">
            <label className={label} htmlFor="systel-port">COM</label>
            <select
              id="systel-port"
              className={input}
              value={saved.port}
              onChange={e => setSaved(prev => ({ ...prev, port: e.target.value }))}
            >
              <option value="">Elegir…</option>
              {saved.port && !ports.some(p => p.path === saved.port) && <option value={saved.port}>{saved.port} (no aparece)</option>}
              {ports.map(p => (
                <option key={p.path} value={p.path}>{p.path}{p.label !== p.path ? ` — ${p.label}` : ''}</option>
              ))}
            </select>
          </div>
          <button type="button" className="rounded bg-raised px-2 py-1 text-[10px] text-ink hover:bg-hover" onClick={() => { void refreshPorts() }}>
            Actualizar
          </button>
        </div>
        <div className="flex gap-1.5">
          <div className="flex-1">
            <label className={label} htmlFor="systel-address">Dirección</label>
            <input id="systel-address" className={input} inputMode="numeric" value={saved.address} onChange={e => setSaved(prev => ({ ...prev, address: e.target.value }))} />
          </div>
          <div className="flex-1">
            <label className={label} htmlFor="systel-sector">Sector</label>
            <input id="systel-sector" className={input} inputMode="numeric" value={saved.sector} onChange={e => setSaved(prev => ({ ...prev, sector: e.target.value }))} />
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <button type="button" className={button} disabled={busy} onClick={readSignature}>1. Leer balanza</button>
        <button type="button" className={button} disabled={busy} onClick={readConfig}>2. Leer formato de etiqueta</button>
      </div>

      <fieldset className="space-y-1.5 rounded border border-line p-2">
        <legend className="px-1 text-[10px] text-muted">3. PLU de prueba</legend>
        <div className="flex gap-1.5">
          <div className="w-16">
            <label className={label} htmlFor="systel-plu">PLU</label>
            <input id="systel-plu" className={input} inputMode="numeric" value={plu.pluNumber} onChange={e => setPlu(prev => ({ ...prev, pluNumber: e.target.value }))} />
          </div>
          <div className="min-w-0 flex-1">
            <label className={label} htmlFor="systel-name">Nombre (18)</label>
            <input id="systel-name" className={input} value={plu.name} onChange={e => setPlu(prev => ({ ...prev, name: e.target.value }))} />
          </div>
        </div>
        <div className="flex gap-1.5">
          <div className="flex-1">
            <label className={label} htmlFor="systel-price">Precio ($ enteros)</label>
            <input id="systel-price" className={input} inputMode="numeric" value={plu.price} onChange={e => setPlu(prev => ({ ...prev, price: e.target.value }))} />
          </div>
          <div className="w-20">
            <label className={label} htmlFor="systel-code">Código</label>
            <input id="systel-code" className={input} inputMode="numeric" value={plu.pluCode} onChange={e => setPlu(prev => ({ ...prev, pluCode: e.target.value }))} />
          </div>
        </div>
        <div className="flex gap-3 text-[11px] text-ink">
          <label className="flex items-center gap-1">
            <input type="radio" name="systel-sale" checked={plu.saleType === 'weighed'} onChange={() => setPlu(prev => ({ ...prev, saleType: 'weighed' }))} />
            Pesable
          </label>
          <label className="flex items-center gap-1">
            <input type="radio" name="systel-sale" checked={plu.saleType === 'unit'} onChange={() => setPlu(prev => ({ ...prev, saleType: 'unit' }))} />
            Unitario
          </label>
        </div>
        <button type="button" className={button} disabled={busy} onClick={testPlu}>Mandar y releer</button>
      </fieldset>

      <div className="flex items-end gap-1.5">
        <div className="w-16">
          <label className={label} htmlFor="systel-read">PLU</label>
          <input id="systel-read" className={input} inputMode="numeric" value={readNumber} onChange={e => setReadNumber(e.target.value)} />
        </div>
        <button type="button" className={`${button} flex-1`} disabled={busy} onClick={readPlu}>Leer PLU (sin escribir)</button>
      </div>

      {busy && <p className="text-[11px] text-muted">Hablando con la balanza…</p>}
      {summary && (
        <p role="status" className={`rounded px-2 py-1.5 text-[11px] ${summary.ok ? 'bg-raised text-ink' : 'bg-raised text-danger'}`}>
          {summary.text}
        </p>
      )}

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] text-muted">Registro</span>
          <span className="flex gap-2">
            <button type="button" className="text-[10px] text-muted hover:text-ink" onClick={() => { void copyLog() }}>Copiar</button>
            <button type="button" className="text-[10px] text-muted hover:text-ink" onClick={() => setLines([])}>Limpiar</button>
          </span>
        </div>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-app p-2 font-mono text-[10px] leading-snug text-ink">
          {lines.length > 0 ? lines.join('\n') : 'Todavía no se habló con la balanza.'}
        </pre>
        {logFile && <p className="break-all text-[10px] text-muted">También queda en {logFile}</p>}
      </div>
    </div>
  )
}
