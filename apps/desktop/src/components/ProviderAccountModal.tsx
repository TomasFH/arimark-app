/**
 * Cobrar una venta «a cuenta de proveedor»: el proveedor se lleva mercadería
 * y baja lo que el local le debe. Muestra saldo anterior, lo que se descuenta
 * y el saldo nuevo antes de confirmar. No mueve la caja.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { normalizeCatalogSearch } from '@carniceria/shared'
import { formatARS } from '../lib/datetime'
import { providerBalanceLabel } from '../lib/providerBalance'
import type { ProviderRow } from '../types/hw-api'
import { Button, Modal } from './ui'
import UnconfirmedBalanceNotice from './UnconfirmedBalanceNotice'

interface Props {
  /** Total de la venta: se descuenta entero de la deuda con el proveedor. */
  total: number
  loading?: boolean
  error?: string | null
  onConfirm: (providerId: string) => void
  onClose: () => void
}


export default function ProviderAccountModal({ total, loading = false, error = null, onConfirm, onClose }: Props) {
  const [providers, setProviders] = useState<ProviderRow[]>([])
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<ProviderRow | null>(null)
  const [balance, setBalance] = useState<number | null>(null)
  const [balanceError, setBalanceError] = useState<string | null>(null)
  const [balanceConfirmed, setBalanceConfirmed] = useState(true)
  /** Se tocó cobrar sin elegir proveedor: el buscador se marca en rojo. */
  const [providerMissing, setProviderMissing] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    void window.hw.listProviders().then(r => {
      if (alive && r.ok) setProviders(r.data.filter(p => !p.archivedAt))
    })
    searchRef.current?.focus()
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!selected) return
    let alive = true
    setBalance(null)
    setBalanceError(null)
    setBalanceConfirmed(true)
    void window.hw.getProviderDebt({ providerId: selected.id }).then(r => {
      if (!alive) return
      if (r.ok) {
        setBalance(r.data?.balance ?? 0)
        setBalanceConfirmed(r.data?.confirmed ?? true)
      } else setBalanceError(r.error ?? 'No se pudo leer el saldo.')
    })
    return () => { alive = false }
  }, [selected])

  const matches = useMemo(() => {
    const key = normalizeCatalogSearch(query)
    if (!key) return []
    return providers.filter(p => normalizeCatalogSearch(p.name).includes(key)).slice(0, 8)
  }, [providers, query])

  function choose(provider: ProviderRow) {
    setSelected(provider)
    setQuery(provider.name)
    setProviderMissing(false)
  }

  function confirm() {
    if (!selected) {
      setProviderMissing(true)
      searchRef.current?.focus()
      return
    }
    onConfirm(selected.id)
  }

  const after = balance == null ? null : balance - total

  return (
    <Modal
      open
      onClose={loading ? () => {} : onClose}
      closeOnOverlay={!loading}
      size="md"
      title="A cuenta de proveedor"
      footer={
        <>
          <Button variant="secondary" className="mr-auto" onClick={onClose} disabled={loading}>Volver</Button>
          <Button loading={loading} onClick={confirm}>Cobrar a cuenta</Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">
          El proveedor se lleva la mercadería y baja lo que el local le debe. No entra plata en la caja.
        </p>
        <div>
          <label htmlFor="provider-account-search" className="mb-1 block text-xs text-muted">
            Proveedor <span className="text-danger">(obligatorio)</span>
          </label>
          <input
            id="provider-account-search"
            ref={searchRef}
            type="text"
            value={query}
            onChange={e => {
              setQuery(e.target.value)
              setSelected(null)
              if (providerMissing) setProviderMissing(false)
            }}
            maxLength={100}
            disabled={loading}
            aria-invalid={providerMissing}
            placeholder="Buscar proveedor…"
            className={`w-full rounded-lg border bg-input px-3 py-2 text-sm text-ink placeholder:text-muted focus:outline-none ${
              providerMissing ? 'border-danger focus:border-danger' : 'border-line focus:border-line-accent'
            }`}
          />
          {providerMissing && (
            <p className="mt-1 text-[11px] text-danger">Elegí a qué proveedor se le descuenta.</p>
          )}
          {!selected && matches.length > 0 && (
            <ul className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-line bg-panel">
              {matches.map(provider => (
                <li key={provider.id}>
                  <button
                    type="button"
                    onClick={() => choose(provider)}
                    className="flex w-full min-w-0 items-center px-3 py-2 text-left text-sm text-ink hover:bg-hover"
                  >
                    <span className="min-w-0 flex-1 truncate" title={provider.name}>{provider.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {selected && (
          <div className="space-y-1 rounded-xl border border-line bg-raised px-3 py-2 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Saldo anterior</span>
              <span className="tabular-nums text-ink">
                {balanceError ?? (balance == null ? 'Leyendo…' : providerBalanceLabel(balance))}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted">Se descuenta</span>
              <span className="tabular-nums text-ink">{formatARS(total)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-line pt-1">
              <span className="font-semibold text-ink">Saldo nuevo</span>
              <span className="tabular-nums font-semibold text-ink">
                {after == null ? '—' : providerBalanceLabel(after)}
              </span>
            </div>
          </div>
        )}
        {selected && !balanceConfirmed && <UnconfirmedBalanceNotice />}

        {error && <p className="rounded border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  )
}
