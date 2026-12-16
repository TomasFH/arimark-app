# Configurar las balanzas desde la app

> **Importante.** Acá está todo lo que se sabe para que la app configure las balanzas sola. El desarrollador quiere revisarlo antes de la 1.0, aunque no entre en la app hasta después.

Anotado el 2026-12-16. Objetivo del desarrollador: **enchufar una balanza a la PC y que la app la deje lista sola**, con un clic: productos (PLU) y también formato del ticket, código de barras, talón, código de suma, etc. Así no hace falta configurar a mano cada balanza ni usar iTegra (Kretz) o Qendra (Systel), que dan problemas.

Esto reemplaza la decisión vieja de `docs/SYSTEL_ESTADO.md` («la app no cambia la configuración de la balanza»): era para ir por partes, no un límite.

## Dónde estamos

| | Productos (PLU) | Configuración del ticket | Manual |
|---|---|---|---|
| Systel Cuora Max | Hecho | Se sabe leer la configuración (función 39) y cambiar el formato del código (función 8, probada el 8/12 desde el programa de prueba, no desde la app) | Completo en `docs/hardware/systel/` |
| Kretz Report NX | Hecho (`2005`, `3005`, `5005`) | Nada programado; todos los comandos ya identificados (abajo) | Texto completo en `docs/hardware/kretz/` |

## Kretz: tenemos el manual R30 (16/12)

«Multiprotocolo para la comunicación con balanzas REPORT NX», versión **R30 – junio 2023**, 40 páginas. Es el mismo documento que se usó en junio para los PLU (lo cita `SESION_CAMPO_2026-06-15_KRETZ_PLU.md`) y que después no estaba en ningún lado.

- **PDF original en `docs/hardware/kretz/Kretz R30 Multiprotocolo REPORT NX (junio 2023).pdf`** (lo bajó el desarrollador el 16/12). Para las tablas, mirar este.
- **Texto completo en `docs/hardware/kretz/KRETZ_R30_MULTIPROTOCOLO_REPORT_NX.txt`**, sacado de la página de pdfcoffee.com. Sirve para buscar rápido; las tablas quedan aplanadas. En esta PC Claude no puede ver las páginas del PDF (falta poppler): lee el texto.
- En internet no hay ningún proyecto abierto que hable con la Kretz o la Systel (búsqueda del 16/12). Con los dos manuales no hace falta.

### Historia, para no repetirla

- **Junio 2026:** con este manual se programaron el test de enlace (`0002`), leer PLU (`5005`), cargar PLU (`2005`, 135 bytes, igual que iTegra) y borrar (`3005`). Se intentó escuchar con un monitor de puerto serie lo que manda iTegra: no se vio nada porque **la balanza no habla sola, solo contesta cuando le preguntan**. Con el manual, escuchar ya no hace falta.
- **8/12:** se borraron los PLU desde iTegra y la app no podía volver a cargarlos («Registro inexistente», código `20`). La app manda departamento `001` y familia `000`, y la balanza no los tenía. iTegra no deja crear la familia 0. Se resolvió en iTegra tildando todos los departamentos. Detalle en `docs/privado/KRETZ_CODIGO_DE_BARRAS_EN_TALON.md`.
- **Configuración de hoy (8/12):** código 2-3-7 con inicio `20`, código de suma `999`, ticket con talón y un código por producto, largo de etiqueta 44, papel continuo. Después de transmitir desde iTegra hay que corregir a mano en la balanza (el papel vuelve a «Etiqueta»). Paso a paso en el mismo doc privado y en `docs/privado/kretz-itegra/`.

### Cómo se arman los comandos

Trama: `STX` + `C` (familia Report NX) + número de equipo (2 cifras, el nuestro `01`) + comando (4 cifras) + datos + control (2) + `ETX`. Ya programado en `electron/hardware/kretz/r30Protocol.ts`.

Grupos: 0000–1499 configurar; 1500–1999 leer configuración; 2000–2999 alta o modificación; 3000–3999 baja de uno; 4000–4999 baja de todos; 5000–5999 lectura. En los grupos 2 a 5, las dos últimas cifras son la tabla: `2005` = alta en la tabla 05 (PLU).

Tablas: 01 entidades, 02 largo de campos, 03 departamentos, 04 familias, 05 PLU, 06 recetas, 07 vendedores, 08 y 09 totales, 10 objetos de impresión, 11 formato de papel, 12 texto fijo, 13 teclas directas, 14 código de barras, 15 empresas, 17 rangos horarios, 18 y 19 publicidad, 20 y 21 tablas nutricionales, 24 imágenes, 26 monedas.

### Lo que hacemos en iTegra, con su comando (verificado en el manual)

