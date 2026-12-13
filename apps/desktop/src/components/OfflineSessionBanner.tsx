/**
 * Franjas amarillas de conexión, arriba de todo. No se pueden cerrar: la
 * cajera tiene que saber que opera sin internet.
 */
function ConnectionStatusBanner({ label, text }: { label: string; text: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className="flex shrink-0 items-center justify-center gap-2 bg-yellow-400 px-4 py-2 text-sm font-bold text-yellow-900 shadow-md"
    >
      <span aria-hidden="true">⚠</span>
      <span className="flex-1 text-center">{text}</span>
      <span aria-hidden="true">⚠</span>
    </div>
  )
}

/** Se entró a la app sin internet: el login se validó contra la copia de esta PC. */
export function OfflineSessionBanner() {
  return <ConnectionStatusBanner label="Sesión sin conexión" text="Sin conexión — sesión guardada localmente" />
}

/** Se cortó internet con la sesión ya abierta. Se va sola cuando vuelve. */
export function NoInternetBanner() {
  return <ConnectionStatusBanner label="Sin internet" text="Sin internet. Lo que cargues se guarda y se sube cuando vuelva." />
}
