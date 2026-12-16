# Systel Cuora Max — estado al 8/12/2026 (noche)

Resumen de todo lo que se sabe de la Systel hasta hoy. Es la puerta de entrada: el detalle está en los otros documentos.

| Documento | Para qué |
|---|---|
| [SYSTEL_PREPARAR_BALANZA.md](./SYSTEL_PREPARAR_BALANZA.md) | **Paso a paso** para dejar una Systel nueva imprimiendo 23 (función 8) |
| [SYSTEL_PLAN_CATALOGO.md](./SYSTEL_PLAN_CATALOGO.md) | **Plan vigente**: llevarlo a la app real con carga masiva del catálogo |
| [SYSTEL_IMPLEMENTACION_PLAN.md](./SYSTEL_IMPLEMENTACION_PLAN.md) | Plan anterior, etapas 1 a 6 (1, 2, 4 y 5 hechas) |
| [SYSTEL_IMPLEMENTACION_HANDOFF.md](./SYSTEL_IMPLEMENTACION_HANDOFF.md) | Decisiones y lo prohibido |
| [SYSTEL_CUORA_MAX_PROTOCOLO.md](./SYSTEL_CUORA_MAX_PROTOCOLO.md) | Protocolo. La sección 0 (prueba del 28/11) manda sobre el resto |
| [SYSTEL_PRUEBA_EN_EL_LOCAL.md](./SYSTEL_PRUEBA_EN_EL_LOCAL.md) | Paso a paso de la prueba con `pnpm dev` en el local |
| [hardware/systel/](./hardware/systel/) | PDF oficial V6.0 (el de esta balanza) |

## Qué se quiere

Lo mismo que ya hace la Kretz, nada más:

1. **Mandar los productos (PLUs) a la balanza** con nombre y precio.
2. **Cobrar en la caja el ticket que imprime la balanza.**

El prefijo de la etiqueta lo cambia el operador en el programa oficial de Systel. La app no cambia la configuración de la balanza. *(16/12: era para ir por partes. El objetivo a futuro es que la app configure la balanza sola: `docs/BALANZAS_CONFIGURAR_DESDE_LA_APP.md`.)*

## La balanza

- Modelo **CM30MBXUF1**, en Camarones/San Martín. Protocolo **0060** (PDF V6.0).
- USB que aparece como puerto COM (chip FTDI, el mismo que la Kretz: por el USB no se distingue la marca). 115200, 8N1.
- El 28/11 apareció como **COM12** en la PC del local. Puede cambiar.
- Responde en la **dirección 20**. Sector **2** = CARNICERIA (viene de fábrica).
- Firma: `F2000 C030000 S0060 P08000 A060 D0` → 30 kg, protocolo 0060, 8000 PLUs, **precios sin decimales** (pesos enteros, tope $999.999).
- Formatos de etiqueta: pesable **`23PPPPIIIIII`** (cambiado el 8/12, antes `20PPPPIIIIII`), unitario `21PPPPIIIIII`, suma `22AAIIIIIIII`.
- El **PLU 999** de prueba quedó cargado a propósito ($15.000/kg).

## Qué ya se probó en campo

**28/11**, con el programa oficial de prueba, sin la app:

| Prueba | Resultado |
|---|---|
| Leer firma, configuración, sectores, lista de PLUs | Funciona |
| Alta de PLU con la **función 4** | Mal: toma $15.000 como $150. **No usar** |
| Alta de PLU con la **función 61** (155 bytes) | Bien: $15.000/kg, 0,500 kg → $7.500 |
| La lista de PLUs llega en dos pedazos | Hay que juntar bytes hasta que cierre el control (XOR) |

**8/12**, en el local:

| Prueba | Resultado |
|---|---|
| Etiqueta del PLU 999 con el pesable todavía en 20 | `2009990310500` = 20 + PLU `0999` + **$31.050 en pesos** (6 cifras) + control. 2,070 kg × $15.000. Confirma el formato 2-4-6 en pesos enteros |
| Ticket de suma | `2201000310504` = 22 + 1 artículo + $31.050 + control |
| Cambio del pesable con la **función 8** desde el programa oficial, datos `P23PPPPIIIIII` | Respondió **ACK**. La función 39 después dice `E_P=23PPPPIIIIII` |
| Etiqueta del PLU 999 después del cambio | **Empieza con 23.** El formato general de la balanza gana sobre el que va dentro del PLU (tipo de EAN `0`). No hace falta cambiar cómo la app manda los productos |

