# Plan — Systel en la app real: carga masiva del catálogo (8/12/2026)

**Estado:** etapas A a E hechas el 8/12 en la rama `systel-catalogo` (sale de la 0.7.7), con tests. Falta F (instalador) y la prueba en el local (sección 5).

Qué se quiere: que la Systel se cargue **igual que la Kretz**, con el mismo botón, mandando todo el catálogo del local de una vez, y que la caja, los vales y los pedidos de la app real cobren sus etiquetas. Todo con un instalador nuevo.

Leer antes: [SYSTEL_ESTADO.md](./SYSTEL_ESTADO.md) (qué está probado en campo), [SYSTEL_PREPARAR_BALANZA.md](./SYSTEL_PREPARAR_BALANZA.md) (dejar una Systel nueva en 23) y `AGENTS.md`.

---

## 1. Cómo se usan las balanzas (no volver a preguntarlo)

- Las balanzas **no están conectadas a la PC** mientras se vende. Están lejos y no tienen Wi-Fi.
- Se enchufan con **un solo cable USB**, **de a una**, **solo para cargarles el catálogo**. Al terminar se desenchufan y vuelven a su lugar.
- **Nunca hay dos balanzas enchufadas a la vez.** Hacerlo es un error de uso.
- La caja cobra **leyendo la etiqueta impresa** con el lector de códigos de barras, no hablando con la balanza.

Consecuencia para el diseño: la PC **no** tiene una balanza «suya» ni una configuración fija de marca o puerto. **La marca se averigua en el momento de cargar**, preguntándole a la balanza que esté enchufada.

## 2. Lo que ya está decidido

- **Un solo catálogo y una sola numeración de PLU para todas las balanzas.** El asado tiene el mismo número en la Kretz y en la Systel. El número de PLU del catálogo es el número de PLU en la balanza **y** el código que va a la etiqueta. Hoy el catálogo va del 1 al 999 (`PLU_MAX`), y entra en las dos marcas.
- **Precio por local**, como la Kretz: se manda el precio vigente del local elegido.
- **Se pisa, no se borra.** Igual que la Kretz: alta o modificación de cada PLU del catálogo. Los PLUs de la balanza que no están en el catálogo quedan como están.
- **La app no cambia la configuración de la balanza.** El 23/21 lo deja puesto el desarrollador una vez por balanza, con [SYSTEL_PREPARAR_BALANZA.md](./SYSTEL_PREPARAR_BALANZA.md).
- **Siempre se relee cada PLU** (F62) después de mandarlo y se compara campo por campo. El 8/12 se vio que la balanza acepta un PLU mal armado sin avisar: la relectura es el único control.
- **Dirección 20 y sector 2 (CARNICERIA)** para todas las Systel: van en `apps/desktop/config/business.json` (y su ejemplo, `business.example.json`, validado con zod en `businessConfig.ts`), no en el código. Si una Systel no contesta en 20, se prueba con 0.
- **Nada nuevo va a Firestore.**
- **La Kretz no cambia de comportamiento.**

## 3. Respuestas del 8/12

| Pregunta | Respuesta |
|---|---|
| ¿Balanzas conectadas a la PC? | No. Ver sección 1 |
| Productos con precio $0 (se escribe el importe a mano) | En la Kretz anda. **En la Systel hay que probarlo** (etapa F, paso 6). Mientras tanto se mandan en 0 como en la Kretz |
| PLUs de prueba en la Systel | El **999** en el catálogo real es «Otros» (precio a mano): la carga lo pisa. El **997 «PRUEBA UNIDAD»** no está en el catálogo y quedaría: **borrarlo antes de la primera carga real** (recordárselo al desarrollador) |
| Lugares que leen etiquetas | Caja y vales: ya leen Systel en `systel-prueba`. **Pedidos (PC): falta**, entra en este plan (etapa D). Celu: queda para después de la 1.0 |
| Quién deja la balanza en 23 | El desarrollador, una vez por balanza, con la guía |

## 4. Etapas

Cada etapa cierra con `pnpm -C apps/desktop build:main` y `pnpm test` en verde, y su commit. Se puede parar entre etapas. Modelo: **Opus** para A, B y C; **Sonnet** alcanza para D, E y F.

