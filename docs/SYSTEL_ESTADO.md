# Systel Cuora Max — estado al 8/12/2026

Resumen de todo lo que se sabe de la Systel hasta hoy. Es la puerta de entrada: el detalle está en los otros documentos.

| Documento | Para qué |
|---|---|
| [SYSTEL_IMPLEMENTACION_PLAN.md](./SYSTEL_IMPLEMENTACION_PLAN.md) | Alcance y etapas (1 a 6) |
| [SYSTEL_IMPLEMENTACION_HANDOFF.md](./SYSTEL_IMPLEMENTACION_HANDOFF.md) | Decisiones y lo prohibido |
| [SYSTEL_CUORA_MAX_PROTOCOLO.md](./SYSTEL_CUORA_MAX_PROTOCOLO.md) | Protocolo. La sección 0 (prueba del 28/11) manda sobre el resto |
| [SYSTEL_PRUEBA_EN_EL_LOCAL.md](./SYSTEL_PRUEBA_EN_EL_LOCAL.md) | Paso a paso de la prueba con `pnpm dev` en el local |
| [hardware/systel/](./hardware/systel/) | PDF oficial V6.0 (el de esta balanza) |

## Qué se quiere

Lo mismo que ya hace la Kretz, nada más:

1. **Mandar los productos (PLUs) a la balanza** con nombre y precio.
2. **Cobrar en la caja el ticket que imprime la balanza.**

El prefijo de la etiqueta lo cambia el operador en el programa oficial de Systel. La app no cambia la configuración de la balanza.

## La balanza

- Modelo **CM30MBXUF1**, en Camarones/San Martín. Protocolo **0060** (PDF V6.0).
- USB que aparece como puerto COM (chip FTDI, el mismo que la Kretz: por el USB no se distingue la marca). 115200, 8N1.
- El 28/11 apareció como **COM12** en la PC del local. Puede cambiar.
- Responde en la **dirección 20**. Sector **2** = CARNICERIA (viene de fábrica).
- Firma: `F2000 C030000 S0060 P08000 A060 D0` → 30 kg, protocolo 0060, 8000 PLUs, **precios sin decimales** (pesos enteros, tope $999.999).
- Formatos de etiqueta leídos el 28/11: pesable `20PPPPIIIIII`, unitario `21PPPPIIIIII`, suma `22AAIIIIIIII`. El plan es dejar el pesable en `23PPPPIIIIII` desde el programa oficial.
- El **PLU 999** de prueba quedó cargado a propósito ($15.000/kg).

## Qué ya se probó en campo

**28/11**, con el programa oficial de prueba, sin la app:

| Prueba | Resultado |
|---|---|
| Leer firma, configuración, sectores, lista de PLUs | Funciona |
| Alta de PLU con la **función 4** | Mal: toma $15.000 como $150. **No usar** |
| Alta de PLU con la **función 61** (155 bytes) | Bien: $15.000/kg, 0,500 kg → $7.500 |
| La lista de PLUs llega en dos pedazos | Hay que juntar bytes hasta que cierre el control (XOR) |

**Falta ver:** una etiqueta impresa **después** de pasar el pesable a 23. Es la prueba que decide cómo seguir (ver más abajo).

La visita del 3/12 con la pestaña de prueba no tiene resultados anotados acá. Si se hizo, agregarlos en esta sección.

## Qué está programado (rama `systel-prueba`)

La rama sale de la **0.7.1** (`rediseno-informacion`). **No está en ningún instalador.** La app instalada en los locales no sabe nada de Systel.

| Etapa | Qué hace | Estado |
|---|---|---|
| 1 | Armar y leer los mensajes de la balanza: alta de PLU (F61, 155 bytes por posiciones), lectura de PLU (F62), firma (F2). Nombres de 18 letras: mayúsculas, sin tildes, ñ→N. Simulador para tests | Hecho, con tests |
| 2 | La caja cobra la etiqueta Systel: **23** por peso y **21** por unidad (producto de 4 cifras + importe de 6 cifras en pesos). **20** sigue siendo Kretz. **22** (suma) no se cobra. Vale para la caja, los vales y el precio abierto | Hecho, con tests. **Nunca se probó con una etiqueta real** |
| 3 | Leer `scale.json` con marca, puerto, dirección y sector | **No hecho** |
| 4 y 5 | Hablar con la balanza: leer firma y formato de etiqueta, mandar el PLU 999 y releerlo | Hecho **solo como pestaña de prueba en modo dev** (DEV — SANDBOX → Systel). El puerto, la dirección y el sector se eligen en la pestaña. En producción esa pestaña no existe |
| 6 | Mandar todo el catálogo, con la lista de nombres que quedan repetidos para que los jefes confirmen | **No hecho** |

Archivos principales:

