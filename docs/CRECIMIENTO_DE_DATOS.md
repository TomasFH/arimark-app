# Cómo crece la información (revisado el 2026-12-27)

Pedido del desarrollador: ver si con los meses la nube gratis (Spark) o la PC se quedan chicas, y si conviene resumir lo viejo. **Es diagnóstico: no se cambió nada y no hay nada decidido.**

## Conclusión

- **PC:** aguanta años. Unos 73 MB por año con 200 ventas por día (simulado).
- **Lecturas y escrituras por día:** bien resueltas. A vigilar: unas 5 lecturas por cliente con fiado en cada ingreso (`customerDebtSync.ts`, `debtBalanceLive.ts`); con unos 500 clientes sería la mitad del cupo. Al 27/12 hay 19.
- **Espacio en la nube (1 GiB, contando índices):** es lo que puede llenarse. **Estimado** entre 8 y 18 meses con los dos locales a pleno (200 a 350 ventas por día; 350 es el techo de `PLAN.md`, no una medición). Falta mirar el uso real en la consola de Firebase.
- Envíos, visitas, gastos, vales y pedidos juntos: unos 0,15 GiB por año. Resumirlos casi no ahorra.

## Lo que pesa (comprobado en el código)

1. **Índices de `sales`.** Cada venta es un documento de unos 1,2 KB, pero Firestore indexa solo todos los campos y suma 7 a 9 KB (calculado con la fórmula oficial). `firebase/firestore.indexes.json` tiene `fieldOverrides: []`. Propuesta: sacar los índices que no se usan. Hay que conservar los de las consultas: `shiftId` y también `importedAt` (la bandeja del celu usa el mismo nombre de colección). No borra datos ni cambia la app.
2. **Versiones viejas del catálogo.** El código quiere dejar las últimas 10 (`catalogPublish.ts`, `MAX_CATALOG_REVISIONS`), pero las reglas prohíben borrar en `revisions`, así que se acumulan. Además, cada publicación vuelve a bajar todas. Propuesta: permitir borrar solo ahí y leer solo las que sobran.
3. **Copia diaria de la base: hecha el 27/12** (rama `claude/tercera-vuelta-rediseno`). Al abrir la app, si hoy no hay, y al cerrar cada turno. Quedan 10. Está en el mismo disco: no cubre que se rompa el disco. Tope: 13 copias de la base (10 diarias y 3 de actualizaciones). Con 73 MB por año, cerca de 1 GB al cumplir un año y 5 GB a los cinco.
4. **Documento del catálogo (tope 1 MiB):** hoy unos 0,2 MB con 160 productos; el tope llegaría cerca de los 290.
5. **Conteos de stock:** ~~están solo en la PC~~ desde el 27/12 suben al finalizarse (rama `claude/tercera-vuelta-rediseno`). Un documento por conteo; los renglones van como texto para no crear un índice por producto.

## Si algún día hay que recortar

- **Ventas una por una:** 2 años como mínimo en la nube; después queda la ficha del turno, que ya guarda los totales, y el detalle en la PC del local.
- **Pedidos cerrados sin seña:** 1 año.
- **Envíos, visitas, gastos y vales:** siempre, pesan poco.
- **Nunca borrar:** movimientos de fiados y proveedores, sus cortes de saldo, fichas de turno, correcciones, sueldos e historial de precios.
- **Riesgos:** un movimiento de deuda borrado que otra PC vuelve a subir se cuenta dos veces (`debtCheckpoint.ts`); una PC con versión vieja puede volver a crear lo borrado; los turnos viejos sin ficha completa se recalculan con las ventas.

## Charlado con el desarrollador (2026-12-27)

- Quiere poder revisar lo viejo con todo el detalle, incluso de años atrás (por ejemplo, un problema entre empleados). **No se borra ni se resume nada mientras alcance el lugar.**
- Propuso que la app sepa cuánto lugar queda y, al llegar al 70 %, empiece a resumir lo más viejo. La app no puede preguntarle a la nube cuánto hay ocupado con lo que usa hoy (la conexión de la app no da ese dato; haría falta otro servicio de Google con credenciales de administrador). No quiere tener que acordarse de mirarlo.
- **Aviso por mail (buscado el 2026-12-27, sin probar):** Google Cloud Monitoring tiene la medida `firestore.googleapis.com/storage/data_and_index_storage_bytes` (datos más índices) y permite un aviso por mail al pasar un tope. No cobra por los avisos hasta, como pronto, el 1/9/2027 (USD 0,35 por mes cada uno). **La documentación no dice si se puede en un proyecto Spark sin facturación:** hay que probarlo en la consola. No activar la facturación por esto. Firebase no documenta que avise solo.
- Al pasarse del cupo gratis, Firebase corta el uso de ese producto. No aclara qué pasa con lo guardado.
- Se sigue hablando después.

## Cómo volver a una copia (solo el desarrollador, por TeamViewer)

1. Cerrar la app en esa PC.
2. En `%APPDATA%/@carniceria/desktop`, guardar aparte `app.sqlite`, `app.sqlite-wal` y `app.sqlite-shm` (mover, no borrar).
3. Copiar `backups/daily-AAAA-MM-DD.sqlite` a esa carpeta con el nombre `app.sqlite`.
4. Abrir la app con internet. Lo cargado después de esa copia no está en la PC: comparar con la nube antes de volver a cargar nada, porque una venta que ya subió se duplicaría.

## Orden propuesto

1. Mirar el espacio usado en la consola de Firebase (el desarrollador), ahora y cada 3 meses. Actuar si pasa de 500 MB.
2. ~~Copia diaria de la base~~ (hecha).
3. Índices de `sales` y versiones del catálogo, juntos (Opus). Hay que publicar índices y reglas.
