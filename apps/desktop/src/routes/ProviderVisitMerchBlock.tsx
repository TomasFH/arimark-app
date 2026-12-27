/**
 * Lista única de la visita: arranca vacía. Pollo, maple y media res conviven.
 * No crea productos al escribir. La cantidad no se precarga.
 *
 * Cada producto queda cerrado en un renglón y se abre de a uno. Con `fill` ocupa
 * todo el alto: buscador fijo arriba, lista con desplazamiento propio y total al pie.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import DecimalInput from '../components/DecimalInput'
import NumericInput from '../components/NumericInput'
import MoneyField, { MONEY_FIELD_PADDING } from '../components/MoneyField'
import { Chevron } from '../components/ActionIcons'
import { formatKgQuantity, parseDecimalInput, parseNumericInput } from '../lib/numericInput'
import { formatARS } from '../lib/datetime'
import {
  MERCH_INTAKE_MAX_LINES,
  MERCH_INTAKE_NAME_MAX,
  VISIT_PACK_LABELS,
  emptyDelanteroFormLine,
  emptyMediaResFormLine,
  emptyMerchVisitFormLine,
  formLineTakesPackKg,
  formatPackKgTotal,
  formatPurchaseUnitCost,
  formatPurchaseUnitCostInput,
  isPieceArrivalFormLine,
  matchVisitMerchProducts,
  merchFormLineToDraft,
  merchProductKey,
  normalizeCatalogSearch,
  packLabelPlural,
  packLabelSingular,
  resizeWeightInputs,
  resolveMerchVisitLine,
  samePackLabel,
  visitLinesFromForm,
  visitPackLabel,
  weighModeLabels,
  type MerchCostUnit,
  type MerchMoneyRole,
  type MerchVisitFormLine,
  type MerchWeighMode,
  type PurchaseMemory,
} from '@carniceria/shared'
import { CollapseReveal, SuggestPopover } from '../components/ui'
import { visitLinesTotalSoFar } from '../lib/visitLinesTotal'

export interface VisitCatalogProduct {
  id: string
  name: string
  unit: 'kg' | 'unit'
  pluNumber: number | null
  purchasePackLabel?: string | null
  purchasePackContents?: number | null
}

export type PurchaseMemoryMap = Record<string, PurchaseMemory>

/** Precio solo, para los formularios viejos de pollo y media res que el celu sigue usando. */
export type PurchasePriceMap = Record<string, number>

interface Props {
  products: VisitCatalogProduct[]
  memory: PurchaseMemoryMap
  lines: MerchVisitFormLine[]
  onChange: (lines: MerchVisitFormLine[]) => void
  invalid?: boolean
  fill?: boolean
}

type BillMode = 'kg' | 'unit' | 'pack' | 'pieces'

export function emptyFormLine(partial?: Partial<MerchVisitFormLine>): MerchVisitFormLine {
  return emptyMerchVisitFormLine(partial)
}

export function formLineFromProduct(product: VisitCatalogProduct, memory?: PurchaseMemory): MerchVisitFormLine {
  const costUnit: MerchCostUnit = memory?.costUnit
    ?? (product.unit === 'kg' ? 'kg' : (product.purchasePackContents ? 'pack' : 'unit'))
  const packContents = costUnit === 'pack'
    ? (memory?.packContents ?? product.purchasePackContents ?? null)
    : null
  return emptyFormLine({
    productId: product.id,
    name: product.name,
    catalogUnit: costUnit === 'kg' ? 'kg' : 'unit',
    purchasePackLabel: costUnit === 'pack' ? visitPackLabel(memory?.packLabel ?? product.purchasePackLabel) : null,
    purchasePackContents: packContents,
    packKgRaw: costUnit === 'pack' && product.unit === 'kg' ? formatKgQuantity(memory?.packKg ?? 0) : '',
    weighPieces: false,
    costUnit,
    weighMode: memory?.weighMode ?? null,
    moneyRole: 'payable',
    notForSale: false,
    unitCostRaw: memory && memory.unitCost > 0 ? formatPurchaseUnitCostInput(memory.unitCost) : '',
  })
}

