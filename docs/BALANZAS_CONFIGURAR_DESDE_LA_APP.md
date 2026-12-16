# Configurar las balanzas desde la app (después de la 1.0)

Anotado el 2026-12-16. Objetivo del desarrollador: **enchufar una balanza a la PC y que la app la deje lista sola**, con un clic: productos (PLU) y también formato del ticket, código de barras, talón, código de suma, etc. Así no hace falta configurar a mano cada balanza ni usar iTegra (Kretz) o Qendra (Systel), que dan problemas.

Esto reemplaza la decisión vieja de `docs/SYSTEL_ESTADO.md` («la app no cambia la configuración de la balanza»): era para ir por partes, no un límite.

## Dónde estamos

| | Productos (PLU) | Configuración del ticket | Manual |
|---|---|---|---|
| Systel Cuora Max | Hecho | Se sabe leer la configuración (función 39) y cambiar el formato del código (función 8, probada el 8/12 desde el programa de prueba, no desde la app) | Completo en `docs/hardware/systel/` |
| Kretz Report NX | Hecho (`2005`, `3005`, `5005`) | Nada todavía | Encontrado en internet el 16/12 (ver abajo); falta bajarlo entero |

## Kretz: el manual R30 está publicado

«Multiprotocolo para la comunicación con balanzas REPORT NX», versión **R30 – junio 2023**. Está en pdfcoffee.com y en Scribd. El 16/12 se leyó el índice entero; el detalle de cada comando solo en parte (hasta el 1024 textual, el resto resumido). **Antes de codear, bajar el PDF completo y guardarlo en `docs/hardware/kretz/`.**

**Cómo se numeran los comandos:** 0000–1499 configurar; 1500–1999 leer configuración; 2000–2999 alta o modificación; 3000–3999 baja de uno; 4000–4999 baja de todos; 5000–5999 lectura. En los grupos 2 a 5, los dos últimos números son la tabla: `2005` = alta de la tabla 05 (PLU).

**Tablas:** 01 entidades, 02 largo de campos, 03 departamentos, 04 familias, 05 PLU, 06 recetas, 07 vendedores, 08 y 09 totales, 10 objetos de impresión, 11 formato de papel, 12 texto fijo, 13 teclas directas, 14 código de barras, 15 empresas, 17 rangos horarios, 18 y 19 publicidad, 20 y 21 tablas nutricionales, 24 imágenes, 26 monedas.

**Lo que hoy se hace en iTegra o a mano en la balanza, y el comando que parece corresponder** (los datos de cada uno están sin verificar: confirmarlos con el PDF):

| Qué | Hoy | Comando |
|---|---|---|
| Formato del código 2-3-7 e inicio `20` | iTegra → Código de barras | `1070` (seteo de código de barra); `2014` (diseño dígito a dígito) |
| Código de suma `999` | iTegra → Configurar equipos | `1090` (clave de suma); `1080` (código individual en el ticket de suma) |
| Talón, largo de etiqueta 44, papel continuo | iTegra → Parámetros por equipo, y a mano en la balanza (el papel vuelve a «Etiqueta» al transmitir) | `1050` (datos del impresor); `1055` (impresor); `1056` (autodetección de papel) |
| Departamento `001` y familia `000` que necesita cada PLU | De fábrica; iTegra no deja crear la familia 0 | `2003` y `2004` (alta), `5003` y `5004` (lectura) |
| Encabezado y textos del ticket | iTegra | `2015` (empresa), `1020` (empresa activa), `2012` (texto fijo) |
| Fecha y hora | A mano | `1040` |
| Diseño de la etiqueta | iTegra | `2010` (objeto de diseño), `2011` (diseño de papel) |
| Borrar los PLU que sobran | No se hace (pedido en `POST_1.0.md`) | `3005` (ya existe en la app); `4005` borra todos |

**Cuidado:** los `4xxx` borran tablas enteras, y `1002`/`1003` restauran o formatean la balanza. Nunca usarlos sin confirmación explícita del desarrollador.

## Cómo se probaría

1. Bajar el PDF completo de la Kretz y revisar en el de la Systel qué más se configura (encabezado, textos).
2. Una sesión con la balanza enchufada a la PC del local (por TeamViewer o en persona). Primero solo comandos de lectura (`1500`, `1550`, `5001` de cada tabla, `5003`, `5004`). Después, de a uno, los de configuración con los valores que ya usamos (los de `docs/privado/KRETZ_CODIGO_DE_BARRAS_EN_TALON.md`), imprimiendo un ticket de prueba después de cada cambio. Antes de tocar nada, foto de la configuración actual.
3. Recién con eso, un botón «Dejar la balanza lista» que haga todo junto.

En internet no se encontró ningún proyecto abierto que hable con la Kretz o la Systel (búsqueda del 16/12).