- `apps/desktop/electron/hardware/scaleDriver.ts` — lo mínimo que tiene que saber hacer una balanza: leer firma, leer PLU, escribir PLU.
- `apps/desktop/electron/hardware/systel/` — `frame.ts` (mensajes), `systelName.ts` (nombres), `systelDriver.ts` (puerto serie), `__mocks__/mockSystel.ts` (simulador).
- `apps/desktop/electron/ipc/systelTool.handler.ts` + `src/components/SystelTestPanel.tsx` — la pestaña de prueba (solo dev). Deja registro en `userData/dev/systel.log`.
- `packages/shared/src/systelBarcode.ts` y `readScaleTicket` en `apps/desktop/src/lib/barcodeItem.ts` — lectura del ticket en la caja.

## Cómo se configura

**Hoy (prueba):** en la pestaña Systel del modo dev se eligen el puerto, la dirección (20) y el sector (2).

**Plan (etapa 3):** un archivo en la carpeta de datos de **esa** PC, al lado de la base. No va a SQLite, ni a Firestore, ni tiene pantalla:

```json
{ "brand": "systel", "port": "COM12", "address": 20, "sector": "02" }
```

En `userData/scale.json` (en dev, `userData/dev/scale.json`). Si no está, o dice `kretz`, todo sigue como hoy con la Kretz. Nada de puerto ni dirección escrito en el código.

## Qué se decidió

- **Alcance chico** (29/11): mandar PLUs y cobrar el ticket. Nada de función 8, detección automática, tabla de balanzas, respaldos ni borrar los PLUs que sobran.
- **Solo F61** para escribir, y solo si la firma dice protocolo `0060` y precios sin decimales (`D0`). Si un precio no entra en 6 cifras, no se manda y se avisa.
- **Siempre releer con F62** después de cada alta y comparar campo por campo.
- **Tipo de EAN `0` y formato `20PPPPIIIIII`** en cada PLU, que es lo que dio bien el 28/11, hasta ver la etiqueta con el 23.
- **Número de PLU = código de PLU** (lo recomienda Systel).
- **La Kretz no se toca**: ni comportamiento ni lugar en el código.
- **Pedidos y celu quedan afuera**: siguen leyendo solo tickets Kretz (20).
- Nada de la Systel va a Firestore.

## La prueba que falta y qué decide

1. En la balanza, con el pesable ya en 23 (desde el programa oficial), imprimir una etiqueta del **PLU 999** (por ejemplo, medio kilo).
2. **Sacarle una foto** al código y a los 13 números de abajo.
3. Mirar cómo empieza:
   - **23** → la balanza usa su formato general. Se puede seguir con la etapa 3 y después con el catálogo.
   - **20** → el formato que va dentro del PLU gana. Hay que cambiar el alta: tipo de EAN `1` y `23PPPPIIIIII` o `21PPPPIIIIII` según se venda por peso o por unidad. Se para ahí hasta ver otra etiqueta.
4. Revisar que las últimas 6 cifras antes del control sean el total en pesos (`007500` para $7.500).
5. Escanearla en la **caja del modo dev**. **No** en la app instalada: si empieza con 20, la toma como Kretz y el precio sale mal.

Con la pestaña de prueba, además: «Leer balanza» tiene que decir 0060 y 0 decimales, y «Mandar y releer» tiene que decir que quedó igual. Traer el registro (botón «Copiar» o el archivo `systel.log`).

Opcional: una etiqueta de un producto por unidad (tiene que empezar con 21) y un ticket de suma (22).

## Dudas abiertas

- Si con el pesable en 23 la etiqueta sale con 23 o con 20 (la prueba de arriba).
- El PDF no menciona el byte de control (XOR) para F61. La app lo manda igual, como en todos los mensajes. Confirmar que la balanza contesta ACK.
- Qué letras acepta la balanza en el nombre. La app manda solo A-Z, números, espacio y `. , - /`. El resto pasa a espacio.
- La lectura de PLU (F62) se pide con 4 cifras, como dice el PDF V6.0. El ejemplo de 6 cifras del documento de protocolo es de otra versión.

## Prohibido

- Mandar la función 4, la 8 o cualquier cambio de configuración desde la app.
- Escribir puerto, dirección, sector o marca en el código.
- Usar «Detectar balanza automáticamente» con la Systel enchufada: manda mensajes de Kretz a todos los puertos.
- Correr `pnpm dev` en una PC del local si esa base es la de producción. El modo dev usa su propia base (`userData/dev`), que es lo correcto.
- Tocar el botón verde de la pantalla «Equipos» de Qendra: borra todo.
- Tener abiertos a la vez Qendra, la app instalada y la prueba: el puerto lo usa uno solo.

## Deuda vista en el camino

- `pnpm -C apps/desktop typecheck` ya tenía errores antes de Systel (`bags.ts`, `BagsPanel.tsx`, `CashierScreen.tsx` línea ~1504 y algunos tests). `build:main` compila bien.
- En una copia nueva del repo, `pnpm install` puede no bajar Electron («Electron failed to install correctly»). Se arregla borrando `node_modules` y reinstalando.