/** Un «No se vende» que ese proveedor ya trajo: nombre, forma y último precio. */
export function formLineFromRemembered(memory: PurchaseMemory & { name: string }): MerchVisitFormLine {
  const pack = memory.costUnit === 'pack'
  return emptyFormLine({
    name: memory.name.slice(0, MERCH_INTAKE_NAME_MAX),
    catalogUnit: memory.costUnit === 'kg' ? 'kg' : 'unit',
    purchasePackLabel: pack ? visitPackLabel(memory.packLabel) : null,
    purchasePackContents: pack ? memory.packContents : null,
    costUnit: memory.costUnit,
    weighMode: memory.weighMode,
    moneyRole: 'payable',
    notForSale: true,
    unitCostRaw: memory.unitCost > 0 ? formatPurchaseUnitCostInput(memory.unitCost) : '',
  })
}

function formLineFromName(name: string, notForSale: boolean): MerchVisitFormLine {
  return emptyFormLine({
    name: name.slice(0, MERCH_INTAKE_NAME_MAX),
    catalogUnit: 'kg',
    costUnit: 'kg',
    moneyRole: 'payable',
    notForSale,
  })
}

export { visitLinesFromForm }

const fieldClass =
  'w-full rounded-lg border border-line bg-input px-3 py-2 text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-line-accent'

const chipClass = 'rounded-md border border-line px-2 py-1 text-xs text-muted hover:bg-hover hover:text-ink'

function billMode(line: MerchVisitFormLine): BillMode {
  if (line.weighPieces && line.costUnit !== 'pack') return 'pieces'
  if (line.costUnit === 'pack') return 'pack'
  if (line.costUnit === 'unit' || line.catalogUnit === 'unit') return 'unit'
  return 'kg'
}

function patchForMode(mode: BillMode, line: MerchVisitFormLine, packLabel: string | null): Partial<MerchVisitFormLine> {
  if (mode === 'pieces') {
    return {
      catalogUnit: null,
      costUnit: null,
      weighPieces: true,
      weighMode: null,
      moneyRole: line.unitCostRaw.trim() ? (line.moneyRole === 'payable' ? 'payable' : 'informed') : 'none',
      purchasePackContents: null,
      packCountRaw: '',
      packKgRaw: '',
      kgRaw: '',
    }
  }
  if (mode === 'pack') {
    return {
      catalogUnit: 'unit',
      costUnit: 'pack',
      weighPieces: false,
      weighMode: line.weighMode,
      moneyRole: 'payable',
      purchasePackLabel: visitPackLabel(packLabel ?? line.purchasePackLabel),
      kgRaw: '',
      countRaw: '',
    }
  }
  if (mode === 'unit') {
    return {
      catalogUnit: 'unit',
      costUnit: 'unit',
      weighPieces: false,
      weighMode: null,
      moneyRole: 'payable',
      purchasePackContents: null,
      packCountRaw: '',
      packKgRaw: '',
      kgRaw: '',
      weightRaws: [],
    }
  }
  return {
    catalogUnit: 'kg',
    costUnit: 'kg',
    weighPieces: false,
    weighMode: null,
    moneyRole: 'payable',
    purchasePackContents: null,
    packCountRaw: '',
    packKgRaw: '',
    countRaw: '',
    weightRaws: [],
  }
}

interface MerchSuggestion {
  id: string
  label: string
  title: string
  muted: boolean
  pluNumber: number | null
  line: MerchVisitFormLine
}

function markedIndex(index: number, count: number): number {
  if (count <= 0) return 0
  return ((index % count) + count) % count
}

