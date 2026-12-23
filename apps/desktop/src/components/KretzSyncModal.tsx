/**
 * Modal de carga masiva del catálogo a la balanza enchufada (Kretz o Systel).
 *
 * 1. Pregunta qué balanza está enchufada (solo lectura).
 * 2. Si es una Systel y hay productos que quedan con el mismo nombre al cortarlo
 *    a 18 letras, los muestra y espera que se confirme.
 * 3. Muestra en tiempo real el progreso (barra + PLU actual) para que nadie
 *    desenchufe la balanza antes de tiempo.
 * 4. Al terminar, el resumen: bien, distintos (Systel), con error y omitidos.
 */
import { useEffect, useState, useRef } from 'react'
import type {
  KretzSyncProgress,
  KretzSyncResult,
  KretzSyncSkipped,
  ScaleNameCollision,
  StoreRow,
  SystelSyncResult,
} from '../types/hw-api'
import { Button, Modal } from './ui'

type Phase = 'confirm' | 'detecting' | 'names' | 'running' | 'done' | 'error'
type Brand = 'kretz' | 'systel'

interface Props {
  storeId: string
  store: StoreRow | undefined
  onClose: () => void
}

const BRAND_LABEL: Record<Brand, string> = { kretz: 'Kretz', systel: 'Systel' }

/** Campos de la Systel, como se le explican a quien carga. */
const FIELD_LABEL: Record<string, string> = {
  name: 'nombre',
  price1: 'precio',
  price2: 'precio',
  pluCode: 'código',
  pluNumber: 'número de PLU',
  sector: 'sector',
  saleType: 'por kilo o por unidad',
  eanType: 'etiqueta',
  eanFormat: 'etiqueta',
  expiryDays: 'vencimiento',
  tareGrams: 'tara',
}

function describeFields(fields: string[]): string {
  const labels = [...new Set(fields.map(f => FIELD_LABEL[f] ?? f))]
  return `quedó distinto: ${labels.join(', ')}`
}

function skipReason(skip: KretzSyncSkipped, brand: Brand | null): string {
  switch (skip.reason) {
    case 'no_price': return 'sin precio cargado'
    case 'price_too_high': return brand === 'systel' ? 'precio supera $999.999' : 'precio supera $99.999'
    case 'bad_name': return 'el nombre no tiene letras que la balanza pueda mostrar'
    case 'bad_plu': return 'número de PLU fuera de rango'
    case 'sum_code': return 'en esta balanza el 999 es el total del ticket; se escribe en la caja'
  }
}

function isSystelResult(r: KretzSyncResult | SystelSyncResult): r is SystelSyncResult {
  return 'differs' in r
}

