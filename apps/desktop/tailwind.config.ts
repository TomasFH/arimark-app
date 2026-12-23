import plugin from 'tailwindcss/plugin'
import type { Config } from 'tailwindcss'

/**
 * Letra que acompaña al tamaño de pantalla: `--letter` la pone `applyLetterScale`.
 */
function letter(rem: number, lineHeight: number | string): [string, { lineHeight: string }] {
  const scaled = (value: number) => `calc(${value}rem * var(--letter, 1))`
  return [scaled(rem), { lineHeight: typeof lineHeight === 'string' ? lineHeight : scaled(lineHeight) }]
}

/**
 * Anchos que encierran texto (ventanas, columnas, campos): crecen con la letra,
 * así entra lo mismo que antes. Los márgenes y los íconos no crecen.
 * Un ancho escrito a mano va igual: `w-[calc(9rem*var(--letter))]`.
 */
function widths(rems: Record<string, number>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(rems).map(([name, rem]) => [name, `calc(${rem}rem * var(--letter, 1))`]),
  )
}

const FIELD_WIDTHS = widths(
  Object.fromEntries([14, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 72, 80, 96].map(step => [step, step / 4])),
)

const config: Config = {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      // Más altos que los de Tailwind: la letra ocupa hasta 1,36 veces más y el
      // ancho de la ventana no lo sabe. Con estos, dos columnas aparecen cuando entran.
      screens: { sm: '800px', md: '1000px', lg: '1230px', xl: '1500px', '2xl': '1800px' },
      // Los mismos tamaños de Tailwind, por la escala de letra. `2xs` es el mínimo.
      fontSize: {
        '2xs': letter(0.6875, 0.875),
        xs: letter(0.75, 1),
        sm: letter(0.875, 1.25),
        base: letter(1, 1.5),
        lg: letter(1.125, 1.75),
        xl: letter(1.25, 1.75),
        '2xl': letter(1.5, 2),
        '3xl': letter(1.875, 2.25),
        '4xl': letter(2.25, 2.5),
        '5xl': letter(3, '1'),
      },
      width: FIELD_WIDTHS,
      minWidth: FIELD_WIDTHS,
      maxWidth: widths({
        xs: 20, sm: 24, md: 28, lg: 32, xl: 36,
        '2xl': 42, '3xl': 48, '4xl': 56, '5xl': 64, '6xl': 72, '7xl': 80,
      }),
      colors: {
        // Fallback para pantallas aún no migradas a tokens (theme-pass).
        zinc: {
          950: '#18181b',
        },
        app: 'var(--bg-app)',
        panel: 'var(--bg-panel)',
        raised: 'var(--bg-raised)',
        input: 'var(--bg-input)',
        hover: 'var(--bg-hover)',
        ink: 'var(--text)',
        muted: 'var(--text-muted)',
        subtle: 'var(--text-subtle)',
        line: {
          DEFAULT: 'var(--border)',
          strong: 'var(--border-strong)',
          accent: 'var(--border-accent)',
        },
        // Los colores de estado van por canales RGB para que acepten
        // transparencia (bg-danger/10, ring-accent/40…). Con un var() hex
        // Tailwind no genera esas clases y el fondo sale transparente.
        accent: {
          DEFAULT: 'rgb(var(--accent-rgb) / <alpha-value>)',
          fg: 'rgb(var(--accent-fg-rgb) / <alpha-value>)',
          soft: 'var(--bg-accent-soft)',
        },
        // `ink` = versión para texto (en oscuro, más clara); `soft` = fondo de aviso.
        danger: {
          DEFAULT: 'rgb(var(--danger-rgb) / <alpha-value>)',
          ink: 'var(--danger-ink)',
          soft: 'var(--danger-soft)',
        },
        success: {
          DEFAULT: 'rgb(var(--success-rgb) / <alpha-value>)',
          ink: 'var(--success-ink)',
          soft: 'var(--success-soft)',
        },
        warning: {
          DEFAULT: 'rgb(var(--warning-rgb) / <alpha-value>)',
          soft: 'var(--warning-soft)',
        },
        pay: {
          cash: 'var(--pay-cash)',
          'cash-soft': 'var(--pay-cash-soft)',
          debit: 'var(--pay-debit)',
          'debit-soft': 'var(--pay-debit-soft)',
          wallet: 'var(--pay-wallet)',
          'wallet-soft': 'var(--pay-wallet-soft)',
          credit: 'var(--pay-credit)',
          'credit-soft': 'var(--pay-credit-soft)',
        },
        overlay: 'var(--overlay)',
      },
    },
  },
  plugins: [
    // Van como variantes y no en `screens`: con medidas escritas ahí, Tailwind
    // deja de generar los `max-lg:` y `min-[1200px]:` de toda la app.
    plugin(({ addVariant }) => {
      // Poco alto: monitor chico o tamaño muy grande.
      addVariant('short', '@media (max-height: 640px)')
      // Poco ancho para la caja con la letra grande.
      addVariant('tight', '@media (max-width: 1100px)')
    }),
  ],
}

export default config
