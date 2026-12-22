/** «?» redondo que abre una explicación. `label` es la pregunta que responde. */
export default function HelpButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line text-sm font-semibold text-muted hover:bg-hover hover:text-ink short:h-6 short:w-6"
    >
      ?
    </button>
  )
}
