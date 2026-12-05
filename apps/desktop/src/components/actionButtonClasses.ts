/**
 * Botones de acción dentro del detalle desplegado de «Consultar turno» (Aportes,
 * Gastos). Se usan con `<Button variant="secondary" size="sm">`.
 *
 * El detalle desplegado tiene fondo gris («hover»), así que un botón sin fondo
 * propio no mostraba efecto al pasar el mouse. Estos llevan borde y cambian al
 * pasar el mouse: el común aclara el fondo y marca el borde en gris; el de
 * anular lleva el borde rojo siempre (saca o revierte plata) y lo refuerza al
 * pasar el mouse. Letra normal, no negrita.
 *
 * Ojo: los colores del tema son variables (`var(--danger)`), y Tailwind no
 * genera las clases con transparencia como `border-danger/40`. Por eso la
 * transparencia va con `color-mix`, como en el botón primario.
 */
export const ACTION_BUTTON = '!font-medium hover:!border-subtle hover:!bg-raised'
export const DANGER_ACTION_BUTTON = [
  '!font-medium !text-danger',
  '!border-[color:color-mix(in_srgb,var(--danger)_45%,transparent)]',
  'hover:!border-[color:var(--danger)]',
  'hover:!bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]',
].join(' ')

/** Fondo verde tenue para las líneas de deuda saldada o pagada (`bg-success/10` no se genera). */
export const SUCCESS_SOFT_BG = 'bg-[color-mix(in_srgb,var(--success)_12%,transparent)]'
