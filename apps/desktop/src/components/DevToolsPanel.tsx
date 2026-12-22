/**
 * Panel de diagnóstico — visible solo en modo dev, oculto en producción.
 *
 * Tabs:
 *  - "Hardware": estado en tiempo real, configuración KRETZ, log de eventos.
 *  - "PLUs": crear/editar PLUs en la balanza KRETZ (real o mock según KRETZ_PORT).
 */

import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import PluManagerPanel from './PluManagerPanel'
import { clearShiftConsultCache } from '../lib/shiftConsultCache'
import { seedDevScreens } from '../lib/devScreenSamples'
import SystelTestPanel from './SystelTestPanel'
import type { HardwareStatus, HardwareConfig } from '../types/hw-api'

const APP_ENV = import.meta.env['VITE_APP_ENV'] as string

// ---------------------------------------------------------------------------
// Tipos internos
// ---------------------------------------------------------------------------

type TabId = 'hardware' | 'plus' | 'sales' | 'systel'

interface LogEntry {
  id: number
  time: string
  level: 'info' | 'warn' | 'error'
  message: string
}

function nowTime(): string {
  return new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

// ---------------------------------------------------------------------------
// Sub-componente: indicador de estado
// ---------------------------------------------------------------------------

function StatusDot({ status }: { status: 'connected' | 'disconnected' | 'error' | 'unknown' }) {
  const colors = {
    connected: 'bg-green-400',
    disconnected: 'bg-muted',
    error: 'bg-red-500 animate-pulse',
    unknown: 'bg-input',
  }
  const labels = {
    connected: 'Conectado',
    disconnected: 'Desconectado',
    error: 'Error',
    unknown: 'Desconocido',
  }
  return (
    <span className="flex items-center gap-1.5">
      <span className={`inline-block h-2 w-2 rounded-full ${colors[status]}`} />
      <span className="text-xs text-muted">{labels[status]}</span>
    </span>
  )
}

// ---------------------------------------------------------------------------
// Sub-componente: tab Hardware
// ---------------------------------------------------------------------------

function HardwareTab({ onLog }: { onLog: (entry: Omit<LogEntry, 'id'>) => void }) {
  const [hwStatus, setHwStatus] = useState<HardwareStatus>({ scale: 'disconnected' })
  const [config, setConfig] = useState<HardwareConfig>({})
  const [editPort, setEditPort] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const [detecting, setDetecting] = useState(false)
  const [detectMsg, setDetectMsg] = useState('')

  // Cargar estado y config al montar
  useEffect(() => {
    window.hw.getHardwareStatus().then(r => {
      if (r.ok) setHwStatus(r.data)
    })
    window.hw.getHardwareConfig().then(r => {
      if (r.ok) {
        setConfig(r.data)
        setEditPort(r.data.kretzPort ?? '')
      }
    })
  }, [])

  // Suscribirse a cambios de estado en tiempo real
  useEffect(() => {
    const unsub = window.hw.onHardwareStatusChange(status => {
      setHwStatus(status)
      if (status.scale === 'connected') onLog({ time: nowTime(), level: 'info', message: 'KRETZ conectada' })
      if (status.scale === 'disconnected') onLog({ time: nowTime(), level: 'warn', message: 'KRETZ desconectada' })
      if (status.scale === 'error') onLog({ time: nowTime(), level: 'error', message: 'KRETZ — error de conexión' })
    })
    return unsub
  }, [onLog])

  async function handleDetect() {
    setDetecting(true)
    setDetectMsg('')
    setSaveMsg('')
    onLog({ time: nowTime(), level: 'info', message: 'Detectando balanza en los puertos serie…' })
    try {
      const result = await window.hw.kretzDetectPort()
      if (result.ok) {
        const port = result.data.port
        setConfig(prev => ({ ...prev, kretzPort: port }))
        setEditPort(port)
        setDetectMsg(`Balanza detectada en ${port} y conectada.`)
        onLog({ time: nowTime(), level: 'info', message: `Balanza detectada en ${port}` })
      } else {
        setDetectMsg(result.error)
        onLog({ time: nowTime(), level: 'warn', message: `Detección: ${result.error}` })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setDetectMsg(`Error: ${msg}`)
      onLog({ time: nowTime(), level: 'error', message: `Detección falló: ${msg}` })
    } finally {
      setDetecting(false)
    }
  }

  async function handleSave() {
    setSaving(true)
    setSaveMsg('')
    try {
      const payload: Record<string, string> = {}
      if (editPort !== (config.kretzPort ?? '')) payload['kretzPort'] = editPort

      if (Object.keys(payload).length === 0) {
        setSaveMsg('Sin cambios.')
        return
      }

      const result = await window.hw.setHardwareConfig(payload)
      if (result.ok) {
        setSaveMsg('Guardado. Reiniciá la app para aplicar los cambios.')
        setConfig(prev => ({ ...prev, kretzPort: editPort || undefined }))
        onLog({ time: nowTime(), level: 'info', message: 'Configuración de hardware guardada' })
      } else {
        setSaveMsg(`Error: ${result.error}`)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-3">
      {/* Estado en tiempo real */}
      <div className="rounded-lg bg-raised p-3 space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Estado en vivo</p>
        <div className="grid gap-2">
          <div className="rounded bg-panel/60 p-2 space-y-1">
            <p className="text-[10px] font-semibold text-muted">Balanza KRETZ</p>
            <StatusDot status={hwStatus.scale} />
            <p className="text-[10px] text-subtle">Puerto: {config.kretzPort || 'mock'}</p>
          </div>
        </div>
      </div>

      {/* Detección automática de la balanza */}
      <div className="rounded-lg bg-raised p-3 space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Detectar balanza</p>
        <p className="text-[10px] text-subtle leading-relaxed">
          Sondea todos los puertos COM y se conecta al que responda. Cerrá iTegra antes de detectar.
        </p>
        <button
          onClick={handleDetect}
          disabled={detecting}
          className="w-full rounded border border-line bg-raised py-1.5 text-xs font-semibold text-ink hover:bg-hover disabled:opacity-40"
        >
          {detecting ? 'Detectando…' : 'Detectar balanza automáticamente'}
        </button>
        {detectMsg && (
          <p className={`text-[10px] ${detectMsg.startsWith('Error') || detectMsg.startsWith('No se detectó') ? 'text-red-400' : 'text-green-400'}`}>
            {detectMsg}
          </p>
        )}
      </div>

      {/* Configuración de hardware */}
      <div className="rounded-lg bg-raised p-3 space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Configurar hardware</p>

        <div>
          <label className="text-[10px] text-muted">Puerto KRETZ (ej. COM11; vacío en pnpm dev = mock)</label>
          <input
            type="text"
            value={editPort}
            onChange={e => setEditPort(e.target.value)}
            placeholder="COM8"
            className="mt-0.5 w-full rounded bg-panel px-2 py-1.5 text-xs text-ink placeholder:text-subtle focus:outline-none focus:ring-1 focus:ring-accent"
          />
        </div>
        {saveMsg && (
          <p className={`text-[10px] ${saveMsg.startsWith('Error') ? 'text-red-400' : 'text-green-400'}`}>
            {saveMsg}
          </p>
        )}

        <button
          onClick={handleSave}
          disabled={saving}
          className="w-full rounded border border-line bg-raised py-1.5 text-xs font-semibold text-ink hover:bg-hover disabled:opacity-40"
        >
          {saving ? 'Guardando…' : 'Guardar y reiniciar para aplicar'}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sub-componente: log de eventos
// ---------------------------------------------------------------------------

function EventLog({ entries }: { entries: LogEntry[] }) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [entries])

  const levelColors: Record<LogEntry['level'], string> = {
    info: 'text-muted',
    warn: 'text-yellow-400',
    error: 'text-red-400',
  }

  return (
    <div className="rounded-lg bg-raised p-2 space-y-1">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted mb-1">
        Log de eventos ({entries.length})
      </p>
      <div className="h-28 overflow-y-auto space-y-0.5 font-mono">
        {entries.length === 0 && (
          <p className="text-[10px] text-subtle italic">Sin eventos aún…</p>
        )}
        {entries.map(e => (
          <div key={e.id} className="flex gap-1.5 text-[10px]">
            <span className="shrink-0 text-subtle">{e.time}</span>
            <span className={`${levelColors[e.level]}`}>{e.message}</span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sub-componente: tab Ventas de prueba (solo dev)
// ---------------------------------------------------------------------------

function SalesTab({ onLog, onDataChanged, storeId }: { onLog: (entry: Omit<LogEntry, 'id'>) => void; onDataChanged?: () => void; storeId?: string }) {
  const [count, setCount] = useState('10')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function generate(n: number) {
    setBusy(true)
    setMsg('')
    try {
      const result = await window.hw.devGenerateSales({ count: n })
      if (result.ok) {
        setMsg(`✓ ${result.data.created} venta(s) generada(s)`)
        onLog({ time: nowTime(), level: 'info', message: `${result.data.created} ventas de prueba generadas` })
        onDataChanged?.()
      } else {
        setMsg(`Error: ${result.error}`)
        onLog({ time: nowTime(), level: 'error', message: `Generar ventas: ${result.error}` })
      }
    } finally {
      setBusy(false)
    }
  }

  const parsedCount = Math.max(1, Math.min(200, parseInt(count, 10) || 0))

  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-raised p-3 space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Ventas ficticias</p>
        <p className="text-[10px] text-muted leading-relaxed">
          Genera ventas confirmadas en el turno actual usando el catálogo real. Sirve para probar
          la lista de ventas, el balance en efectivo y el cierre de caja. Solo en modo dev.
        </p>

        <button
          onClick={() => void generate(1)}
          disabled={busy}
          className="w-full rounded border border-success/40 bg-success/15 py-1.5 text-xs font-semibold text-success hover:bg-success/20 disabled:opacity-40"
        >
          + 1 venta
        </button>

        <div className="flex items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            value={count}
            onChange={e => setCount(e.target.value.replace(/[^0-9]/g, ''))}
            className="w-16 rounded bg-panel px-2 py-1.5 text-xs text-ink text-center focus:outline-none focus:ring-1 focus:ring-accent"
          />
          <button
            onClick={() => void generate(parsedCount)}
            disabled={busy}
            className="flex-1 rounded border border-line bg-raised py-1.5 text-xs font-semibold text-ink hover:bg-hover disabled:opacity-40"
          >
            {busy ? 'Generando…' : `Generar ${parsedCount} ventas`}
          </button>
        </div>

        {msg && (
          <p className={`text-[10px] ${msg.startsWith('Error') ? 'text-red-400' : 'text-green-400'}`}>{msg}</p>
        )}
      </div>
      {storeId && <ScreensSampleBlock onLog={onLog} onDataChanged={onDataChanged} storeId={storeId} />}
      <ShiftSampleBlock onLog={onLog} onDataChanged={onDataChanged} />
      <CashStatusSampleBlock onLog={onLog} onDataChanged={onDataChanged} />
      <WeekOrdersBlock onLog={onLog} onDataChanged={onDataChanged} />
    </div>
  )
}

/** Pedidos repartidos en la semana, para ver la pantalla de Pedidos con muchos. */
function WeekOrdersBlock({ onLog, onDataChanged }: { onLog: (entry: Omit<LogEntry, 'id'>) => void; onDataChanged?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function load() {
    setBusy(true)
    setMsg('')
    try {
      const result = await window.hw.devSeedWeekOrders()
      if (result.ok) {
        setMsg(`✓ ${result.data.orders} pedidos cargados`)
        onLog({ time: nowTime(), level: 'info', message: 'Pedidos de ejemplo cargados' })
        onDataChanged?.()
      } else {
        setMsg(`Error: ${result.error}`)
        onLog({ time: nowTime(), level: 'error', message: `Pedidos de ejemplo: ${result.error}` })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg bg-raised p-3 space-y-2">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Pedidos de la semana</p>
      <p className="text-[10px] text-muted leading-relaxed">
        19 pedidos: hoy, mañana, pasado, uno más de esta semana y la que viene, de 3 a 5 por día. Cada clic suma más.
      </p>
      <button
        onClick={() => void load()}
        disabled={busy}
        className="w-full rounded border border-success/40 bg-success/15 py-1.5 text-xs font-semibold text-success hover:bg-success/20 disabled:opacity-40"
      >
        {busy ? 'Cargando…' : 'Cargar pedidos de la semana'}
      </button>
      {msg && (
        <p className={`text-[10px] ${msg.startsWith('Error') ? 'text-red-400' : 'text-green-400'}`}>{msg}</p>
      )}
    </div>
  )
}

/** Turno de ejemplo: varios movimientos de cada pestaña de «Consultar turno». */
function ShiftSampleBlock({ onLog, onDataChanged }: { onLog: (entry: Omit<LogEntry, 'id'>) => void; onDataChanged?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function load() {
    setBusy(true)
    setMsg('')
    try {
      const result = await window.hw.devSeedShiftSample()
      if (result.ok) {
        const c = result.data
        setMsg(
          `✓ Ventas ${c.sales} · Gastos ${c.expenses} · Aportes ${c.injects} · Efectivo por digital ${c.sobre} · `
          + `Fiados ${c.debts} · Señas ${c.deposits} · Vales ${c.vales} · Entregas parciales ${c.partials}`,
        )
        onLog({ time: nowTime(), level: 'info', message: 'Turno de ejemplo cargado para Consultar turno' })
        clearShiftConsultCache()
        onDataChanged?.()
      } else {
        setMsg(`Error: ${result.error}`)
        onLog({ time: nowTime(), level: 'error', message: `Turno de ejemplo: ${result.error}` })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg bg-raised p-3 space-y-2">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Turno de ejemplo</p>
      <p className="text-[10px] text-muted leading-relaxed">
        Carga en el turno abierto varios movimientos de cada pestaña de «Consultar turno» (ventas,
        gastos, aportes, efectivo por digital, fiados, señas, vales y entregas parciales), con
        anulados y corregidos. Cada clic suma más. Solo en modo dev.
      </p>
      <button
        onClick={() => void load()}
        disabled={busy}
        className="w-full rounded border border-success/40 bg-success/15 py-1.5 text-xs font-semibold text-success hover:bg-success/20 disabled:opacity-40"
      >
        {busy ? 'Cargando…' : 'Cargar turno de ejemplo'}
      </button>
      {msg && (
        <p className={`text-[10px] ${msg.startsWith('Error') ? 'text-red-400' : 'text-green-400'}`}>{msg}</p>
      )}
    </div>
  )
}

/** Datos para probar pantallas: Mercadería, Proveedores, Sebo, Entre locales y Vales. */
function ScreensSampleBlock({ onLog, onDataChanged, storeId }: { onLog: (entry: Omit<LogEntry, 'id'>) => void; onDataChanged?: () => void; storeId: string }) {
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<{ done: string[]; skipped: string[] } | null>(null)

  async function load() {
    setBusy(true)
    setReport(null)
    try {
      const result = await seedDevScreens(window.hw, storeId)
      setReport(result)
      onLog({ time: nowTime(), level: result.skipped.length > 0 ? 'warn' : 'info', message: `Datos para pantallas: ${result.done.length} partes cargadas, ${result.skipped.length} salteadas` })
      onDataChanged?.()
    } catch (err) {
      setReport({ done: [], skipped: [String(err)] })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg bg-raised p-3 space-y-2">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Datos para probar pantallas</p>
      <p className="text-[10px] text-muted leading-relaxed">
        Visitas de mercadería con deuda (Mercadería recibida y Proveedores), 18 entregas de sebo,
        12 envíos entre locales (de 1 a 8 productos) y vales de dos empleados. Se cargan como los cargaría una cajera,
        en el turno abierto. Mejor con un jefe (crea local y empleados si faltan). Cada clic suma más.
      </p>
      <button
        onClick={() => void load()}
        disabled={busy}
        className="w-full rounded border border-success/40 bg-success/15 py-1.5 text-xs font-semibold text-success hover:bg-success/20 disabled:opacity-40"
      >
        {busy ? 'Cargando…' : 'Cargar datos para pantallas'}
      </button>
      {report && (
        <div className="space-y-1 text-[10px]">
          {report.done.map(line => <p key={line} className="text-green-400">✓ {line}</p>)}
          {report.skipped.map(line => <p key={line} className="text-red-400">✗ {line}</p>)}
        </div>
      )}
    </div>
  )
}

/** Turnos cerrados con cada estado de caja, para ver el Historial. */
function CashStatusSampleBlock({ onLog, onDataChanged }: { onLog: (entry: Omit<LogEntry, 'id'>) => void; onDataChanged?: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  async function load() {
    setBusy(true)
    setMsg('')
    try {
      const result = await window.hw.devSeedCashStatusSample()
      if (result.ok) {
        setMsg(`✓ ${result.data.shifts} turnos cerrados cargados`)
        onLog({ time: nowTime(), level: 'info', message: 'Turnos de ejemplo para el estado de la caja' })
        onDataChanged?.()
      } else {
        setMsg(`Error: ${result.error}`)
        onLog({ time: nowTime(), level: 'error', message: `Estado de la caja: ${result.error}` })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-lg bg-raised p-3 space-y-2">
      <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Estado de la caja</p>
      <p className="text-[10px] text-muted leading-relaxed">
        7 turnos cerrados de días anteriores: exacto, dentro del margen (faltó y sobró), faltó,
        sobró, sin margen guardado y sin anotar. La nota de cada turno dice qué probar.
      </p>
      <button
        onClick={() => void load()}
        disabled={busy}
        className="w-full rounded border border-success/40 bg-success/15 py-1.5 text-xs font-semibold text-success hover:bg-success/20 disabled:opacity-40"
      >
        {busy ? 'Cargando…' : 'Cargar turnos cerrados'}
      </button>
      {msg && (
        <p className={`text-[10px] ${msg.startsWith('Error') ? 'text-red-400' : 'text-green-400'}`}>{msg}</p>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

export default function DevToolsPanel({ onDataChanged, storeId }: { onDataChanged?: () => void; storeId?: string } = {}) {
  if (APP_ENV === 'production') return null

  const isSandbox = APP_ENV === 'dev'
  const [tab, setTab] = useState<TabId>('hardware')
  const [open, setOpen] = useState(false)
  const [logEntries, setLogEntries] = useState<LogEntry[]>([])
  const logCounter = useRef(0)

  function addLog(entry: Omit<LogEntry, 'id'>) {
    setLogEntries(prev => {
      const next = [...prev, { ...entry, id: ++logCounter.current }]
      return next.length > 100 ? next.slice(-100) : next
    })
  }

  const envLabel = isSandbox ? 'DEV — SANDBOX' : 'DEV — CAMPO'
  const envColor = isSandbox ? 'text-yellow-500 border-yellow-700/50 bg-yellow-950/20' : 'text-orange-400 border-orange-700/50 bg-orange-950/20'

  return (
    <div className={`border-t ${envColor}`}>
      {/* Header colapsable */}
      <button
        onClick={() => setOpen(o => !o)}
        className="flex w-full items-center justify-between px-3 py-2"
      >
        <span className={`text-[10px] font-bold uppercase tracking-wide ${isSandbox ? 'text-yellow-500' : 'text-orange-400'}`}>
          {envLabel}
        </span>
        <span className={`text-[10px] ${isSandbox ? 'text-yellow-600' : 'text-orange-600'}`}>
          {open ? '▲' : '▼'}
        </span>
      </button>

      {/* Flota sobre la caja con scroll propio: abrirlo no estira ni corre la pantalla. */}
      {open && createPortal(
        <div className="fixed bottom-3 right-3 z-30 flex max-h-[80vh] w-[min(27rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-lg">
          <button
            onClick={() => setOpen(false)}
            className="flex w-full shrink-0 items-center justify-between border-b border-line px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-ink hover:bg-hover"
          >
            <span>{envLabel}</span>
            <span>Contraer ▼</span>
          </button>
          <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2">
          {/* Tabs */}
          <div className="flex gap-1">
            <button
              onClick={() => setTab('hardware')}
              className={`flex-1 rounded py-1 text-[10px] font-semibold transition-colors ${
                tab === 'hardware'
                  ? 'bg-input text-ink'
                  : 'bg-raised text-muted hover:bg-hover'
              }`}
            >
              Hardware
            </button>
            <button
              onClick={() => setTab('plus')}
              className={`flex-1 rounded py-1 text-[10px] font-semibold transition-colors ${
                tab === 'plus'
                  ? 'bg-input text-ink'
                  : 'bg-raised text-muted hover:bg-hover'
              }`}
            >
              PLUs
            </button>
            <button
              onClick={() => setTab('sales')}
              className={`flex-1 rounded py-1 text-[10px] font-semibold transition-colors ${
                tab === 'sales'
                  ? 'bg-input text-ink'
                  : 'bg-raised text-muted hover:bg-hover'
              }`}
            >
              Ventas
            </button>
            {isSandbox && (
              <button
                onClick={() => setTab('systel')}
                className={`flex-1 rounded py-1 text-[10px] font-semibold transition-colors ${
                  tab === 'systel'
                    ? 'bg-input text-ink'
                    : 'bg-raised text-muted hover:bg-hover'
                }`}
              >
                Systel
              </button>
            )}
          </div>

          {tab === 'hardware' && (
            <div className="space-y-2">
              <HardwareTab onLog={addLog} />
              <EventLog entries={logEntries} />
            </div>
          )}

          {tab === 'plus' && (
            <PluManagerPanel />
          )}

          {tab === 'systel' && isSandbox && (
            <SystelTestPanel />
          )}

          {tab === 'sales' && (
            <div className="space-y-2">
              <SalesTab onLog={addLog} onDataChanged={onDataChanged} storeId={storeId} />
              <EventLog entries={logEntries} />
            </div>
          )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}