### A. Traer lo de Systel a la versión actual — HECHA (8/12)

`systel-prueba` sale de la 0.7.1; `rediseno-informacion` ya va por la 0.7.7 (53 commits más).

- Rama nueva desde `rediseno-informacion` (por ejemplo `systel-catalogo`) y merge de `systel-prueba`, sin `--force`.
- Archivos que tocaron las dos y pueden chocar: `channels.ts`, `ipc/index.ts`, `preload.ts`, `DevToolsPanel.tsx`, `CashierScreen.tsx`, `hw-api.ts`, `packages/shared/src/index.ts` y el test de `HistoryScreen.expenses`.
- **Listo cuando:** compila, tests verdes, la caja sigue leyendo Kretz (20) y Systel (23/21), y la pestaña Systel del modo dev funciona igual.

### B. Al cargar, saber qué balanza está enchufada — HECHA (8/12)

Cómo quedó: `SCALE_DETECT` en `scaleSync.handler.ts`. Busca la Systel en todos los COM con F2 (1,5 s por intento) y revisa F2 y F39 antes de devolver. Mientras habla con la Systel, el manager de la Kretz suelta el COM, frena la reconexión y el sondeo por enchufe (`withPortsReleased`), y al terminar toma como conocido el COM de la Systel para no sondearlo como enchufe nuevo. Ojo: si no hay Kretz, la búsqueda de la Kretz (que corre primero, como siempre) le manda el mensaje R30 también al COM de la Systel; no sabemos qué hace la Systel con eso (lo esperable es que lo ignore). Hay que mirarlo en la prueba: después de cargar, la balanza tiene que seguir igual.

Reemplaza la vieja etapa 3 (`scale.json`): no hace falta configuración por PC.

- Al tocar «Cargar catálogo en la balanza», la app busca la balanza enchufada:
  1. Primero pregunta como Kretz, igual que hoy.
  2. Si ninguna Kretz contesta, pregunta como Systel, **solo lectura**: firma (F2) en la dirección de `business.json` y, si no contesta, en la 0.
  3. Si nadie contesta: «No hay ninguna balanza conectada», como hoy.
- **Si es una Systel, antes de mandar nada, controla:**
  - que la firma diga protocolo **0060** y **0 decimales**;
  - que la configuración (F39) diga **`E_P=23…`** y **`E_U=21…`**.
  Si la balanza todavía imprime **20** (de fábrica), **no carga**: sus etiquetas serían confundidas con las de una Kretz y la caja cobraría mal. El mensaje dice que primero hay que prepararla con la guía. Este control es **solo para la Systel**: en la Kretz el 20 es lo correcto.
- La búsqueda automática de la Kretz que corre al enchufar algo no tiene que quedarse con el puerto de la Systel durante la carga.
- **Listo cuando:** con el simulador, la carga reconoce Kretz, Systel lista, Systel en 20 (no carga y explica) y nada enchufado.

### C. Carga masiva del catálogo a la Systel — HECHA (8/12)

Cómo quedó: `SYSTEL_SYNC_CATALOG`. Vuelve a buscar la Systel (primero en el COM de la búsqueda anterior), revisa F2 y F39 otra vez y manda todo con el puerto abierto una sola vez. Si tres PLUs seguidos no tienen respuesta, corta y dice cuántos quedaron sin mandar. El detalle byte a byte queda en `systel-carga.log`, en la carpeta de datos de la app (se pisa en cada búsqueda o carga). Calculado: unos 200 a 250 ms por PLU, cerca de un minuto para 300 productos.

Lo mismo que `kretzSync.handler.ts`, para la Systel.

- Mismo permiso que la Kretz: la cajera solo su local, el admin cualquiera.
- Lee el catálogo del local con la **misma consulta** que la Kretz: sacarla a un módulo compartido en vez de copiarla.
- Por cada producto: nombre a 18 (mayúsculas, sin tildes, ñ→N), precio en pesos enteros, P o U según se venda por kilo o por unidad, sector de `business.json`. F61 y después F62.
- **Abre el puerto una vez para toda la carga**, no una vez por producto.
- Resultado por producto: bien / no quedó igual (con qué campo) / falló (con el error de la balanza) / omitido (sin precio, o arriba de $999.999).
- Progreso en vivo, como la Kretz.
- Test del handler: payload válido, payload malformado, sin balanza, firma distinta, formato en 20, precio fuera de rango, un PLU que no relee igual.
- **Listo cuando:** con el simulador, una carga de 300 productos da el resumen correcto.

