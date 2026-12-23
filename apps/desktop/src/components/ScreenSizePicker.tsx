/** Chico / Normal / Grande / Muy grande. En un monitor chico, sin Muy grande. */
import { SCREEN_SIZES, SCREEN_SIZE_IDS, type ScreenSize } from '@carniceria/shared'
import { cx } from './ui'

interface Props {
  value: ScreenSize | undefined
  smallMonitor?: boolean | undefined
  onPick: (size: ScreenSize) => void
}

export default function ScreenSizePicker({ value, smallMonitor = false, onPick }: Props) {
  const sizes = SCREEN_SIZE_IDS.filter(id => !(smallMonitor && id === 'xlarge'))
  return (
    <div role="group" aria-label="Tamaño" className={cx('grid rounded-xl bg-hover p-1', smallMonitor ? 'grid-cols-3' : 'grid-cols-4')}>
      {sizes.map(id => (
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
