# DESIGN.md — App desktop (POS)

Identidad Operate: mostrador, no marketing. El **claro** es la fuente de verdad; el oscuro es el mismo sistema invertido.

## Tokens

`:root` = light. `[data-theme="dark"]` = par. Clases Tailwind: `bg-app`, `bg-panel`, `bg-raised`, `bg-input`, `bg-hover`, `bg-accent-soft`, `text-ink`, `text-muted`, `text-subtle`, `border-line`, `border-line-strong`, `border-line-accent`, `bg-accent`, `text-accent`, `text-accent-fg`, `danger`, `success`, `warning` / `bg-warning-soft` (aviso que no es error, p. ej. «precio cambiado»: se lee sobre la fila marcada en coral), `bg-overlay`.

### Claro

| Rol | Hex |
|---|---|
| Canvas | `#F4F5F7` |
| Panel / card | `#FFFFFF` |
| Texto | `#1C1C1E` |
| Muted | `#63636B` (5,9:1 sobre blanco) |
| Subtle (placeholders, pistas) | `#7C7C85` |
| Borde | `#E6E6EB` |
| Acento (coral-rojo) | `#E85D4C` |
| Wash selección | `#FDE8E3` |
| Peligro | `#C0362C` |
| Éxito | `#1F7A38` |
| Aviso (ámbar) | `#8A5300` sobre `#FBECCB` |

### Oscuro

| Rol | Hex |
|---|---|
| App | `#171412` |
| Panel | `#221E1C` |
| Raised | `#2B2624` |
| Texto | `#F5F2F0` |
| Muted | `#A39C98` |
| Borde | `#3A3432` |
| Acento | el mismo `#E85D4C` |
| Aviso (ámbar) | `#F2C46D` sobre ámbar al 16 % |

No cablear `business.json.theme.accent` desde este archivo: un accent por cliente rompería el par claro/oscuro.

## Primitivos

`src/components/ui/`: `Button` (primary coral / secondary / ghost / danger), `Modal` (portal, Escape, overlay), `CollapseReveal` (estirar alto), `SuggestPopover` (autocomplete fuera del flujo), `ScreenHeader`, `ActionMenu`, `ListRow`, `SectionLabel`, `BrandMark` (hexágono, sin emoji de cliente).

Campos enteros: `NumericInput` (`type="text"` + `inputMode="numeric"`, sin `pattern`). Texto de usuario: `min-w-0 truncate` + `title`.

## Agrupación

Una acción primaria por contexto; el resto en hamburguesa o `ActionMenu`.

Caja — riel: Menú, Venta, Registrar pedido, Registrar vale, Registrar gasto, Consultar turno. Dos palabras van en dos líneas centradas (10px); una palabra, en una línea (11px). Hamburguesa: Ingreso, Cebo, Saldar + consultas/operación/apariencia/sesión.

Tema: `UiSettings.colorScheme` (`light` default), `applyColorScheme` al boot.

En claro, los números finos en fuente mono que tienen que leerse de lejos (p. ej. «$ … en caja») llevan `.light-strong`: más grosor solo en claro; el oscuro no cambia.

## Movimiento — estirar

Cuando un modal o sección cambia de alto porque cambió el **contenido del formulario** (pestaña, visita resuelta, bloque que se abre), usar:

- `.modal-panel-grow` en el panel (`Modal`)
- `CollapseReveal` en el bloque que entra o sale

Misma curva: `--motion-grow-duration` (200ms) y `--motion-grow-ease` (`cubic-bezier(0.22, 1, 0.36, 1)`).

**No** estirar el marco por autocomplete. Las sugerencias van en `SuggestPopover`, portal **dentro del cuerpo del modal** (no sobre el título ni Cerrar/Registrar). Siguen al campo durante el estirar.

Clase CSS del bloque: `.height-reveal`.