### D. Pedidos leen etiquetas Systel — HECHA (8/12)

- La pantalla de pedidos de la PC (cobrar un pedido escaneando, para actualizar peso y precio) pasa a usar el mismo lector de etiquetas que la caja y los vales: Kretz 20, Systel 23/21, suma 22 no.
- Revisar que no haya otro lugar de la PC que lea etiquetas. Hoy son tres: caja, vales y pedidos.
- Celu: no se toca (lee solo Kretz; queda anotado para después de la 1.0).

### E. La pantalla de carga — HECHA (8/12)

Cómo quedó: el mismo `KretzSyncModal`. Dice qué balanza encontró y en qué COM; si es Systel y hay nombres repetidos, los muestra con «Cancelar» o «Cargar igual». El resumen agrega «La balanza los guardó distinto» (con qué campo) y, si se cortó, cuántos quedaron sin mandar. Usa los mismos colores que el modal de antes; falta mirarlo en claro y en oscuro en la app.

- **El mismo botón y el mismo modal** que hoy cargan la Kretz (`KretzSyncModal`, en la lista de productos y en el panel de admin). El modal dice qué balanza encontró. No se hace una pantalla nueva.
- Si es Systel, antes de empezar: **lista de productos que quedan con el mismo nombre** al cortar a 18 letras (por ejemplo «Matambre de cerdo especial» y «Matambre de cerdo común»), con cómo se va a ver cada nombre. Los jefes confirman o vuelven a cambiar nombres.
- Al final, el resumen: cuántos quedaron bien, cuáles fallaron y por qué, cuáles se omitieron.
- Textos con «los jefes», nunca «admin». Revisar en claro y en oscuro.

### F. Instalador

- `docs/NOVEDADES.md` con el «antes / ahora».
- Subir la versión, `pnpm build:prod`, push de la rama en el mismo paso.
- La pestaña de prueba Systel sigue **solo en modo dev**.

## 5. Prueba en el local (con el instalador nuevo)

1. **Borrar el PLU 997 «PRUEBA UNIDAD»** de la Systel con el programa oficial («Borrar PLU de la Balanza»). Recordárselo al desarrollador.
2. Enchufar **solo la Systel** y tocar «Cargar catálogo en la balanza». Tiene que decir que encontró una Systel.
3. Leer el resumen: cero fallidos, revisar los omitidos.
4. En la balanza: buscar 3 o 4 productos y ver nombre y precio.
5. Imprimir y cobrar en la **caja real**: uno por kilo y uno por unidad. Escanear un código de suma (22): no se cobra.
6. Un producto a **$0**: ver si la Systel deja escribir el importe a mano y si la caja lo cobra.
7. Un vale de producto y un pedido, escaneando una etiqueta Systel.
8. Desenchufar la Systel, enchufar una **Kretz** y cargarla: tiene que andar como siempre.

## 6. Riesgos

- **Una Systel nueva o reseteada imprime 20:** la caja la cobraría como Kretz y mal. Lo frena el control de la etapa B.
- **Nombres cortados a 18 que quedan iguales:** la cajera no los distingue en la balanza. Lo cubre la lista de la etapa E.
- **Otro programa con el puerto abierto** (Qendra, el programa de prueba de Systel): la carga falla. El mensaje tiene que decir que se cierren.
- **Precio de la balanza distinto del catálogo** si alguien lo cambia a mano en la Systel: la caja cobra el importe de la etiqueta y marca la diferencia, como con la Kretz.

## 7. Fuera de este plan

- Borrar desde la app los PLUs que sobran en la balanza.
- Respaldo de lo que tiene la balanza antes de cargar.
- Cambiar el prefijo desde la app (función 8).
- Celu.
