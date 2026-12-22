/** Chico / Normal / Grande / Muy grande. Sin tamaño elegido (zoom viejo en porcentaje) no marca ninguno. */
import { SCREEN_SIZES, SCREEN_SIZE_IDS, type ScreenSize } from '@carniceria/shared'
import { cx } from './ui'

interface Props {
  value: ScreenSize | undefined
  onPick: (size: ScreenSize) => void
}

export default function ScreenSizePicker({ value, onPick }: Props) {
  return (
    <div role="group" aria-label="Tamaño" className="grid grid-cols-4 rounded-xl bg-hover p-1">
      {SCREEN_SIZE_IDS.map(id => (
        <button
          key={id}
          type="button"
          onClick={() => onPick(id)}
          aria-pressed={value === id}
          className={cx(
            'whitespace-nowrap rounded-lg px-1 py-1.5 text-sm font-medium transition-colors',
            value === id ? 'bg-panel text-ink shadow-[0_1px_2px_rgba(28,28,30,0.12)]' : 'text-muted hover:text-ink',
          )}
        >
          {SCREEN_SIZES[id].label}
        </button>
      ))}
    </div>
  )
}