| Etiqueta real `2309990016502` (PLU 999, $1.650, 0,110 kg) escaneada en la **caja del modo dev**, en la PC del local con el lector enchufado ahí | **Funciona.** Aparece «PLU 999» por $1.650 y pide asignar un producto (el catálogo de prueba de esa PC no tiene el 999). Queda como test automático |
| Alta del PLU 997 «PRUEBA UNIDAD», $1.000, **unitario**, desde la pestaña de prueba | **ACK**, quedó en la balanza |
| Relectura del 997 con F62 | La respuesta es igual a lo enviado salvo el **tipo de EAN: vuelve como byte crudo `0x00`** y no como la letra `'0'` que se mandó. La app daba «Tipo de EAN no es numérico». Arreglado: acepta las dos formas (test con los bytes reales) |
| Con el arreglo: «Mandar y releer» y «Leer PLU» del 997 | **Quedó igual a lo enviado** |
| «Leer PLU» del 999 (el cargado el 28/11 con el renglón de 153) | Nombre y precio bien, pero el formato EAN se leía corrido (`PPPPIIIIIIN…`): los 2 ceros que faltaban corrieron el final del registro. **La balanza acepta una trama corta sin avisar** |
| «Mandar y releer» del 999 desde la app (nombre «PRUEBA 999», $15.000, pesable) | **Quedó igual a lo enviado.** El 999 quedó corregido |
| «Leer PLU» del 998 | «La balanza no tiene el PLU 998» (respuesta correcta para uno que no existe) |
| Etiqueta real del 997, 1 unidad: `2109970010007` | Empieza con **21**: $1.000. La caja del modo dev la cobra |
| Código de suma (22) escaneado en la caja del modo dev | No hace nada, como se espera |
| La misma prueba por TeamViewer | No hace nada. El lector llega lento por TeamViewer (más de 50 ms entre teclas) y la caja lo toma como alguien tipeando. **No es un problema de la app**: con el lector enchufado en la PC donde corre, anda |

**Por qué importaba:** con 20, la caja confunde la etiqueta Systel con una Kretz (que usa 3 cifras de producto y 7 de importe). `2009990310500` se leería como producto 99 a $9.031.050 en vez del PLU 999 a $31.050. Con 23 no hay confusión. *(Actualizado el 8/12/2026: el importe de la Kretz pasó de centavos a pesos enteros; antes esa misma etiqueta daba $90.310,50.)*

**Para volver atrás:** función 8 con `P20PPPPIIIIII` desde el programa oficial.

La visita del 3/12 con la pestaña de prueba no tiene resultados anotados acá.

## Qué está programado (rama `systel-catalogo`)

La rama `systel-catalogo` sale de la **0.7.7** y trae todo lo de `systel-prueba`. **Todavía no está en ningún instalador.** La app instalada en los locales no sabe nada de Systel.

| Etapa | Qué hace | Estado |
|---|---|---|
| 1 | Armar y leer los mensajes de la balanza: alta de PLU (F61, 155 bytes por posiciones), lectura de PLU (F62), firma (F2). Nombres de 18 letras: mayúsculas, sin tildes, ñ→N. Simulador para tests | Hecho, con tests |
| 2 | La caja cobra la etiqueta Systel: **23** por peso y **21** por unidad (producto de 4 cifras + importe de 6 cifras en pesos). **20** sigue siendo Kretz. **22** (suma) no se cobra. Vale para la caja, los vales y el precio abierto | Hecho, con tests. **Probado el 8/12 con etiquetas reales** con 23 (por peso) y 21 (por unidad), y con el código de suma (22), en el modo dev |
| 3 | ~~`scale.json`~~ Reemplazada: la marca se averigua al cargar (plan nuevo, etapa B). Dirección y sector en `business.json` | Hecho, con tests. **Falta probar en el local** |
| 4 y 5 | Hablar con la balanza: leer firma y formato de etiqueta, mandar el PLU 999 y releerlo | Hecho **solo como pestaña de prueba en modo dev** (DEV — SANDBOX → Systel). El puerto, la dirección y el sector se eligen en la pestaña. En producción esa pestaña no existe |
| 6 | Mandar todo el catálogo desde el botón «Cargar en balanza», con la lista de nombres que quedan repetidos (plan nuevo, etapas C y E) | Hecho, con tests. **Falta probar en el local** |
| — | Pedidos (cobrar escaneando) leen 23 y 21 como la caja (plan nuevo, etapa D) | Hecho, con tests |

Archivos principales:

- `apps/desktop/electron/hardware/scaleDriver.ts` — lo mínimo que tiene que saber hacer una balanza: leer firma, leer PLU, escribir PLU.
- `apps/desktop/electron/hardware/systel/` — `frame.ts` (mensajes), `systelName.ts` (nombres), `systelDriver.ts` (puerto serie), `__mocks__/mockSystel.ts` (simulador).
- `apps/desktop/electron/ipc/systelTool.handler.ts` + `src/components/SystelTestPanel.tsx` — la pestaña de prueba (solo dev). Deja registro en `userData/dev/systel.log`.
- `apps/desktop/electron/ipc/scaleSync.handler.ts` — qué balanza está enchufada (`SCALE_DETECT`) y carga de la Systel (`SYSTEL_SYNC_CATALOG`). Deja el detalle byte a byte de la última búsqueda o carga en `userData/systel-carga.log` (se pisa cada vez).
- `apps/desktop/electron/hardware/systel/systelCatalog.ts` — del catálogo a los PLUs de la Systel, y los nombres repetidos.
- `apps/desktop/electron/ipc/scaleCatalog.ts` — la consulta del catálogo, compartida con la Kretz.
- `src/components/KretzSyncModal.tsx` — el mismo modal de siempre, ahora para las dos marcas.
- `packages/shared/src/systelBarcode.ts` y `readScaleTicket` en `apps/desktop/src/lib/barcodeItem.ts` — lectura del ticket en la caja.

