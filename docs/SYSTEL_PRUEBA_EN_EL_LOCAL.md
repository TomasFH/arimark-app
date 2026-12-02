# Probar la Systel en el local (rama `systel-prueba`)

Es una prueba en **modo dev** (`pnpm dev`). Usa su propia base de datos, no se conecta a la nube y no toca la app instalada ni la Kretz.

## 1. Preparar la PC (una sola vez, con internet)

Hace falta Git, Node 26 y pnpm. En PowerShell:

```powershell
git clone https://github.com/TomasFH/arimark-app.git arimark-systel
cd arimark-systel
git checkout systel-prueba
pnpm install
```

`pnpm install` baja varios cientos de MB y tarda un rato. Si después `pnpm dev` dice «Electron failed to install correctly», borrá `node_modules` y repetí `pnpm install`.

## 2. Antes de abrir

- **Cerrá la app instalada (Arimark App) y el programa de Systel.** Si alguno tiene el COM abierto, la prueba no puede usarlo.
- Pasá el cable a la **Systel** y encendela.

## 3. Abrir en modo dev

```powershell
pnpm dev
```

- En la pantalla de ingreso, tocá **«Saltar login (modo pruebas)»**.
- Si pide abrir turno, abrilo con cualquier monto.
- En la caja, abajo a la izquierda, está la franja amarilla **«DEV — SANDBOX»**. Tocala y elegí la pestaña **Systel**.

## 4. La prueba, en orden

1. **COM**: elegí el de la Systel. La vez pasada fue `COM12`, pero puede cambiar. Dirección **20**, sector **2**.
2. **«1. Leer balanza»**: tiene que decir *protocolo 0060, 0 decimales*. Si no contesta, revisá el COM, la dirección y que el programa de Systel esté cerrado.
3. **«2. Leer formato de etiqueta»**: anotá qué dice en *Pesable*. Si empieza con **23**, el prefijo nuevo ya está en la balanza.
4. **«3. PLU de prueba» → «Mandar y releer»**: manda el PLU 999 a $15.000 y lo vuelve a leer. Tiene que decir *Quedó igual a lo enviado*.
5. **Imprimí una etiqueta del PLU 999** desde la balanza (por ejemplo, con algo de 0,500 kg).
6. **Sacale una foto al código de barras y a los números de abajo.** Esto es lo más importante de la prueba.
7. **Escaneala en la caja** del modo dev:
   - Si el código empieza con **23**, la caja la lee como Systel y tiene que mostrar el importe de la etiqueta (por ejemplo $7.500 por medio kilo). Si el PLU 999 no está en el catálogo de prueba, puede avisarlo: lo que importa es el número.
   - Si empieza con **20**, la caja la va a leer como si fuera Kretz y el número va a salir mal. **Eso no es un error de la prueba:** significa que el formato del PLU gana sobre el de la balanza y hay que cambiar una cosa en cómo se mandan los productos.

## 5. Qué traer

- La foto de la etiqueta.
- El registro: botón **«Copiar»** de la pestaña, pegado en un archivo de texto. También queda completo en el archivo que dice la pestaña abajo (`…\dev\systel.log`).

## Si algo falla

Nada de esto toca la app instalada. Cerrá `pnpm dev` (Ctrl+C en PowerShell) y abrí Arimark App como siempre.
