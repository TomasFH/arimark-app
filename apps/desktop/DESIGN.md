---
name: Carnicería — app de escritorio
description: Punto de venta de mostrador y pantallas de los jefes. Claro y oscuro.
colors:
  accent: "#E85D4C"
  accent-soft: "#FDE8E3"
  app: "#F4F5F7"
  panel: "#FFFFFF"
  hover: "#ECECEF"
  ink: "#1C1C1E"
  muted: "#63636B"
  subtle: "#7C7C85"
  line: "#E6E6EB"
  line-strong: "#D1D1D6"
  danger: "#C0362C"
  success: "#1F7A38"
  warning: "#8A5300"
  warning-soft: "#FBECCB"
  dark-app: "#171412"
  dark-panel: "#221E1C"
  dark-raised: "#2B2624"
  dark-input: "#1C1917"
  dark-hover: "#322C2A"
  dark-ink: "#F5F2F0"
  dark-muted: "#A39C98"
  dark-line: "#3A3432"
  dark-danger-ink: "#F08A7E"
  dark-success-ink: "#8ED4A8"
  dark-warning: "#F2C46D"
typography:
  title:
    fontSize: "1rem"
    fontWeight: 600
  body:
    fontSize: "0.875rem"
    lineHeight: "1.25rem"
  support:
    fontSize: "0.75rem"
    lineHeight: "1rem"
  minimum:
    fontSize: "0.6875rem"
    lineHeight: "0.875rem"
rounded:
  md: "6px"
  lg: "8px"
  xl: "12px"
  2xl: "16px"
  full: "9999px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.panel}"
    rounded: "{rounded.xl}"
    height: "40px"
    padding: "0 16px"
  button-secondary:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    height: "40px"
    padding: "0 16px"
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.panel}"
    rounded: "{rounded.xl}"
    height: "40px"
    padding: "0 16px"
---

# Guía de diseño — app de escritorio

Los valores salen de `src/index.css` y `tailwind.config.ts`: si cambian ahí, se cambian acá. Las reglas las pidió el desarrollador. Si una pantalla vieja no las cumple, la regla vale para la próxima vez que se toque. El celu tiene su propio diseño y no usa esta guía.

## Overview

Es una herramienta de mostrador, no una página para vender algo. La usan cajeras apuradas, con clientes adelante, en monitores chicos (1366 × 768); y los jefes, para consultar plata y mercadería.

- Lo llamativo sale de ordenar bien, no de sumar colores ni adornos.
- La app cuenta las cosas como las contaría la cajera. Un pago real es una fila, aunque por dentro se reparta. Deuda vieja + entró − pagó = queda.
- Antes de inventar algo, buscar si la app ya lo hace y usar lo mismo (ejemplo: «10+2» en el conteo de billetes y en el de stock).

## Colors

El claro es la fuente de verdad; el oscuro es el mismo sistema en carbón cálido. Usar siempre las clases, nunca un color escrito a mano: `bg-app`, `bg-panel`, `bg-raised`, `bg-input`, `bg-hover`, `bg-accent-soft`, `text-ink`, `text-muted`, `text-subtle`, `border-line`, `border-line-strong`, `border-line-accent`, `bg-accent`, `text-accent-fg`.

- **Coral (`accent`):** la acción principal, lo elegido y el foco. Nada más.
- **`accent-soft`:** fondo de la fila elegida o donde se está escribiendo.
- **`ink` / `muted` / `subtle`:** texto, texto de apoyo y pistas. Lo que hay que leer sí o sí, como «Sin contar», va en `muted`: `subtle` no alcanza el contraste.
- **Rojo y verde como texto:** `text-danger-ink` y `text-success-ink`, que en oscuro se aclaran.
- **Ámbar (`warning`):** aviso que no es error, por ejemplo «precio cambiado».
- **Medios de pago:** `pay-*`, solo para el medio de pago.

El color por cliente de `business.json` no se conecta desde acá: rompería el par claro y oscuro.

## Typography

Una sola letra, la del sistema. Los tamaños crecen con el «Tamaño de pantalla» (`--letter`), así que se usan las clases (`text-2xs` a `text-5xl`), nunca `text-[13px]`. `text-2xs` es el mínimo.

- Título de ventana: `text-base font-semibold`. Título de pantalla: `text-sm font-semibold` (`ScreenHeader`).
- Filas, campos y botones: `text-sm`. Apoyo: `text-xs`.
- Números que se comparan: `tabular-nums`.
- Números en `font-mono` que se leen de lejos («$ … en caja»): sumar `.light-strong`, que los engrosa solo en claro.

## Layout

