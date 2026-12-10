/**
 * Panel de carga manual (botón Manual del POS).
 *
 * Ingreso por PLU o nombre.
 *   - Productos por kg, sin precio especial: el kilo es el de lista y no se
 *     edita. El total sale de peso × ese precio (editar el total recalcula el peso).
 *   - Productos por kg, con precio especial: Precio por kilo ($) editable,
 *     arranca en el de lista, sin tope. El total de la línea es peso × ese precio.
 *   - Productos por unidad: cantidad entera. Precio = qty × catálogo, salvo
 *     precio especial (precio por unidad editable, arranca en el de lista).
 *   - Sin precio de lista usable: por unidad se pide el precio por unidad;
 *     por kg el unitario de la línea es total ÷ peso. Nunca queda en 0.
 *   - «Otros» (PLU 999): solo el importe. Se guarda como 1 × ese importe.
 */

import { useEffect, useRef, useState } from 'react'
import { searchProductsByQuery } from '@carniceria/shared'
import NumericInput from './NumericInput'
import DecimalInput from './DecimalInput'
import {
  parseNumericInput,
  parseDecimalInput,
  formatDecimalInputValue,
  formatNumericInputValue,
  stripNonDigits,
  formatIntegerWithDots,
} from '../lib/numericInput'
import type { SaleItemDraft, ProductRow } from '../types/hw-api'
import { formatARS, formatKg } from '../lib/datetime'
import { OTHER_PLU } from '../lib/cartPrice'

interface Props {
  onAddItem: (item: SaleItemDraft) => void
  products: ProductRow[]
  /** Precio especial por productId cuando hay un cliente especial elegido en el POS. */
  specialPriceByProductId?: Record<string, number>
  /** Cambia tras confirmar una venta para devolver el foco al nombre. */
  focusNonce?: number
}

// ---------------------------------------------------------------------------
// Helpers de formato (seguros con JS floats)
// ---------------------------------------------------------------------------

/** Número → string es-AR con N decimales. No usa formatDecimalInputValue para evitar
 *  que el punto decimal de JS se confunda con separador de miles. */
function toEsAR(value: number, decimals: number): string {
  return value.toFixed(decimals).replace('.', ',')
}

/** Solo dígitos (y puntos de miles). "Vacío x2" sigue siendo un nombre. */
function isPurePluText(raw: string): boolean {
  const compact = raw.replace(/\./g, '').trim()
  return compact === '' || /^\d+$/.test(compact)
}

/** PLU de un número pelado o de "12 - Vacío". Un nombre con un dígito no es PLU. */
function resolveManualPlu(raw: string): number | null {
  const labeled = raw.match(/^(\d{1,3})\s*-\s+\S/)
  const digits = labeled?.[1] ?? (isPurePluText(raw) ? raw.replace(/\./g, '').trim() : '')
  if (!/^\d{1,3}$/.test(digits)) return null
  const n = Number(digits)
  return n >= 1 && n <= 999 ? n : null
}

function pluFieldLabel(product: ProductRow): string {
  return `${product.pluNumber} - ${product.name}`
}

function buildItemFromManual(
  pluNumber: number,
  weightKg: number,
  subtotal: number,
  product: ProductRow | undefined,
  specialPrice: boolean,
  unitPriceOverride?: number,
): SaleItemDraft {
  const unit = product?.unit ?? 'kg'
  const catalog = product?.price != null && product.price > 0 ? product.price : null
  const unitPrice = unitPriceOverride != null && unitPriceOverride > 0
    ? unitPriceOverride
    : (catalog ?? (weightKg > 0 ? subtotal / weightKg : subtotal))
  return {
    pluNumber,
    productId: product?.id ?? null,
    productName: product?.name ?? `PLU ${pluNumber}`,
    unit,
    weightKg,
    unitPrice,
    subtotal,
    manualEntry: true,
    priceDiscrepancy: specialPrice || undefined,
  }
}

