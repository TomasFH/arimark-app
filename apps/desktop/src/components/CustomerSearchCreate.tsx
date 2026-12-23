/**
 * Búsqueda de clientes con creación inline cuando no se selecciona ninguno.
 *
 * Flujo:
 * - Cajera escribe nombre o teléfono → se muestran sugerencias.
 * - Si elige una → onSelect con el cliente existente.
 * - Si escribe y confirma sin elegir → puede anotar el teléfono (opcional)
 *   y se llama a onCreateNew. No hay botón "+ Crear nuevo" separado.
 *
 * Anti-parpadeo: los resultados previos permanecen visibles mientras
 * llegan los nuevos. Nunca se alterna entre spinner y lista.
 */
import { useState, useEffect, useRef } from 'react'
import type { CustomerRow } from '../types/hw-api'
import { formatPhoneInput, parsePhoneNumber, digitsOnly } from '../lib/phoneInput'

interface Props {
  onSelect: (customer: CustomerRow) => void
  onCreateNew: (data: { name: string; phone?: string }) => void
  autoFocus?: boolean
}

type Mode = 'search' | 'new-phone'

/** Mismo límite que valida el IPC al crear/actualizar clientes. */
const CUSTOMER_NAME_MAX_LENGTH = 100

export default function CustomerSearchCreate({ onSelect, onCreateNew, autoFocus }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<CustomerRow[]>([])
  const [searched, setSearched] = useState(false)
  const [mode, setMode] = useState<Mode>('search')

  const [phoneRaw, setPhoneRaw] = useState('')
  const [phoneDisplay, setPhoneDisplay] = useState('')
  const [phoneError, setPhoneError] = useState('')

  const inputRef = useRef<HTMLInputElement>(null)
  const phoneRef = useRef<HTMLInputElement>(null)
  // Último prefijo que devolvió 0 resultados — si el query actual empieza
  // con él, sabemos que tampoco habrá resultados y evitamos el IPC + flash.
  const emptyPrefixRef = useRef<string>('')

  useEffect(() => {
    if (autoFocus && inputRef.current) inputRef.current.focus()
  }, [autoFocus])

  useEffect(() => {
    if (mode === 'new-phone' && phoneRef.current) phoneRef.current.focus()
  }, [mode])

  useEffect(() => {
    const q = query.trim()

    if (q.length < 2) {
      setResults([])
      setSearched(false)
      emptyPrefixRef.current = ''
      return
    }

    // Si el query actual extiende un prefijo que ya dio vacío, no buscamos
    // ni tocamos `searched`: el bloque "No se encontró" permanece montado
    // y solo se actualiza el texto del nombre.
    const emptyPrefix = emptyPrefixRef.current
    if (emptyPrefix && q.toLowerCase().startsWith(emptyPrefix.toLowerCase())) {
      return
    }

    let cancelled = false
    const timer = setTimeout(() => {
      window.hw.getCustomers({ search: q, activeOnly: true }).then(res => {
        if (cancelled) return
        if (res.ok) {
          setResults(res.data)
          if (res.data.length === 0) {
            emptyPrefixRef.current = q   // recordar este prefijo vacío
          } else {
            emptyPrefixRef.current = ''  // encontró resultados: resetear
          }
        }
        setSearched(true)
      })
    }, 200)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [query])

  function handleConfirmName() {
    if (!query.trim()) return
    setMode('new-phone')
    setPhoneRaw('')
    setPhoneDisplay('')
    setPhoneError('')
  }

  function handlePhoneChange(e: React.ChangeEvent<HTMLInputElement>) {
    const d = digitsOnly(e.target.value)
    setPhoneRaw(d)
    setPhoneDisplay(d)
    setPhoneError('')
  }

  function handlePhoneBlur() {
    if (phoneRaw) setPhoneDisplay(formatPhoneInput(phoneRaw))
  }

  function handlePhoneFocus() {
    setPhoneDisplay(phoneRaw)
  }

  function handlePhoneConfirm() {
    if (!phoneRaw) {
      onCreateNew({ name: query.trim() })
      return
    }
    const clean = parsePhoneNumber(phoneRaw)
    if (!clean) {
      setPhoneError('Ingresá un número válido de 10 dígitos (ej. 11-4567-8901).')
      return
    }
    onCreateNew({ name: query.trim(), phone: clean })
  }

  // ── Modo búsqueda ───────────────────────────────────────────────────
  if (mode === 'search') {
    return (
      <div className="space-y-2">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={e => {
            const v = e.target.value
            const trimmed = v.trim()
            const emptyPrefix = emptyPrefixRef.current
            const stillNoMatches = Boolean(
              emptyPrefix && trimmed.toLowerCase().startsWith(emptyPrefix.toLowerCase())
            )

            // Si el nuevo query ya no extiende el prefijo vacío, hay que volver a buscar.
            if (emptyPrefix && !stillNoMatches) {
              emptyPrefixRef.current = ''
            }

            setQuery(v)
            // No poner searched=false si seguimos sin coincidencias: eso desmontaba
            // el mensaje en cada tecla y producía el parpadeo.
            if (!stillNoMatches) {
              setSearched(false)
            }
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && query.trim() && results.length === 0 && searched) {
              e.preventDefault()
              handleConfirmName()
            }
          }}
          placeholder="Buscar por nombre o teléfono..."
          maxLength={CUSTOMER_NAME_MAX_LENGTH}
          className="w-full rounded-lg border border-line bg-raised px-3 py-2.5 text-sm text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
        />

        {/* Área de resultados — altura mínima fija para evitar saltos de layout */}
        <div className="min-h-[2.5rem]">
          {results.length > 0 && (
            <ul className="divide-y divide-line rounded-lg border border-line overflow-hidden max-h-48 overflow-y-auto">
              {results.map(c => (
                <li key={c.id}>
                  <button
                    onClick={() => onSelect(c)}
                    className="w-full text-left px-3 py-2.5 hover:bg-hover transition-colors"
                  >
                    <span className="text-sm font-medium text-ink">{c.name}</span>
                    {c.phone && (
                      <span className="ml-2 text-xs text-muted">
                        {formatPhoneInput(c.phone)}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {searched && query.trim().length >= 2 && results.length === 0 && (
            <div className="rounded-lg border border-dashed border-line px-3 py-2.5 flex items-center gap-2 min-w-0">
              <p
                className="text-xs text-muted min-w-0 flex-1 truncate"
                title={`No se encontró "${query.trim()}"`}
              >
                No se encontró <span className="text-ink font-medium">"{query.trim()}"</span>
              </p>
              <button
                onClick={handleConfirmName}
                className="shrink-0 rounded-md bg-input/40 border border-line-strong px-2 py-1 text-xs text-ink hover:bg-hover transition-colors"
              >
                Registrar como nuevo
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  // ── Modo nuevo cliente: pedir teléfono ──────────────────────────────
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 min-w-0">
        <button
          onClick={() => { setMode('search'); setPhoneError('') }}
          className="text-xs text-muted hover:text-ink transition-colors"
        >
          ←
        </button>
        <p
          className="text-xs text-muted min-w-0 flex-1 truncate"
          title={query.trim()}
        >
          Nuevo cliente: <span className="text-ink font-medium">{query.trim()}</span>
        </p>
      </div>

      <div>
        <label className="block text-xs text-muted mb-1">
          Teléfono <span className="text-subtle">opcional</span>
        </label>
        <input
          ref={phoneRef}
          type="text"
          inputMode="tel"
          value={phoneDisplay}
          onChange={handlePhoneChange}
          onBlur={handlePhoneBlur}
          onFocus={handlePhoneFocus}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handlePhoneConfirm() } }}
          placeholder="Ej. 11-4567-8901"
          className="w-full rounded-lg border border-line bg-raised px-3 py-2 text-sm text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
          maxLength={15}
        />
        {phoneError && <p className="text-xs text-danger-ink mt-1">{phoneError}</p>}
      </div>

      <button
        onClick={handlePhoneConfirm}
        className="w-full rounded-lg bg-accent py-2.5 text-sm font-bold text-ink hover:bg-accent transition-colors"
      >
        Continuar
      </button>
    </div>
  )
}