export default function ProviderVisitMerchBlock({ products, memory, lines, onChange, invalid = false, fill = false }: Props) {
  const [query, setQuery] = useState('')
  const [focusKey, setFocusKey] = useState<string | null>(null)
  /** Sin tocar nada todavía (`undefined`), un producto solo se ve abierto. */
  const [openKey, setOpenKey] = useState<string | null | undefined>(undefined)
  const [highlight, setHighlight] = useState(0)
  const [listHidden, setListHidden] = useState(false)
  const queryRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Enter' || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.repeat) return
      const root = rootRef.current
      const target = event.target
      if (!root || !(target instanceof Node) || !root.contains(target)) return
      event.preventDefault()
      event.stopPropagation()
      queryRef.current?.focus()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [])

  const matches = useMemo(
    () => matchVisitMerchProducts(products, query),
    [products, query],
  )
  const queryKey = normalizeCatalogSearch(query)
  const exact = queryKey
    ? products.find(p => normalizeCatalogSearch(p.name) === queryKey) ?? null
    : null

  const runningTotal = useMemo(() => visitLinesTotalSoFar(lines), [lines])

  const shownKey = openKey === undefined ? (lines.length === 1 ? lines[0]!.key : null) : openKey

  // Al tocar «Registrar» y faltar algo, se abre el producto que hay que completar.
  // Sin `fill` el aviso sigue a cada tecla: ahí no se mueve el foco.
  useEffect(() => {
    if (!invalid || !fill) return
    if (lines.length === 0) { queryRef.current?.focus(); return }
    const wrong = lines.find(line => resolveFormLine(line) == null)
    if (!wrong) return
    setOpenKey(wrong.key)
    setFocusKey(wrong.key)
  }, [invalid, fill])

  const counts = useMemo(() => {
    const map = new Map<string, number>()
    for (const line of lines) {
      const key = merchProductKey(line.productId, line.name)
      map.set(key, (map.get(key) ?? 0) + 1)
    }
    return map
  }, [lines])

  const soldByKg = useMemo(() => new Set(products.filter(p => p.unit === 'kg').map(p => p.id)), [products])

  const showAdd = Boolean(query.trim()) && !exact && lines.length < MERCH_INTAKE_MAX_LINES

  const suggestions = useMemo(() => {
    const rows: MerchSuggestion[] = matches.map(product => ({
      id: product.id,
      label: product.name,
      title: product.name,
      muted: false,
      pluNumber: product.pluNumber,
      line: formLineFromProduct(product, memory[merchProductKey(product.id, product.name)]),
    }))
    // Insumos que ese proveedor ya trajo como «No se vende», con el último precio.
    const queryNorm = normalizeCatalogSearch(query)
    for (const [key, remembered] of Object.entries(memory)) {
      if (!remembered.notForSale || !remembered.name) continue
      if (!queryNorm || !normalizeCatalogSearch(remembered.name).includes(queryNorm)) continue
      rows.push({
        id: `remembered:${key}`,
        label: `No se vende: «${remembered.name}» · ${formatPurchaseUnitCost(remembered.unitCost)}`,
        title: remembered.name,
        muted: true,
        pluNumber: null,
        line: formLineFromRemembered({ ...remembered, name: remembered.name }),
      })
    }
    if (showAdd) {
      const name = query.trim()
      rows.push({
        id: 'add',
        label: `Agregar «${name}»`,
        title: name,
        muted: false,
        pluNumber: null,
        line: formLineFromName(name, false),
      })
      rows.push({
        id: 'not-for-sale',
        label: `No se vende: «${name}»`,
        title: name,
        muted: true,
        pluNumber: null,
        line: formLineFromName(name, true),
      })
    }
    return rows
  }, [matches, memory, query, showAdd])

  const listOpen = Boolean(query.trim()) && !listHidden && suggestions.length > 0
  const current = markedIndex(highlight, suggestions.length)

  const scrollMarkedRow = useCallback((node: HTMLLIElement | null) => {
    node?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  function pushLine(line: MerchVisitFormLine) {
    if (lines.length >= MERCH_INTAKE_MAX_LINES) return
    onChange([...lines, line])
    setQuery('')
    setFocusKey(line.key)
    setOpenKey(line.key)
    setHighlight(0)
    setListHidden(false)
  }

  function handleQueryKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!listOpen) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setHighlight(index => markedIndex(markedIndex(index, suggestions.length) + step, suggestions.length))
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const pick = suggestions[current]
      if (pick) pushLine(pick.line)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setListHidden(true)
    }
  }

  function updateLine(key: string, patch: Partial<MerchVisitFormLine>) {
    onChange(lines.map(l => l.key === key ? { ...l, ...patch } : l))
  }

  function removeLine(key: string) {
    onChange(lines.filter(l => l.key !== key))
  }

  const chip = fill
    ? 'shrink-0 rounded-lg border border-line bg-panel px-3 py-2 text-sm text-ink hover:bg-hover'
    : chipClass

  return (
    <div
      ref={rootRef}
      className={fill
        ? `flex min-h-0 flex-1 flex-col ${invalid ? 'bg-danger/5' : ''}`
        : `space-y-3 rounded-xl border p-3 ${invalid ? 'border-danger bg-danger/5' : 'border-line bg-app'}`}
    >
      {!fill && (
        <div className="flex items-center justify-between gap-2 min-w-0">
          <p className="text-sm font-medium text-ink">Lo que llegó</p>
          {runningTotal > 0 && (
            <p className="shrink-0 text-sm font-semibold tabular-nums text-ink">{formatARS(runningTotal)}</p>
          )}
        </div>
      )}

      <div className={fill ? 'flex shrink-0 items-start gap-2 px-5 pb-2 pt-2.5' : 'space-y-3'}>
      <div className="min-w-0 flex-1">
        <input
          ref={queryRef}
          type="text"
          value={query}
          aria-label="Buscar producto"
          onChange={e => {
            setQuery(e.target.value)
            setHighlight(0)
            setListHidden(false)
          }}
          onKeyDownCapture={handleQueryKeyDown}
          placeholder="Buscar producto…"
          maxLength={MERCH_INTAKE_NAME_MAX}
          autoComplete="off"
          className={fieldClass}
        />
        <SuggestPopover anchorRef={queryRef} open={listOpen}>
          <ul className="w-full">
            {suggestions.map((suggestion, index) => {
              const marked = index === current
              return (
                <li
                  key={suggestion.id}
                  ref={marked ? scrollMarkedRow : undefined}
                  data-merch-marked={marked ? 'true' : undefined}
                  className={`w-full ${marked ? 'bg-accent-soft' : ''}`}
                >
                  <button
                    type="button"
                    tabIndex={-1}
                    className={`flex w-full min-w-0 items-center gap-2 px-3 py-2 text-left text-sm ${
                      marked ? 'bg-accent-soft text-ink' : suggestion.muted ? 'text-muted hover:bg-hover' : 'hover:bg-hover'
                    }`}
                    onMouseDown={e => {
                      e.preventDefault()
                      pushLine(suggestion.line)
                    }}
                    onMouseEnter={() => setHighlight(index)}
                  >
                    <span className="min-w-0 flex-1 truncate" title={suggestion.title}>{suggestion.label}</span>
                    {suggestion.pluNumber != null && (
                      <span className="shrink-0 text-xs text-muted">PLU {suggestion.pluNumber}</span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </SuggestPopover>
      </div>

      <div className={`flex gap-2 ${fill ? 'shrink-0' : 'flex-wrap'}`}>
        <button type="button" className={chip} onClick={() => pushLine(emptyMediaResFormLine())}>
          Media res
        </button>
        <button type="button" className={chip} onClick={() => pushLine(emptyDelanteroFormLine())}>
          Delantero
        </button>
      </div>
      </div>

      <div className={fill ? 'min-h-0 flex-1 space-y-2 overflow-y-auto px-5 pb-3 [scrollbar-gutter:stable]' : 'space-y-2'}>
        {fill && lines.length === 0 && (
          <p className="py-10 text-center text-sm text-muted">Buscá lo que llegó para empezar.</p>
        )}
        {lines.map(line => (
          <VisitLineEditor
            key={line.key}
            line={line}
            soldByKg={line.productId != null && soldByKg.has(line.productId)}
            open={shownKey === line.key}
            onToggle={() => { setFocusKey(null); setOpenKey(shownKey === line.key ? null : line.key) }}
            duplicate={(counts.get(merchProductKey(line.productId, line.name)) ?? 0) > 1}
            focusQty={focusKey === line.key}
            invalid={invalid}
            onChange={patch => updateLine(line.key, patch)}
            onRemove={() => removeLine(line.key)}
          />
        ))}
      </div>

      {fill && (
        <div className="flex shrink-0 items-baseline justify-between gap-3 border-t border-line bg-panel px-5 py-2">
          <span className="min-w-0 truncate text-sm text-muted">Total de lo que llegó{lines.length > 0 ? ` (${lines.length})` : ''}</span>
          <span className="shrink-0 text-base font-semibold tabular-nums text-ink">{formatARS(runningTotal)}</span>
        </div>
      )}
    </div>
  )
}

function resolveFormLine(line: MerchVisitFormLine) {
  const draft = merchFormLineToDraft(line)
  if ('error' in draft) return null
  const r = resolveMerchVisitLine(draft, { id: line.key, sortOrder: 0 })
  return r.ok ? r.line : null
}

interface LineSummary {
  text: string
  missing: boolean
  needsQuantity?: boolean
  /** Se puede guardar así, pero conviene que se note. */
  warn?: boolean
}

/** Lo que dice el renglón cerrado: «3 bolsas × $ 12.000 · 15 kg», o qué falta. */
function lineSummary(line: MerchVisitFormLine, resolved: ReturnType<typeof resolveFormLine>, asksPackKg: boolean): LineSummary {
  const mode = billMode(line)
  const countRaw = mode === 'kg' ? line.kgRaw : mode === 'pack' ? line.packCountRaw : line.countRaw
  const count = mode === 'kg' ? parseDecimalInput(countRaw) : parseNumericInput(countRaw)
  if (!count) return { text: 'Falta la cantidad', missing: true, needsQuantity: true }
  const one = count === 1
  const quantity = mode === 'kg'
    ? `${countRaw} kg`
    : `${countRaw} ${mode === 'pack' ? (one ? packLabelSingular(line.purchasePackLabel) : packLabelPlural(visitPackLabel(line.purchasePackLabel))) : mode === 'pieces' ? (one ? 'pieza' : 'piezas') : (one ? 'unidad' : 'unidades')}`
  const price = parseDecimalInput(line.unitCostRaw)
  if (mode === 'pieces') {
    if (!resolved) return { text: `${quantity} · Faltan datos`, missing: true }
    const kilos = line.weightRaws.reduce((sum, raw) => sum + (parseDecimalInput(raw) ?? 0), 0)
    return { text: [quantity, kilos > 0 ? `${formatKgQuantity(kilos)} kg` : null].filter(Boolean).join(' · '), missing: false }
  }
  if (!price) return { text: `${quantity} · Falta el precio`, missing: true }
  if (!resolved) return { text: `${quantity} · Faltan datos`, missing: true }
  const text = `${quantity} × $ ${line.unitCostRaw.replace(/,00$/, '')}`
  if (asksPackKg && resolved.netKg == null) return { text: `${text} · Faltan los kilos`, missing: false, warn: true }
  if (resolved.packKg != null && resolved.netKg != null) return { text: `${text} · ${formatKgQuantity(resolved.netKg)} kg`, missing: false }
  return { text, missing: false }
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function VisitLineEditor({
  line,
  soldByKg,
  open,
  onToggle,
  duplicate,
  focusQty,
  invalid,
  onChange,
  onRemove,
}: {
  line: MerchVisitFormLine
  /** El producto se vende por kilo: el envase se anota con sus kilos y no con sus unidades. */
  soldByKg: boolean
  open: boolean
  onToggle: () => void
  duplicate: boolean
  focusQty: boolean
  invalid: boolean
  onChange: (patch: Partial<MerchVisitFormLine>) => void
  onRemove: () => void
}) {
  const qtyRef = useRef<HTMLInputElement>(null)
  const priceRef = useRef<HTMLInputElement>(null)
  const mode = billMode(line)
  const resolved = resolveFormLine(line)
  // Un renglón ya guardado con kilos los sigue pidiendo aunque el producto no esté más en la lista.
  const hadPackKg = useRef(line.packKgRaw !== '').current
  const asksPackKg = (soldByKg || hadPackKg) && formLineTakesPackKg(line)
  // Con el peso total a mano no se piden; el valor recordado queda guardado para la próxima.
  const showPackKg = asksPackKg && line.weighMode == null
  // Por kilo no hacen falta las unidades, salvo que ese proveedor ya las tuviera anotadas.
  const hadUnits = useRef(line.purchasePackContents != null).current
  const asksUnits = !asksPackKg && (hadUnits || !(soldByKg || hadPackKg))
  const packLabel = visitPackLabel(line.purchasePackLabel)
  const packName = packLabelSingular(packLabel)
  const packsName = packLabelPlural(packLabel)
  const ownPackLabel = useRef(line.purchasePackLabel).current
  const packLabels: string[] = [...VISIT_PACK_LABELS]
  if (ownPackLabel && !packLabels.some(label => samePackLabel(label, ownPackLabel))) packLabels.push(ownPackLabel)
  const weighOptions = weighModeLabels(packLabel, soldByKg || hadPackKg)
  const packKgTotal = showPackKg
    ? formatPackKgTotal(parseNumericInput(line.packCountRaw), parseDecimalInput(line.packKgRaw), packLabel)
    : null
  const summary = lineSummary(line, resolved, asksPackKg)
  const lineInvalid = invalid && resolved == null
  const qtyClass = lineInvalid
    ? `${fieldClass} border-danger focus:border-danger focus-visible:ring-2 focus-visible:ring-danger`
    : fieldClass

  useEffect(() => {
    if (!focusQty || !open) return
    const el = (summary.missing && !summary.needsQuantity ? priceRef.current : null) ?? qtyRef.current
    if (!el) return
    el.focus()
    el.scrollIntoView({ block: 'nearest' })
  }, [focusQty, open])

  function setMode(next: BillMode, label: string | null = null) {
    // De una bolsa a una caja cambia solo el nombre: lo ya cargado queda.
    if (next === 'pack' && mode === 'pack') {
      if (label && !samePackLabel(label, packLabel)) onChange({ purchasePackLabel: label })
      return
    }
    if (next === mode) return
    onChange(patchForMode(next, line, label))
  }

  function setWeigh(next: MerchWeighMode | null) {
    const packs = parseNumericInput(line.packCountRaw) ?? 0
    onChange({
      weighMode: next,
      weightRaws: next === 'each' ? resizeWeightInputs(packs, line.weightRaws) : (next === 'total' ? (line.weightRaws[0] ? [line.weightRaws[0]] : ['']) : []),
    })
  }

  const priceLabel = mode === 'pack' ? `Precio por ${packName}` : mode === 'unit' ? 'Precio por unidad' : mode === 'pieces' ? 'Precio (opcional, $/kg)' : 'Precio por kilo'
  const arrivalPaid = mode === 'pieces' && isPieceArrivalFormLine(line)

  const priceField = arrivalPaid ? (
    <label className="block min-w-0 space-y-1">
      <span className="block truncate text-xs text-muted" title="Monto pagado por la entrega">Monto pagado por la entrega</span>
      <MoneyField>
        <NumericInput
          value={line.deliveryPaidRaw ?? ''}
          onChange={v => onChange({
            deliveryPaidRaw: v,
            unitCostRaw: '0',
            moneyRole: v.trim() ? 'informed' : 'none',
          })}
          className={`${fieldClass} ${MONEY_FIELD_PADDING}`}
        />
      </MoneyField>
    </label>
  ) : (
    <label className="block min-w-0 space-y-1">
      <span className="block truncate text-xs text-muted" title={priceLabel}>{priceLabel}</span>
      <MoneyField>
        <DecimalInput
          ref={priceRef}
          value={line.unitCostRaw}
          onChange={v => {
            const patch: Partial<MerchVisitFormLine> = { unitCostRaw: v }
            if (mode === 'pieces') {
              const role: MerchMoneyRole | null = v.trim()
                ? (line.moneyRole === 'payable' ? 'payable' : 'informed')
                : 'none'
              patch.moneyRole = role
            }
            onChange(patch)
          }}
          maxDecimals={2}
          className={`${lineInvalid ? qtyClass : fieldClass} ${MONEY_FIELD_PADDING}`}
        />
      </MoneyField>
    </label>
  )

  const weightField = (key: number, label: string, raw: string) => (
    <label key={key} className="block min-w-0 space-y-1">
      <span className="text-xs text-muted">{label}</span>
      <DecimalInput
        value={raw}
        onChange={v => onChange({ weightRaws: line.weightRaws.map((w, idx) => idx === key ? v : w) })}
        weightMode
        className={fieldClass}
      />
    </label>
  )

  return (
    <div className={`rounded-lg border bg-panel ${lineInvalid ? 'border-danger' : open ? 'border-line-strong' : 'border-line'}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${open ? '' : 'hover:bg-hover'}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-ink" title={line.name || 'Sin nombre'}>{line.name || 'Sin nombre'}</span>
          <span className={`block truncate text-xs tabular-nums ${summary.missing || summary.warn ? 'text-warning' : 'text-muted'}`} title={summary.text}>{summary.text}</span>
        </span>
        {line.notForSale && (
          <span className="shrink-0 text-2xs text-muted" title="No se vende: suma al total y no crea producto">No se vende</span>
        )}
        <span className="shrink-0 text-right">
          <span className="block text-sm font-semibold tabular-nums text-ink">
            {resolved && resolved.moneyRole !== 'none' ? formatARS(resolved.costTotal) : '—'}
          </span>
          {resolved?.moneyRole === 'informed' && <span className="block text-2xs text-muted">Costo informado</span>}
        </span>
        <Chevron open={open} />
      </button>

      <CollapseReveal open={open}>
      {open && (
      <div className="space-y-2.5 px-3 pb-3 pt-0.5">
        {duplicate && (
          <p className="text-2xs text-muted">Este producto está dos veces. Se recuerda una sola forma.</p>
        )}

        <div className="flex flex-wrap gap-1">
          {([
            ['kg', 'Kilo'],
            ['unit', 'Unidad'],
            ...packLabels.map((label): [BillMode, string] => ['pack', label]),
            ['pieces', 'Por pieza'],
          ] as Array<[BillMode, string]>).map(([id, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => setMode(id, id === 'pack' ? label : null)}
              className={`rounded-md px-2 py-1 text-xs ${mode === id && (id !== 'pack' || samePackLabel(label, packLabel)) ? 'bg-accent-soft text-ink' : 'text-muted hover:bg-hover'}`}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            aria-label={`Quitar ${line.name || 'producto'}`}
            className="ml-auto rounded-md px-2 py-1 text-xs text-muted hover:bg-hover hover:text-danger-ink"
            onClick={onRemove}
          >
            Quitar
          </button>
        </div>

        <div className={`grid gap-2.5 ${mode === 'pack' && (showPackKg || asksUnits) ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {mode === 'kg' && (
            <label className="block min-w-0 space-y-1">
              <span className="text-xs text-muted">Kilos</span>
              <DecimalInput ref={qtyRef} value={line.kgRaw} onChange={v => onChange({ kgRaw: v })} weightMode className={qtyClass} />
            </label>
          )}
          {mode === 'unit' && (
            <label className="block min-w-0 space-y-1">
              <span className="text-xs text-muted">Unidades</span>
              <NumericInput ref={qtyRef} value={line.countRaw} onChange={v => onChange({ countRaw: v })} className={qtyClass} />
            </label>
          )}
          {mode === 'pack' && (
            <>
              <label className="block min-w-0 space-y-1">
                <span className="block truncate text-xs text-muted" title={capitalize(packsName)}>{capitalize(packsName)}</span>
                <NumericInput
                  ref={qtyRef}
                  value={line.packCountRaw}
                  onChange={v => {
                    const n = parseNumericInput(v) ?? 0
                    onChange({
                      packCountRaw: v,
                      weightRaws: line.weighMode === 'each' ? resizeWeightInputs(n, line.weightRaws) : line.weightRaws,
                    })
                  }}
                  className={qtyClass}
                />
              </label>
              {showPackKg ? (
                <label className="block min-w-0 space-y-1">
                  <span className="block truncate text-xs text-muted" title={`Kilos de cada ${packName}`}>Kilos de cada {packName}</span>
                  <DecimalInput
                    value={line.packKgRaw}
                    onChange={v => onChange({ packKgRaw: v })}
                    weightMode
                    maxDecimals={3}
                    maxWholeDigits={3}
                    className={fieldClass}
                  />
                </label>
              ) : asksUnits && (
                <label className="block min-w-0 space-y-1">
                  <span className="block truncate text-xs text-muted" title={`1 ${packName} =`}>1 {packName} =</span>
                  <NumericInput
                    value={line.purchasePackContents != null ? String(line.purchasePackContents) : ''}
                    onChange={v => onChange({ purchasePackContents: parseNumericInput(v) })}
                    placeholder="unidades"
                    className={fieldClass}
                  />
                </label>
              )}
            </>
          )}
          {mode === 'pieces' && (
            <label className="block min-w-0 space-y-1">
              <span className="text-xs text-muted">Piezas</span>
              <NumericInput
                ref={qtyRef}
                value={line.countRaw}
                onChange={v => {
                  const n = parseNumericInput(v) ?? 0
                  onChange({ countRaw: v, weightRaws: resizeWeightInputs(n, line.weightRaws) })
                }}
                className={qtyClass}
              />
            </label>
          )}
          {priceField}
        </div>

        {packKgTotal && <p className="text-xs tabular-nums text-muted">{packKgTotal}</p>}

        {mode === 'pack' && (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Kilos">
            <span className="pr-1 text-xs text-muted" aria-hidden="true">Kilos:</span>
            {weighOptions.map(([id, label]) => (
              <button
                key={label}
                type="button"
                aria-pressed={line.weighMode === id}
                onClick={() => setWeigh(id)}
                className={`rounded-md px-2 py-1 text-xs ${line.weighMode === id ? 'bg-accent-soft text-ink' : 'text-muted hover:bg-hover'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {mode === 'pack' && line.weighMode === 'total' && (
          <label className="block space-y-1">
            <span className="text-xs text-muted">Peso total (kg)</span>
            <DecimalInput
              value={line.weightRaws[0] ?? ''}
              onChange={v => onChange({ weightRaws: [v] })}
              weightMode
              className={fieldClass}
            />
          </label>
        )}
        {((mode === 'pack' && line.weighMode === 'each') || mode === 'pieces') && line.weightRaws.length > 0 && (
          <div className="grid grid-cols-3 gap-2.5">
            {line.weightRaws.map((raw, i) => weightField(i, `${mode === 'pack' ? packLabel : 'Pieza'} ${i + 1} (kg)`, raw))}
          </div>
        )}

          {mode === 'pieces' && !arrivalPaid && line.unitCostRaw.trim() && (
            <button
              type="button"
              className={chipClass}
              onClick={() => onChange({ moneyRole: line.moneyRole === 'payable' ? 'informed' : 'payable' })}
            >
              {line.moneyRole === 'payable' ? 'Se paga' : 'Costo informado'}
            </button>
          )}
      </div>
      )}
      </CollapseReveal>
    </div>
  )
}
