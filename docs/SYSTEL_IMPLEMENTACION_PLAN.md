# Plan — Systel Cuora Max (alcance chico, 29/11/2026)

Equivalente a lo que ya hace Kretz: **mandar los PLUs (F61)** y **leer el ticket en la caja**.
El prefijo de la etiqueta lo cambia el operador en el programa oficial. Esta rama no lo toca.

Antes de codificar: [SYSTEL_IMPLEMENTACION_HANDOFF.md](./SYSTEL_IMPLEMENTACION_HANDOFF.md).
El protocolo de campo sigue en [SYSTEL_CUORA_MAX_PROTOCOLO.md](./SYSTEL_CUORA_MAX_PROTOCOLO.md), sección 0.

## Fuera de esta entrega

- Función 8 y cualquier escritura de configuración. Idea futura: modal de admin en [POST_1.0.md](./POST_1.0.md).
- Detección automática, tabla `scales`, migración `0065`.
- Cinco respaldos y el aviso de PLUs que sobran en la balanza.
- Celu. `parseKretzBarcode` en mobile no se toca.
- Pasar el código Kretz detrás del contrato. Kretz sigue donde está.
- Pedidos. Siguen leyendo solo el prefijo 20.

## Qué sí

- Contrato mínimo y mock. Lo implementan el mock y el driver Systel.
- Lectura mínima: F2 (tiene que decir `0060` y `D0`) y F62. F39 solo para anotar `E_P` y `E_U` en el log, sin escribir.
- F61 de 155 bytes, armado por offsets, releído con F62 y comparado campo a campo.
- Nombres de 18: mayúsculas, sin tildes, `ñ`→N. Si dos quedan iguales, se muestran y el admin confirma antes de enviar.
- Parser de la caja: `23` pesable y `21` unitario son Systel (`PPPP` + `IIIIII`, pesos enteros). `20` sigue siendo Kretz (PLU de 3 + importe de 7; en pesos enteros desde el 8/12/2026). `22` (sumas) no se cobra.

## Configuración mínima

Un archivo en la carpeta de datos de **esa** PC, al lado de la base. No es SQLite, no va a Firestore, no hay pantalla.

`userData/scale.json` (en dev, `userData/dev/scale.json`):

```json
{ "brand": "systel", "port": "COM12", "address": 20, "sector": "02" }
```

Marca, puerto y dirección alcanzan para abrir el puerto. El sector va en el mismo archivo porque F61 lo exige (en esta balanza, `02`). Si el archivo no está, o `brand` es `kretz`, la app sigue con el puerto Kretz que ya guarda. Nada de COM ni dirección en el código.

## La trama F61 y el prefijo 23

El PDF V6.0 (función 61 y la lectura 62) manda, por cada PLU:

- 1 número, «configuración EAN utilizada en el artículo»: `0` general de la balanza, `1` el formato de ese PLU, `2` sin EAN, `3` suma.
- 12 letras de formato, ejemplo del PDF `20PPPPIIIIII`.

Hay un solo campo de 12 letras. El pesable y el unitario no entran juntos en el PLU. Esos dos formatos viven en la balanza (F39: `E_P` y `E_U`), y la función 8 los cambia. Con tipo `0` el PDF llama al formato «EAN General».

La prueba del 28/11 mandó tipo `0` y `20PPPPIIIIII`, con `E_P` todavía en `20PPPPIIIIII`. El ACK y el precio ($15.000/kg, 0,500 kg → $7.500) están vistos. **Nadie imprimió una etiqueta después de pasar el prefijo pesable a 23.** No está verificado que ese PLU imprima 23.

Hasta esa etiqueta, el codec repite lo que ya dio ACK: tipo `0` y `20PPPPIIIIII` en las 12 letras. La primera etiqueta del PLU 999, ya con el 23 puesto en el programa oficial, decide:

- Si el código empieza con 23 (pesable) o 21 (unitario), el general de la balanza manda y se puede seguir al catálogo.
- Si empieza con 20, las 12 letras están ganando. El cambio es de codec, no de función 8: tipo `1` y `23PPPPIIIIII` o `21PPPPIIIIII` según el tipo de venta. Se corta ahí hasta ver la etiqueta nueva.

## Etapas, de menor a mayor costo

Cada etapa cierra con `pnpm test` verde. Se puede parar en cualquiera: lo de abajo no se empieza.

| # | Entrega | Archivos | Para qué alcanza si se corta acá |
|---|---|---|---|
| 1 | Codec F61 de 155 por offsets, parseo de F62, normalización del nombre a 18, mock y contrato mínimo (`leerFirma`, `leerPlu`, `escribirPlu`) | 6 nuevos: `frame.ts`, `frame.test.ts`, `systelName.ts`, `systelName.test.ts`, `mockSystel.ts`, `scaleDriver.ts` | La app no cambia. El codec queda probado sin puerto |
| 2 | Parser en la caja. `barcodeItem` también alimenta vales y el precio abierto; pedidos y celu no se tocan | 2 nuevos (`systelBarcode.ts` + test) y 4 tocados (`packages/shared/src/index.ts`, `barcodeItem.ts`, su test, `CashierScreen.tsx`) | Un ticket impreso con 23 o 21 se cobra. Kretz (20) igual que hoy. Sin hablarle a la Systel |
| 3 | Leer `scale.json` | 2 nuevos (`scaleConfig.ts` + test) y 1 tocado (`hardwareManager.ts`) | La PC sabe marca, puerto, dirección y sector. Sigue sin mandar tramas |
| 4 | Lectura mínima por el COM del archivo: F2 y F62, y F39 solo al log | 4 nuevos (`systelDriver.ts`, su test, `systel.handler.ts`, su test) y 4 tocados (`channels.ts`, `preload.ts`, `hw-api.ts`, `DevToolsPanel.tsx`) | Se ve `0060`, `D0` y el `E_P` real. Sin escribir PLUs |
| 5 | Un PLU (999) por F61 y comparación con F62. Después, una etiqueta escaneada en la caja | 1 tocado (el handler de la etapa 4) | El precio y el prefijo quedan vistos en una sola etiqueta. El catálogo espera ese resultado |
| 6 | Catálogo: nombres de 18, lista de repetidos con confirmación, omitir el precio que no entra en 6 dígitos, F61 y F62 por producto | 3 nuevos (`systelSync.handler.ts`, su test, `SystelSyncModal.tsx`) y 3 tocados (channels, preload, hw-api) | Equivale a cargar la Kretz. Es la etapa cara |

Cuenta si se hace todo: **6 etapas, 17 archivos nuevos y 13 toques**. Channels, preload y hw-api se editan en la 4 y otra vez en la 6. Archivos distintos: 17 nuevos y 9 que ya existen.

Cortes naturales: después de la 2 la caja ya lee Systel; después de la 5 hay un PLU de verdad y falta solo la tanda.