| Qué | Comando | Datos |
|---|---|---|
| Formato del código e inicio | `1070` | inicio pesable (2) + peso `1` o importe `0` (1) + inicio no pesable (2) + unidades `1` o importe `0` (1) + formato (1): `1`=2-5-5, `2`=2-4-6, `3`=1-5-6, `4`=2-6-4, **`5`=2-3-7**, `6`=1-4-7 |
| Código por producto en el ticket de suma | `1080` | `1` sí, `0` no |
| Código (clave) de suma | `1090` | 5 cifras, 0 a 99999 |
| Datos del impresor | `1050` | nivel de impresión 1–5 (1) + largo de etiqueta en décimas de mm, 29,0 a 120,0 (4) + papel continuo `1` o etiqueta `N` (1) + talón `1`/`0` (1) + copia del ticket `1`/`0` (1). **Si la balanza tiene detección automática de papel, ignora el largo y el papel continuo** |
| Impresor prendido | `1055` | `1` / `0` |
| Detección automática de papel | `1056` | `1` / `0` |
| Departamento | `2003` (alta), `5003` (leer) | código (3) + nombre (16) |
| Familia | `2004` (alta), `5004` (leer) | departamento (3) + familia (3) + nombre (16). **Por acá se puede crear la familia `000`**, que iTegra no deja |
| Datos del comercio (encabezado) | `2015` | código (2) + nombre (34) + dirección (46) + logo (4) + unidad de peso (2) + moneda (2) |
| Comercio que se usa | `1020` | código (2) |
| Texto fijo (etiquetas, pantallas) | `2012` | código (4) + texto (32) |
| Fecha y hora | `1040` | `DDMMAAHHmmSS` + día de la semana (1 domingo a 7 sábado) |
| Diseño de código dígito a dígito | `2014` | Avanzado: 12 datos para pesables, 12 para no pesables y 12 para la suma. No hace falta si alcanza con `1070` |
| Diseño de etiqueta | `2010`, `2011` | Objetos de impresión y formato de papel. Avanzado |
| Leer datos de la balanza | `1500` | modelo (código SAP) y versión de firmware |
| Estado de la impresora | `1550` | temperatura, si hay papel, cabezal abierto, tickets y metros impresos |
| Borrar los PLU que sobran | `3005` (ya en la app) | `4005` borra **todos** |

### El texto de arriba del ticket (pedido del desarrollador, 16/12)

En la Kretz se puede cambiar lo que sale arriba del ticket. Lo más probable es que sea el comercio (`2015`): nombre de 34 letras y dirección de 46, más el número de logo. Hay que mandarlo y después elegir ese comercio con `1020`. Otros textos que se pueden cambiar:
- `2018`, mensaje publicitario: hasta 100 letras (el manual da de ejemplo «Gracias por su compra»), con efecto, imagen y sonido. `2019` lo asigna a un horario (`2017`).
- `2012`, texto fijo de 32 letras, que usan las etiquetas y las pantallas.
- `2006`, texto libre (receta): renglones de 50 letras.
- `2011`, diseño de papel: en un ticket, el largo indica el alto del encabezado. Los diseños 1 a 20 son de fábrica: no tocarlos.

En la prueba, confirmar cuál de estos es el texto de arriba: cambiar el comercio e imprimir un ticket. En la Systel no se sabe todavía: buscarlo en su manual (el encabezado de fábrica «NOMBRE COMERCIO» aparece al leer la configuración con la función 39).

### Ojo, antes de probar

- **No hay comando para leer cómo está configurado** el código de barras ni el impresor: solo para cambiarlo. Antes de tocar nada, sacar foto de iTegra (Configurar equipos, Parámetros por equipo, Código de barras) y de la configuración en la balanza.
- **iTegra numera distinto:** en iTegra el 2-3-7 es la «opción 6», y en el manual es el `5` del comando `1070`. Confirmar con un ticket de prueba.
- **Sin confirmar:** si la «clave de suma» del `1090` es el código de suma `999` de iTegra (habría que mandar `00999`), y qué nivel de impresión tiene hoy la balanza (no se puede leer: probar con el que tenga).
- **Nunca sin confirmación explícita del desarrollador:** los `4xxx` (borran tablas enteras), `1002` (restaura el modelo de datos) y `1003` (formatea).

### Receta tentativa «dejar la Kretz lista» (a confirmar en la prueba)

1. `0002`: hay conexión. `1500`: qué modelo y firmware es.
2. `2003` departamento `001` y `2004` familia `001`+`000`, si `5003`/`5004` dicen que no existen.
3. `1070` con `20` `0` `20` `0` `5`: inicio 20 para todo, importe y no peso, formato 2-3-7.
4. `1080` = `1` (un código por producto en el ticket de suma) y `1090` = `00999`.
5. `1050` con largo `0440`, papel continuo `1`, talón `1`, sin copia.
6. `1040` con la fecha y hora de la PC.
7. Cargar el catálogo como hoy (`2005`) e imprimir un ticket de prueba para escanearlo en la caja.

## Cómo se probaría

1. Revisar en el manual de la Systel qué más se configura (encabezado, textos), como se hizo con la Kretz.
2. Una sesión con la balanza enchufada a la PC del local (por TeamViewer o en persona). Primero solo comandos de lectura (`1500`, `1550`, `5001` de cada tabla, `5003`, `5004`). Después, de a uno, los de configuración con los valores que ya usamos (los de `docs/privado/KRETZ_CODIGO_DE_BARRAS_EN_TALON.md`), imprimiendo un ticket de prueba después de cada cambio. Antes de tocar nada, foto de la configuración actual.
3. Recién con eso, un botón «Dejar la balanza lista» que haga todo junto.