## Cómo se configura

**Pestaña de prueba (solo dev):** se eligen el puerto, la dirección (20) y el sector (2).

**App real:** no hay configuración por PC. Al tocar «Cargar en balanza», la app pregunta primero como Kretz y, si no contesta ninguna, como Systel en todos los COM. Dirección y sector salen de `business.json`:

```json
"systel": { "address": 20, "sector": 2 }
```

Si el archivo no lo tiene, usa 20 y 2. Si la Systel no contesta en esa dirección, prueba con 0.

## Qué se decidió

- **Alcance chico** (29/11): mandar PLUs y cobrar el ticket. Nada de función 8, detección automática, tabla de balanzas, respaldos ni borrar los PLUs que sobran.
- **Solo F61** para escribir, y solo si la firma dice protocolo `0060` y precios sin decimales (`D0`). Si un precio no entra en 6 cifras, no se manda y se avisa.
- **Siempre releer con F62** después de cada alta y comparar campo por campo.
- **Tipo de EAN `0`** en cada PLU: la balanza usa su formato general (pesable 23, unitario 21). Confirmado el 8/12. Las 12 letras que van dentro del PLU (`20PPPPIIIIII`) no se usan con tipo `0`.
- **El prefijo lo configura una persona con el programa oficial (función 8), no la app.** Cada Systel nueva tiene que quedar con pesable 23 antes de usarla con la caja.
- **Número de PLU = código de PLU** (lo recomienda Systel).
- **La Kretz no se toca**: ni comportamiento ni lugar en el código.
- **Celu queda afuera**: sigue leyendo solo tickets Kretz (20). Pedidos de la PC ya lee Systel (etapa D del plan nuevo).
- Nada de la Systel va a Firestore.

## Lo que falta probar

En la app instalada (0.7.1) la etiqueta con 23 se ignora: no se cobra, pero tampoco se cobra mal. Para cobrarla hace falta un instalador con esta rama.

1. Un producto unitario con 2 o más unidades (el del 8/12 fue de 1).

Lo de la balanza quedó probado el 8/12: leer firma y formato, mandar por peso y por unidad, releer, y que la caja cobre 23 y 21 y no cobre 22.

Lo que sigue es la prueba de la carga del catálogo en el local: ver la sección 5 de [SYSTEL_PLAN_CATALOGO.md](./SYSTEL_PLAN_CATALOGO.md).

## Dudas abiertas

- El PDF no menciona el byte de control (XOR) para F61. La app lo manda igual, como en todos los mensajes. Confirmar que la balanza contesta ACK.
- Qué letras acepta la balanza en el nombre. La app manda solo A-Z, números, espacio y `. , - /`. El resto pasa a espacio.
- En la balanza quedaron cargados el 999 «PRUEBA 999» ($15.000, por peso) y el 997 «PRUEBA UNIDAD» ($1.000, por unidad).
- La lectura de PLU (F62) se pide con 4 cifras, como dice el PDF V6.0. El ejemplo de 6 cifras del documento de protocolo es de otra versión.

## Prohibido

- Mandar la función 4, la 8 o cualquier cambio de configuración **desde la app**. La función 8 la usa una persona desde el programa oficial.
- Escribir en este repo la clave de administrador de la balanza (aparece en la respuesta de la función 39).
- Escribir puerto, dirección, sector o marca en el código.
- Usar «Detectar balanza automáticamente» con la Systel enchufada: manda mensajes de Kretz a todos los puertos.
- Correr `pnpm dev` en una PC del local si esa base es la de producción. El modo dev usa su propia base (`userData/dev`), que es lo correcto.
- Tocar el botón verde de la pantalla «Equipos» de Qendra: borra todo.
- Tener abiertos a la vez Qendra, la app instalada y la prueba: el puerto lo usa uno solo.

## Deuda vista en el camino

- `pnpm -C apps/desktop typecheck` ya tenía errores antes de Systel (`bags.ts`, `BagsPanel.tsx`, `CashierScreen.tsx` línea ~1504 y algunos tests). `build:main` compila bien.
- En una copia nueva del repo, `pnpm install` puede no bajar Electron («Electron failed to install correctly»). Se arregla borrando `node_modules` y reinstalando.