export default function KretzSyncModal({ storeId, store, onClose }: Props) {
  const [phase, setPhase] = useState<Phase>('confirm')
  const [brand, setBrand] = useState<Brand | null>(null)
  const [port, setPort] = useState<string | null>(null)
  const [collisions, setCollisions] = useState<ScaleNameCollision[]>([])
  const [progress, setProgress] = useState<KretzSyncProgress | null>(null)
  const [result, setResult] = useState<KretzSyncResult | SystelSyncResult | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const unsubRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    return () => { unsubRef.current?.() }
  }, [])

  async function handleStart() {
    setPhase('detecting')
    setBrand(null)
    setPort(null)
    setCollisions([])
    setProgress(null)
    setResult(null)
    setErrorMsg(null)

    const detected = await window.hw.scaleDetect(storeId)
    if (!detected.ok) {
      setErrorMsg(detected.error)
      setPhase('error')
      return
    }
    setBrand(detected.data.brand)
    if (detected.data.brand === 'kretz') {
      await runLoad('kretz')
      return
    }
    setPort(detected.data.port)
    if (detected.data.collisions.length > 0) {
      setCollisions(detected.data.collisions)
      setPhase('names')
      return
    }
    await runLoad('systel')
  }

  async function runLoad(kind: Brand) {
    setPhase('running')
    setProgress(null)
    unsubRef.current = window.hw.onKretzSyncProgress(p => setProgress(p))

    const r = kind === 'kretz'
      ? await window.hw.kretzSyncCatalog(storeId)
      : await window.hw.systelSyncCatalog(storeId)

    unsubRef.current?.()
    unsubRef.current = null

    if (!r.ok) {
      setErrorMsg(r.error)
      setPhase('error')
      return
    }
    setResult(r.data)
    setPhase('done')
  }

  const pct = progress && progress.total > 0
    ? Math.round((progress.current / progress.total) * 100)
    : 0

  const brandName = brand ? BRAND_LABEL[brand] : null

  const titles: Record<Phase, string> = {
    confirm: 'Cargar catálogo en la balanza',
    detecting: 'Buscando la balanza…',
    names: 'Nombres que se repiten en la Systel',
    running: brandName ? `Cargando la balanza ${brandName}…` : 'Cargando en la balanza…',
    error: 'No se pudo cargar',
    done: 'Carga finalizada',
  }

  const canDismiss = phase !== 'running' && phase !== 'detecting'

  const footer = (() => {
    if (phase === 'confirm') {
      return (
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={() => void handleStart()}>Cargar en balanza</Button>
        </>
      )
    }
    if (phase === 'names') {
      return (
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose}>Cancelar</Button>
          <Button variant="primary" onClick={() => void runLoad('systel')}>Cargar igual</Button>
        </>
      )
    }
    if (phase === 'error') {
      return (
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose}>Cerrar</Button>
          <Button variant="primary" onClick={() => void handleStart()}>Reintentar</Button>
        </>
      )
    }
    if (phase === 'done') {
      return <Button variant="primary" onClick={onClose}>Listo</Button>
    }
    return undefined
  })()

  const unplugWarning = (
    <div className="mt-3 rounded-xl border border-warning/30 bg-warning-soft px-3 py-2">
      <p className="text-xs text-ink">No desenchufes la balanza durante la carga.</p>
    </div>
  )

  return (
    <Modal
      open
      onClose={onClose}
      closeOnOverlay={canDismiss}
      closeOnEscape={canDismiss}
      title={titles[phase]}
      size="md"
      footer={footer}
    >
      {phase === 'confirm' && (
        <>
          <p className="text-sm leading-relaxed text-muted">
            Se enviarán todos los productos con PLU y precio del local
            {store ? <span className="text-ink"> «{store.name}»</span> : ''} a la balanza
            conectada por USB (Kretz o Systel). Los PLUs existentes se actualizan; no se borra ninguno.
          </p>
          {unplugWarning}
        </>
      )}

      {phase === 'detecting' && (
        <p className="text-sm text-muted">Buscando la balanza enchufada…</p>
      )}

      {phase === 'names' && (
        <>
          <p className="text-sm leading-relaxed text-muted">
            La Systel muestra solo 18 letras. Estos productos se van a ver con el mismo nombre en la balanza:
          </p>
          <ul className="mt-3 max-h-56 space-y-2 overflow-auto">
            {collisions.map(c => (
              <li key={c.systelName} className="rounded-xl border border-line bg-raised px-3 py-2">
                <p className="font-mono text-sm font-semibold text-ink">{c.systelName}</p>
                <ul className="mt-1 space-y-0.5">
                  {c.products.map(p => (
                    <li key={p.pluNumber} className="text-xs text-muted">
                      PLU {p.pluNumber} · {p.name}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Se pueden cargar igual: cada uno tiene su PLU y su precio. Si tienen que distinguirse en la
            balanza, los jefes pueden cambiar los nombres en el catálogo antes de cargar.
          </p>
        </>
      )}

      {phase === 'running' && (
        <>
          {brandName && (
            <p className="mb-1 text-xs text-muted">
              Balanza {brandName}{port ? ` en ${port}` : ''}
            </p>
          )}
          <p className="text-sm text-muted">
            {progress
              ? `PLU ${progress.pluNumber} — ${progress.name} (${progress.current} de ${progress.total})`
              : 'Preparando la carga…'}
          </p>
          <div className="mt-4 h-3 w-full overflow-hidden rounded-full bg-raised">
            <div
              className="h-full bg-accent transition-all duration-150"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-1 text-right text-xs text-muted">{pct}%</p>
          {unplugWarning}
        </>
      )}

      {phase === 'error' && (
        <div className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">
          {errorMsg}
        </div>
      )}

      {phase === 'done' && result && (
        <div className="space-y-2 text-sm">
          {brandName && (
            <p className="text-xs text-muted">
              Balanza {brandName}{port ? ` en ${port}` : ''}
            </p>
          )}

          {isSystelResult(result) && result.stoppedEarly && (
            <div className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-danger">
              <p>{result.stoppedEarly}</p>
              {result.notSent > 0 && (
                <p className="mt-1 text-xs">
                  {result.notSent === 1
                    ? 'Quedó 1 producto sin mandar.'
                    : `Quedaron ${result.notSent} productos sin mandar.`}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-between rounded-xl border border-success/30 bg-success/10 px-3 py-2">
            <span className="text-success-ink">Enviados correctamente</span>
            <span className="font-semibold tabular-nums text-success-ink">{result.succeeded}</span>
          </div>

          {isSystelResult(result) && result.differs.length > 0 && (
            <div className="rounded-xl border border-warning/30 bg-warning-soft px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="text-ink">La balanza los guardó distinto</span>
                <span className="font-semibold tabular-nums text-ink">{result.differs.length}</span>
              </div>
              <ul className="mt-1.5 max-h-28 space-y-0.5 overflow-auto">
                {result.differs.map(d => (
                  <li key={d.pluNumber} className="text-xs text-ink">
                    PLU {d.pluNumber} ({d.name}): {describeFields(d.fields)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.failed.length > 0 && (
            <div className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="text-danger">Con error</span>
                <span className="font-semibold tabular-nums text-danger">{result.failed.length}</span>
              </div>
              <ul className="mt-1.5 max-h-28 space-y-0.5 overflow-auto">
                {result.failed.map(f => (
                  <li key={f.pluNumber} className="text-xs text-danger/80">
                    PLU {f.pluNumber} ({f.name}): {f.error}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {result.skipped.length > 0 && (
            <div className="rounded-xl border border-line bg-raised px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="text-ink">Omitidos</span>
                <span className="font-semibold tabular-nums text-ink">{result.skipped.length}</span>
              </div>
              <ul className="mt-1.5 max-h-28 space-y-0.5 overflow-auto">
                {result.skipped.map(s => (
                  <li key={`${s.pluNumber}-${s.reason}`} className="text-xs text-muted">
                    PLU {s.pluNumber ?? '—'} ({s.name}): {skipReason(s, brand)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