// ---------------------------------------------------------------------------
// Constantes de UI
// ---------------------------------------------------------------------------

const CATEGORY_LABELS: Record<string, string> = {
  beef_cut: 'Vacuno',
  poultry: 'Pollo',
  pork: 'Cerdo',
  other: 'Otros',
  bags: 'Bolsas',
}

// ---------------------------------------------------------------------------
// Componente
// ---------------------------------------------------------------------------

function kgTotalRaw(weight: string, unitPrice: number): string {
  const w = parseDecimalInput(weight)
  if (w == null || w <= 0 || unitPrice <= 0) return ''
  return formatDecimalInputValue(String(Math.round(w * unitPrice)))
}

/** Línea por kg con precio especial: total = peso × precio por kilo. */
function kgSpecialLine(
  weight: string,
  kiloRaw: string,
): { weightKg: number; unitPrice: number; subtotal: number } | null {
  const weightKg = parseDecimalInput(weight)
  const unitPrice = parseNumericInput(kiloRaw)
  if (weightKg == null || weightKg <= 0 || unitPrice == null || unitPrice <= 0) return null
  const subtotal = Math.round(weightKg * unitPrice)
  if (subtotal <= 0) return null
  return { weightKg, unitPrice, subtotal }
}

export default function ScanInput({ onAddItem, products, specialPriceByProductId = {}, focusNonce }: Props) {
  const [pluRaw, setPluRaw] = useState('')
  const [weightRaw, setWeightRaw] = useState('')
  const [priceRaw, setPriceRaw] = useState('')
  const [specialPrice, setSpecialPrice] = useState(false)
  const [manualError, setManualError] = useState('')
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const pluInputRef = useRef<HTMLInputElement>(null)
  const weightInputRef = useRef<HTMLInputElement>(null)
  const priceInputRef = useRef<HTMLInputElement>(null)
  const suggestionRefs = useRef<Array<HTMLButtonElement | null>>([])
  /** Índice a llevar a la vista. Solo lo setean flechas y Tab. */
  const pendingScroll = useRef<number | null>(null)
  const hideSuggestionsTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => pluInputRef.current?.focus(), 50)
    return () => clearTimeout(timer)
  }, [focusNonce])

  useEffect(() => {
    return () => {
      if (hideSuggestionsTimer.current) clearTimeout(hideSuggestionsTimer.current)
    }
  }, [])

  function scheduleHideSuggestions() {
    if (hideSuggestionsTimer.current) clearTimeout(hideSuggestionsTimer.current)
    hideSuggestionsTimer.current = setTimeout(() => setShowSuggestions(false), 150)
  }

  // ── PLU lookup ──────────────────────────────────────────────────────────

  const pluNum = resolveManualPlu(pluRaw)

  const suggestions: ProductRow[] = (() => {
    const query = pluRaw.trim()
    if (!query) return []
    return searchProductsByQuery(products, query, {
      nameOf: p => p.name,
      pluOf: p => p.pluNumber,
    })
  })()

  const matchedProduct = pluNum !== null
    ? products.find(p => p.pluNumber === pluNum)
    : undefined

  const catalogPrice = matchedProduct?.price ?? null
  const customerSpecial = matchedProduct?.id ? specialPriceByProductId[matchedProduct.id] : undefined
  const usablePrice = customerSpecial != null && customerSpecial > 0
    ? customerSpecial
    : catalogPrice != null && catalogPrice > 0
      ? catalogPrice
      : null
  const isOther = pluNum === OTHER_PLU
  const isUnit = matchedProduct?.unit === 'unit'
  const needsTypedUnitPrice = isUnit && usablePrice == null

  // Precio calculado automáticamente para productos por unidad (sin precio especial)
  const autoPrice = (() => {
    if (!isUnit || specialPrice || usablePrice == null) return null
    const qty = parseNumericInput(weightRaw)
    return qty !== null && qty > 0 ? qty * usablePrice : null
  })()

  // ── Reset helpers ──────────────────────────────────────────────────────

  function resetManual() {
    setPluRaw('')
    setWeightRaw('')
    setPriceRaw('')
    setSpecialPrice(false)
    setManualError('')
    setShowSuggestions(false)
  }

  // ── PLU suggestion pick ────────────────────────────────────────────────

  function pickSuggestion(p: ProductRow) {
    setPluRaw(pluFieldLabel(p))
    setShowSuggestions(false)
    setHighlight(0)
    setManualError('')
    setWeightRaw('')
    setPriceRaw('')
    setSpecialPrice(false)
    const next = p.pluNumber === OTHER_PLU ? priceInputRef : weightInputRef
    setTimeout(() => next.current?.focus(), 50)
  }

  function moveHighlight(step: number) {
    if (suggestions.length === 0) return
    setShowSuggestions(true)
    setHighlight(current => {
      const next = (current + step + suggestions.length) % suggestions.length
      pendingScroll.current = next
      return next
    })
  }

  function suggestionRef(index: number, node: HTMLButtonElement | null) {
    suggestionRefs.current[index] = node
    if (!node || pendingScroll.current !== index) return
    pendingScroll.current = null
    node.scrollIntoView?.({ block: 'nearest' })
  }

  function handlePluKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const open = showSuggestions && suggestions.length > 0
    if (!open) return
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault()
      moveHighlight(1)
    } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault()
      moveHighlight(-1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const pick = suggestions[highlight] ?? suggestions[0]
      if (pick) pickSuggestion(pick)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setShowSuggestions(false)
    }
  }

  function handlePluChange(v: string) {
    if (isPurePluText(v)) {
      setPluRaw(formatIntegerWithDots(stripNonDigits(v).slice(0, 3)))
    } else {
      setPluRaw(v.slice(0, 40))
    }
    setHighlight(0)
    setManualError('')
    setShowSuggestions(true)
    setWeightRaw('')
    setPriceRaw('')
    setSpecialPrice(false)
  }

  // ── Manual: productos por kg (campos bidireccionales) ──────────────────

  function handleKgWeightChange(v: string) {
    setWeightRaw(v)
    setManualError('')
    // El foco se queda en Peso, también con precio especial y coma decimal.
    // Con precio especial el kilo no se recalcula: el total sale de peso × ese kilo.
    if (specialPrice) return
    if (usablePrice) {
      setPriceRaw(kgTotalRaw(v, usablePrice))
    }
  }

  function handleKgPriceChange(v: string) {
    setPriceRaw(v)
    setManualError('')
    if (usablePrice) {
      const p = parseDecimalInput(v)
      if (p !== null && p > 0) {
        setWeightRaw(toEsAR(p / usablePrice, 3))
      }
    }
  }

  function handleKgKiloChange(v: string) {
    setPriceRaw(v)
    setManualError('')
  }

  // ── Manual: productos por unidad ───────────────────────────────────────

  function handleUnitQuantityChange(v: string) {
    setWeightRaw(v)
    setManualError('')
    // Precio se recalcula en autoPrice (reactivo), no hace falta setState aquí
  }

  function handleSpecialPriceToggle(checked: boolean) {
    setSpecialPrice(checked)
    if (!checked) {
      if (!isUnit) {
        setPriceRaw(usablePrice ? kgTotalRaw(weightRaw, usablePrice) : '')
      }
      return
    }
    if (usablePrice) {
      const rounded = String(Math.round(usablePrice))
      setPriceRaw(isUnit ? formatDecimalInputValue(rounded) : formatNumericInputValue(rounded))
      return
    }
    if (!isUnit) setPriceRaw('')
  }

  // ── Manual: submit ─────────────────────────────────────────────────────

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault()
    setManualError('')
    setShowSuggestions(false)

    const plu = pluNum
    if (plu === null || plu <= 0 || plu > 999) {
      setManualError('Número PLU inválido (debe ser entre 1 y 999).')
      return
    }

    if (isOther) {
      const amount = parseNumericInput(priceRaw)
      if (amount == null || amount <= 0) {
        setManualError('Escribí el importe.')
        priceInputRef.current?.focus()
        return
      }
      onAddItem(buildItemFromManual(plu, 1, amount, matchedProduct, false, amount))
      resetManual()
      setTimeout(() => pluInputRef.current?.focus(), 50)
      return
    }

    if (isUnit) {
      const qty = parseNumericInput(weightRaw)
      if (qty === null || qty <= 0) {
        setManualError('Cantidad inválida. Ingresá un número entero mayor a 0.')
        return
      }
      let subtotal: number | null
      let unitPriceOverride: number | undefined
      if (needsTypedUnitPrice) {
        const pricePerUnit = parseNumericInput(priceRaw)
        if (pricePerUnit == null || pricePerUnit <= 0) {
          setManualError('Precio por unidad inválido.')
          return
        }
        unitPriceOverride = pricePerUnit
        subtotal = pricePerUnit * qty
      } else if (specialPrice) {
        const pricePerUnit = parseDecimalInput(priceRaw)
        subtotal = pricePerUnit !== null && pricePerUnit > 0 ? pricePerUnit * qty : null
        if (pricePerUnit != null && pricePerUnit > 0) unitPriceOverride = pricePerUnit
      } else {
        subtotal = autoPrice
      }
      if (subtotal === null || subtotal <= 0) {
        setManualError('Precio por unidad inválido.')
        return
      }
      const item = buildItemFromManual(plu, qty, subtotal, matchedProduct, specialPrice, unitPriceOverride)
      onAddItem(item)
      resetManual()
      setTimeout(() => pluInputRef.current?.focus(), 50)
    } else {
      // Producto por kg
      const w = parseDecimalInput(weightRaw)
      if (w === null || w <= 0) {
        setManualError('Peso inválido. Ingresá el peso en kg.')
        return
      }
      if (specialPrice) {
        const line = kgSpecialLine(weightRaw, priceRaw)
        if (!line) {
          setManualError('Precio por kilo inválido.')
          return
        }
        const item = buildItemFromManual(
          plu,
          line.weightKg,
          line.subtotal,
          matchedProduct,
          true,
          line.unitPrice,
        )
        onAddItem(item)
        resetManual()
        setTimeout(() => pluInputRef.current?.focus(), 50)
        return
      }
      const price = parseDecimalInput(priceRaw)
      if (price === null || price <= 0) {
        setManualError('Precio total inválido.')
        return
      }
      const item = buildItemFromManual(plu, w, price, matchedProduct, false)
      onAddItem(item)
      resetManual()
      setTimeout(() => pluInputRef.current?.focus(), 50)
    }
  }

  // ── Derivados para render ──────────────────────────────────────────────

  // Validación del botón submit
  const canSubmit = (() => {
    if (!pluRaw.trim()) return false
    // «Otros»: el botón queda activo; sin importe, lleva al campo y lo marca.
    if (isOther) return true
    if (isUnit) {
      const qty = parseNumericInput(weightRaw)
      if (!qty || qty <= 0) return false
      if (needsTypedUnitPrice) {
        const price = parseNumericInput(priceRaw)
        return price != null && price > 0
      }
      if (specialPrice) return !!priceRaw.trim()
      return autoPrice !== null && autoPrice > 0
    }
    if (specialPrice) return kgSpecialLine(weightRaw, priceRaw) !== null
    return !!weightRaw.trim() && !!priceRaw.trim()
  })()

  // ── Render ─────────────────────────────────────────────────────────────

  return (
    <div className="border-t border-line px-3 py-2 space-y-2">
        <form onSubmit={handleManualSubmit} className="space-y-2">
          {/* PLU con autocomplete — acepta número PLU o nombre del producto */}
          <div className="relative">
            <label htmlFor="manual-plu" className="block text-[9px] text-muted mb-0.5">PLU o nombre</label>
            <input
              id="manual-plu"
              ref={pluInputRef}
              type="text"
              value={pluRaw}
              onChange={e => handlePluChange(e.target.value)}
              onKeyDown={handlePluKeyDown}
              onBlur={scheduleHideSuggestions}
              onFocus={() => {
                if (pluRaw.trim() && !/^\d{1,3}\s*-\s+\S/.test(pluRaw)) setShowSuggestions(true)
              }}
              placeholder=""
              autoComplete="off"
              className="w-full rounded-md border border-line bg-app px-2 py-1.5 text-xs text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
            />
            {showSuggestions && suggestions.length > 0 && (
              <ul className="absolute top-full mt-1 left-0 right-0 z-50 max-h-52 overflow-y-auto rounded-md border border-line bg-panel shadow-xl">
                {suggestions.map((p, index) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      ref={node => suggestionRef(index, node)}
                      data-scan-marked={index === highlight ? 'true' : undefined}
                      onMouseDown={() => pickSuggestion(p)}
                      onMouseEnter={() => setHighlight(index)}
                      className={`flex w-full min-w-0 items-center gap-1 px-2 py-1.5 text-left transition-colors ${
                        index === highlight ? 'bg-accent-soft' : 'hover:bg-hover'
                      }`}
                    >
                      <span className="shrink-0 text-[10px] font-bold text-muted">{p.pluNumber}</span>
                      <span className="min-w-0 flex-1 truncate text-[10px] text-ink" title={p.name}>{p.name}</span>
                      {p.price != null && (
                        <span className="shrink-0 text-[10px] text-muted">
                          {formatARS(p.price)}/{p.unit === 'unit' ? 'u.' : 'kg'}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Info del producto */}
          {pluNum !== null && matchedProduct && (
            <div className="flex items-center gap-1.5 min-w-0">
              <p
                className="min-w-0 flex-1 truncate text-[10px] text-ink"
                title={`${matchedProduct.name} · ${CATEGORY_LABELS[matchedProduct.category] ?? matchedProduct.category}${usablePrice ? ` · ${formatARS(usablePrice)}/${isUnit ? 'u.' : 'kg'}` : ''}`}
              >
                {matchedProduct.name} · {CATEGORY_LABELS[matchedProduct.category] ?? matchedProduct.category}
                {usablePrice && (
                  <span className="text-muted"> · {formatARS(usablePrice)}/{isUnit ? 'u.' : 'kg'}</span>
                )}
              </p>
              <span className={`shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold ${
                isUnit ? 'bg-raised text-muted' : 'bg-raised text-muted'
              }`}>
                {isOther ? 'Solo importe' : isUnit ? 'Por unidad' : 'Por kg'}
              </span>
            </div>
          )}
          {pluNum !== null && !matchedProduct && pluRaw.trim() && (
            <p className="text-[10px] text-muted">PLU {pluNum} — no encontrado en el catálogo</p>
          )}

          {/* ── Campo: «Otros», solo el importe ── */}
          {isOther ? (
            <div>
              <label htmlFor="manual-other-amount" className="block text-[9px] text-muted mb-0.5">Importe ($)</label>
              <NumericInput
                id="manual-other-amount"
                ref={priceInputRef}
                value={priceRaw}
                onChange={v => {
                  setPriceRaw(v)
                  setManualError('')
                }}
                placeholder=""
                aria-invalid={manualError ? true : undefined}
                className={`w-full rounded-md border bg-app px-2 py-1.5 text-xs text-ink placeholder:text-subtle focus:outline-none ${
                  manualError ? 'border-danger' : 'border-line focus:border-line-accent'
                }`}
              />
            </div>
          ) : isUnit ? (
            <div className="space-y-2">
              <div>
                <label htmlFor="manual-unit-qty" className="block text-[9px] text-muted mb-0.5">Cantidad</label>
                <NumericInput
                  id="manual-unit-qty"
                  value={weightRaw}
                  onChange={handleUnitQuantityChange}
                  placeholder=""
                  ref={weightInputRef}
                  className="w-full rounded-md border border-line bg-app px-2 py-1.5 text-xs text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
                />
              </div>

              {needsTypedUnitPrice && (
                <div>
                  <label htmlFor="manual-unit-price" className="block text-[9px] text-muted mb-0.5">
                    Precio por unidad ($)
                  </label>
                  <NumericInput
                    id="manual-unit-price"
                    ref={priceInputRef}
                    value={priceRaw}
                    onChange={v => {
                      setPriceRaw(v)
                      setManualError('')
                    }}
                    placeholder=""
                    className="w-full rounded-md border border-line bg-app px-2 py-1.5 text-xs text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
                  />
                  {parseNumericInput(weightRaw) != null && parseNumericInput(priceRaw) != null && (
                    <p className="mt-0.5 text-[9px] text-muted">
                      Total: {formatARS((parseNumericInput(priceRaw) ?? 0) * (parseNumericInput(weightRaw) ?? 0))}
                    </p>
                  )}
                </div>
              )}

              {/* Precio calculado (solo lectura, sin precio especial) */}
              {!needsTypedUnitPrice && !specialPrice && autoPrice !== null && (
                <div className="rounded-md bg-raised px-2 py-1.5 flex justify-between items-center">
                  <span className="text-[10px] text-muted">Precio total</span>
                  <span className="text-xs font-semibold text-ink">{formatARS(autoPrice)}</span>
                </div>
              )}

              {/* Campo de precio por unidad con precio especial */}
              {specialPrice && !needsTypedUnitPrice && (
                <div>
                  <label className="block text-[9px] text-muted mb-0.5">
                    Precio por unidad ($)
                    {usablePrice && (
                      <span className="ml-1 text-muted">· Lista: {formatARS(usablePrice)}/u.</span>
                    )}
                  </label>
                  <DecimalInput
                    ref={priceInputRef}
                    value={priceRaw}
                    onChange={v => {
                      setPriceRaw(v)
                      setManualError('')
                    }}
                    placeholder=""
                    className="w-full rounded-md border border-orange-700 bg-app px-2 py-1.5 text-xs text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
                  />
                  {priceRaw && parseNumericInput(weightRaw) && parseDecimalInput(priceRaw) && (
                    <p className="mt-0.5 text-[9px] text-orange-300">
                      Total: {formatARS((parseDecimalInput(priceRaw) ?? 0) * (parseNumericInput(weightRaw) ?? 0))}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* ── Campos: productos por kg ── */
            <div className="space-y-1.5">
              <div className="flex gap-2">
                <div className="w-24 shrink-0">
                  <label htmlFor="manual-kg-weight" className="block text-[9px] text-muted mb-0.5">Peso (kg)</label>
                  <DecimalInput
                    id="manual-kg-weight"
                    value={weightRaw}
                    onChange={handleKgWeightChange}
                    maxDecimals={3}
                    weightMode
                    ref={weightInputRef}
                    placeholder=""
                    className="w-full rounded-md border border-line bg-app px-2 py-1.5 text-xs text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
                  />
                </div>
                {specialPrice ? (
                  <div className="min-w-0 flex-1">
                    <label htmlFor="manual-kg-kilo" className="block min-w-0 truncate text-[9px] text-muted mb-0.5" title={usablePrice ? `Precio por kilo ($). Lista: ${formatARS(usablePrice)}/kg` : 'Precio por kilo ($)'}>
                      Precio por kilo ($)
                      {usablePrice ? (
                        <span className="ml-1">· Lista: {formatARS(usablePrice)}/kg</span>
                      ) : null}
                    </label>
                    <NumericInput
                      id="manual-kg-kilo"
                      ref={priceInputRef}
                      value={priceRaw}
                      onChange={handleKgKiloChange}
                      placeholder=""
                      className="w-full rounded-md border border-line-strong bg-app px-2 py-1.5 text-xs text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
                    />
                  </div>
                ) : (
                  <div className="min-w-0 flex-1">
                    <label htmlFor="manual-kg-price" className="block min-w-0 truncate text-[9px] text-muted mb-0.5" title={usablePrice ? `Precio total ($). ${formatARS(usablePrice)}/kg` : 'Precio total ($)'}>
                      Precio total ($)
                      {usablePrice ? (
                        <span className="ml-1">· {formatARS(usablePrice)}/kg</span>
                      ) : null}
                    </label>
                    <DecimalInput
                      id="manual-kg-price"
                      ref={priceInputRef}
                      value={priceRaw}
                      onChange={handleKgPriceChange}
                      placeholder=""
                      className="w-full rounded-md border border-line bg-app px-2 py-1.5 text-xs text-ink placeholder:text-subtle focus:border-line-accent focus:outline-none"
                    />
                  </div>
                )}
              </div>
              {specialPrice && (() => {
                const line = kgSpecialLine(weightRaw, priceRaw)
                if (!line) return null
                const detail = `${formatKg(line.weightKg)} × ${formatARS(line.unitPrice)}/kg`
                return (
                  <div className="flex items-center justify-between gap-3 rounded-lg bg-raised px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm text-muted">Total</p>
                      <p className="truncate text-xs text-muted" title={detail}>{detail}</p>
                    </div>
                    <p className="shrink-0 font-mono text-2xl font-bold tabular-nums text-ink">
                      {formatARS(line.subtotal)}
                    </p>
                  </div>
                )
              })()}
              {matchedProduct && !usablePrice && (
                <p className="text-[10px] text-muted leading-snug">
                  {specialPrice
                    ? 'Sin precio de lista — ingresá el precio por kilo.'
                    : 'Sin precio de lista — ingresá el precio total manualmente.'}
                </p>
              )}
            </div>
          )}

          {!isOther && (
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 select-none">
              <input
                type="checkbox"
                checked={specialPrice}
                onChange={e => handleSpecialPriceToggle(e.target.checked)}
                className="accent-accent h-3.5 w-3.5 shrink-0"
              />
              <span className="text-xs text-ink">Precio especial</span>
              <span className="text-[10px] text-muted">
                {isUnit ? 'precio por unidad distinto de lista' : 'precio por kilo distinto de lista'}
              </span>
            </label>
            {specialPrice && (
              <p className="rounded bg-raised px-2 py-1.5 text-[10px] text-muted leading-snug">
                Precio fuera de lista. Confirmá que no es un error antes de agregar.
              </p>
            )}
          </div>
          )}

          {/* Preview del cálculo (productos por kg, sin precio especial) */}
          {!isOther && !isUnit && !specialPrice && (() => {
            const w = parseDecimalInput(weightRaw)
            const p = parseDecimalInput(priceRaw)
            if (!w || !p) return null
            const implied = usablePrice ? w * usablePrice : null
            const match = implied !== null && Math.abs(implied - p) < 1
            return (
              <p className={`text-[10px] ${match ? 'text-success' : 'text-ink'}`}>
                {formatKg(w)} · {formatARS(p)} {match ? '✓' : ''}
              </p>
            )
          })()}

          {manualError && (
            <p className="text-[10px] text-red-400">{manualError}</p>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full rounded-md bg-accent px-2 py-1.5 text-xs font-semibold text-ink hover:bg-accent disabled:opacity-40"
          >
            Agregar a la venta
          </button>
        </form>
    </div>
  )
}
