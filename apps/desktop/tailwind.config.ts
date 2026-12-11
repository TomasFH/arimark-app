import type { Config } from 'tailwindcss'

const config: Config = {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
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
  plugins: [],
}

export default config