- **Es escritorio.** Nada de una columna angosta centrada como en un celular. Usar el ancho (hasta 1600 px) sin rellenarlo de espacio vacío.
- **Lista y panel al costado** es el modelo para consultar: se elige a la izquierda y el detalle se ve a la derecha, sin abrir otra ventana. Ejemplos aprobados: Pedidos, Fiados, Proveedores.
- **Los registros no estiran la ventana.** Alto fijo y desplazamiento propio en la lista; tiene que aguantar muchos.
- **Las ventanas de carga solo cargan.** Lo cargado se consulta en otro lado. Dónde se consulta algo nuevo, se pregunta antes.
- **Lo último arriba** en toda lista de movimientos (`src/lib/newestFirst.ts`).
- **Tablas anchas:** filas de dos tonos (`bg-panel` y `bg-app`), para no perder el renglón. Ejemplos: Catálogo y Conteo de stock.
- **Nada aparece de golpe ni cambia de tamaño una fila.** El lugar de un resultado o un estado ya está reservado.
- **Una fila se despliega solo si tiene algo más para mostrar.**
- Tarjetas que van juntas, del mismo tamaño.
- Una acción principal por lugar; el resto, en el menú o en `ActionMenu`. No se suman botones al costado de la caja.
- Los anchos que encierran texto crecen con la letra: usar los de Tailwind o `w-[calc(9rem*var(--letter))]`. Sin desplazamiento horizontal desde 1280 px.
- `short:` y `tight:` son las variantes para poco alto y poco ancho.

## Elevation & Depth

Casi todo es plano: se separa con el tono del fondo y una línea fina (`border-line`). La sombra es solo para lo que flota: ventanas (`0 12px 40px`, suave) y botones llenos (apenas).

De abajo hacia arriba: ventanas (`z-50`), ventanas sobre ventanas (`z-[60]` y `z-[70]`), carteles que aparecen y se van (`z-[80]`), búsqueda rápida (`z-[100]`) y los avisos de toda la app, siempre adelante (`<Modal layer="app">`, 110). Una prueba cuida que nada quede arriba de esos avisos.

## Shapes

- Campos, filas y botones chicos: 8 px (`rounded-lg`). Botones normales y tarjetas: 12 px (`rounded-xl`). Ventanas: 16 px (`rounded-2xl`). Etiquetas: 6 px (`rounded-md`). Redondo completo (`rounded-full`): puntos de estado y barra de desplazamiento.
- Íconos de línea, dibujados en SVG. Sin emojis ni símbolos en lugar de íconos.

## Components

Usar los de `src/components/ui/` antes de armar uno a mano: `Button`, `Modal`, `CollapseReveal`, `SuggestPopover`, `ScreenHeader`, `ActionMenu`, `ListRow`, `SectionLabel`, `NoteText`, `AppToast`, `BrandMark`.

- **Botones:** `primary` (coral), `secondary`, `ghost`, `danger`. El de guardar se deshabilita solo mientras guarda.
- **Campos numéricos:** `NumericInput` y `DecimalInput`. Nunca `type="number"` ni `pattern`.
- **Campo obligatorio:** se avisa en el rótulo. Si falta al guardar, la pantalla lleva al campo, le pone borde rojo y explica abajo qué falta.
- **Sugerencias:** la app propone un valor y se puede cambiar. Un motivo puede quedar vacío o en «Otros».
- **Texto largo:** `min-w-0 truncate` y `title` con el texto entero.
- **Teclado:** se tiene que poder cargar sin mouse. Escape cierra solo lo de arriba. Las teclas nunca llegan a lo que está tapado.
- **Autocompletar:** `SuggestPopover`, dentro del cuerpo de la ventana. No la estira ni tapa el título o los botones.
- **Caja, botones del costado:** Menú, Venta, Registrar pedido, Registrar vale, Registrar gasto y Consultar turno (`text-2xs`; dos palabras van en dos líneas). El resto está en el Menú: Caja, Operación, Consultas, Ajustes y Sesión.

### Movimiento

Solo cuando cambia el contenido del formulario: `.modal-panel-grow` en el panel y `CollapseReveal` (`.height-reveal`) en el bloque que entra o sale. Los dos usan `--motion-grow-duration` (200 ms) y `--motion-grow-ease`. No se anima por adorno.

## Do's and Don'ts

### Do:

- **Do** cargar Impeccable antes de tocar una pantalla y pasar `impeccable detect --changed` al final.
- **Do** mirar cada cambio en claro y en oscuro, en 1366 × 768, con letra Normal y Grande.
- **Do** proponer dos o tres diseños antes de rehacer una pantalla entera.
- **Do** escribir textos cortos, como habla la cajera. Releerlos y sacar los que no hagan falta.
- **Do** decir «los jefes» en todo texto visible.

### Don't:

- **Don't** poner párrafos que expliquen la pantalla: una línea de ayuda, como mucho.
- **Don't** escribir «admin», «bulto» ni palabras técnicas en la pantalla.
- **Don't** dejar un botón deshabilitado sin decir por qué.
- **Don't** sumar colores para llamar la atención.
- **Don't** abrir una ventana para algo que entra en el panel del costado.
