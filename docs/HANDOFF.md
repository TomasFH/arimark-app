# Handoff — 2026-12-12

Para seguir en Claude Code. No publica reglas ni arma instalador.

## Seguir desde acá (2026-12-13 a la noche, manda sobre todo lo demás)

Para un chat nuevo: «leé el HANDOFF y decime en qué quedamos».

- **Rama `kretz-pesos-enteros`, subida a GitHub** (subida al 13/12 a la noche). Subir seguido a esta rama, nunca a main.
- **0.8.1 armada el 14/12 a la madrugada.** Instalador: `apps/desktop/release/Arimark App Setup 0.8.1.exe`. Trae lo de la 0.8.0 más el recargo en % al cobrar (`a702009`; migración local `0084`, se aplica sola; sin reglas nuevas). El desarrollador probó el recargo una vez en la app y anduvo. `main` no se mueve hasta que se confirme instalada y probada.
- **0.8.0 armada el 13/12 a la noche, sin probar en `dev:prod` (el desarrollador la pidió así).** Instalador: `apps/desktop/release/Arimark App Setup 0.8.0.exe`. Migraciones locales nuevas `0082` (margen de la caja) y `0083` (anular pagos de sueldo), se aplican solas. Sin reglas nuevas. Trae lo de los dos puntos siguientes y el Historial compacto. Detalle en `docs/NOVEDADES.md` y `docs/CAMBIOS_POR_VERSION.md`. `main` no se mueve hasta que se confirme instalada y probada.
- **0.7.15 armada el 12/12 a la noche** e instalada en la PC de casa; el desarrollador la está pasando a Camarones. Instalador: `apps/desktop/release/Arimark App Setup 0.7.15.exe`. Migraciones locales nuevas `0080` y `0081` (se aplican solas). Reglas publicadas el 12/12. Trae: contador de billetes, Resumen con correcciones y «Sin saber el medio», «Ver cuenta» por local, saldo de deudas sin internet y subida única de movimientos. Detalle en `docs/NOVEDADES.md` y `docs/CAMBIOS_POR_VERSION.md`.
- **13/12 a la noche, para la 0.8.0 (falta probar en `dev:prod` cortando y volviendo internet):** la app vigila la conexión con lo que dice Windows, cada 3 s (`electron/licensing/connectionWatch.ts` y `connectionWatchSetup.ts`). Al cortarse, los saldos en vivo pasan a «sin confirmar» al instante (`markDebtBalanceLiveOffline`). Al volver, apaga y prende la red de la nube para que reconecte ya, y revalida la sesión sin internet. Franja amarilla «Sin internet. Lo que cargues se guarda y se sube cuando vuelva.» (`NoInternetBanner`). No detecta un router sin salida a internet: ahí sigue el límite de 4 s. Liquidación muestra «Registrado … por Nombre» (el nombre se sube a la nube con el pago, `recordedByName`; los viejos lo toman de los perfiles de la PC). Al volver, durante 30 s se le pregunta el saldo a la nube sin esperar al listener y las pantallas abiertas vuelven a leer (`reconnectedRecently`); el registro anota «Saldos confirmados por la nube».
- **13/12 a la noche, anular un pago de sueldo (para la 0.8.0, falta probar):** «Anular pago» en la tarjeta de Liquidación, con motivo obligatorio (`electron/ipc/salaryVoid.handler.ts`). Decisión del desarrollador: los jefes siempre; la cajera solo en el turno abierto en que pagó. El pago queda tachado con quién y por qué, la semana vuelve a pendiente. La plata: turno abierto en esta caja → se anula el gasto «Salario»; turno cerrado → corrección del turno (`voidExpenseInClosedShift`, misma regla que el Historial: desde la PC donde se abrió, esta semana o la anterior); pago que la PC no tiene → un jefe anula solo el registro en la nube. **Migración `0083`** (`expense_id` y campos de anulación en `salary_payments`; une los pagos viejos con su gasto; un solo pago vigente por semana). Sin reglas nuevas.
- **Vales del 13/12 en Camarones:** la cajera pagó los sueldos con Vales (lo confirmó ella), no con Liquidación. Se acepta en la semana de prueba. El «Pagado» de Mauri en la semana del 7/12 es un pago de prueba de la demo del 8/12, hecho desde otra PC dentro del turno de San Martín abierto en la PC de casa. Se anula desde Liquidación con un usuario de jefe: como el pago no está en la PC de casa, se anula el registro; el gasto de ese turno queda en la PC desde donde se cargó.
- **Propuesto, sin decidir:** pestaña Fiados en dos, «Fiados (1)» y «Cobros de fiado (1)», porque hoy cuenta los cobros como fiados.
- **Después de la 0.7.15 (para el próximo instalador):** el Historial muestra en su día los turnos que empiezan después de las 21 (antes usaba el día UTC y los escondía hasta el día siguiente).
- **Para charlar al empezar (pedido el 13/12 a la noche):**
  - El próximo instalador se llama **0.8.0**, no 0.7.16 (muchos cambios importantes).
  - El lunes el desarrollador va al local y prueba solo lo general (control de talones y poco más), no cada detalle. Lo de sin internet, mejor en la PC de casa con un turno de prueba de San Martín.
  - Por qué existía «no guardar en git» `AGENTS.md`, `PLAN.md`, etc.: esos archivos **siempre estuvieron en git** (decenas de commits). La regla se escribió el 11/12 (`3bab4db`) porque tenían cambios a medio hacer de otros chats (stock pausado, familias) y un chat no debía guardar trabajo ajeno. No era por privacidad. Lo único privado es `docs/privado/`. Subirlos el 13/12 no trae problema.
- **Lo que falta, en orden:**
  1. Probar deudas sin internet en la PC de casa (no con TeamViewer abierto): «Saldar deuda» registra el pago, «Ajustar deuda» queda bloqueado, al volver internet el aviso se va solo.
  2. Tamaño de pantalla: uno de estos días (ya no espera a enero). **Meta: la 1.0 para la primera semana de enero de 2027.**
  3. Tanda de rediseño (con propuestas antes de codear, por prioridad): Resumen (Mercadería, Gastos, Fiados), Proveedores, Entre locales y Vales; después Pagar sueldos, Cebo y «Caja cerrada»; al final Historial, Empleados, Gestión de locales, Registrar pedido y el fondo de las ventanas. Lista completa y criterios en `docs/ANTES_DE_LA_1.0.md`.
  4. Mercadería recibida: mostrar los kilos de cada media res.
  5. Balance semanal: el desarrollador tiene uno limpio de la semana del 14/12 y quiere pasarlo a la app. Va esta semana, en otra sesión: pedirle el balance al arrancar.
  6. Esconder «Clientes especiales».
  7. Stock (y probar Conteo de stock e Historial de conteos).
  - Reportes de errores a la nube: pasó a `docs/POST_1.0.md`.
  - Descuento de vales de empleados: ya existe desde la 0.7.11 (Menú → Descuentos → «Vales de empleados»; viene en 0). El 14/12 el desarrollador creía que faltaba.
- **0.7.15 instalada en Camarones (12/12).** Oso resuelto: el desarrollador ajustó la deuda a mano a **$996.053** (igual al cuaderno). Las visitas del 11 y 12/12 no se corrigieron: el stock y los costos de esos días quedan corridos, aceptado. Si el saldo vuelve a desviarse, revisar.
- **El celu no se usa:** nadie lo tiene salvo el desarrollador y no se le da soporte. No avisar sobre él ni contarlo como pendiente.
- **Dónde está la línea nueva del Resumen:** pestaña Ventas → «Efectivo y tarjeta», debajo de «Tarjeta y billetera». En la pestaña principal solo se nota en «Vendió».
- **Cómo funcionan las correcciones en el Resumen:** cada corrección guarda `money_delta_json` (cuánto movió). El Resumen suma solo las hechas después del sello de la ficha (`electron/summary/summaryCorrections.ts`), al final de `loadShifts`, después de guardar la caché. Las viejas sin el dato se rearman de la venta o el gasto (`electron/db/revisionMoneyDelta.ts`); las visitas corregidas no, y el Resumen avisa cuántas no entraron. «Cambiar forma de pago» se quitó: se anula y se carga de nuevo.
- **Pruebas viejas que siguen debidas:** 0.7.13 en Camarones (copias «Falta PLU» unidas y «Otros»), talones de la 0.7.12/0.7.14 en el local, zoom por usuaria con dos cajeras, Pedidos en claro y en oscuro.
- **Errores ya conocidos (no de estos cambios):** tipos en `bags.ts`, `BagsPanel.tsx` y dos pruebas; la prueba de Vales deja dos avisos de promesa sin manejar (la suite termina con código de error por eso).
- **PowerShell:** el desarrollador habilitó scripts (`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`); `pnpm` ya debería andar sin `.cmd`.
- **Tamaño de pantalla:** uno de estos días, antes de la 1.0. Todo decidido en `docs/TAMANO_DE_PANTALLA.md`. El «Tamaño» también va por usuaria.
- **No guardar en git:** nada de `docs/privado/`. El 13/12 el desarrollador pidió guardar el resto de los docs (`AGENTS.md`, `PLAN.md`, `POST_1.0.md`, `STOCK_DOMINIO_FUNCIONAL.md`, `FAMILIAS_PROPUESTA.md`).
- **Ramas en pausa:** usan la migración 0078 y hay que renumerarlas si se retoman.

## Estado al 2026-12-01 (manda sobre lo de abajo)

- Versión **0.7.12** (2026-12-11, rama `kretz-pesos-enteros`: control de talones con el lector, total del ticket escaneado en la caja, buscador por monto, venta olvidada con «Sin saber el medio» —forma de pago `unknown`—, «Otros» solo con importe y fuera de las Kretz, vínculos oferta → corte recuperados, colores de estado con transparencia). Instalador: `apps/desktop/release/Arimark App Setup 0.7.12.exe`. **Migraciones locales nuevas: `0078` (tickets de la venta) y `0079` (control de talones)**, se aplican solas. Sin cambios de reglas. Resumen corto en `docs/CAMBIOS_POR_VERSION.md`.
- Versión **0.7.11** (2026-12-10, rama `kretz-pesos-enteros`: descuento en vales de mercadería de empleados —desde un monto un %, por debajo otro, cargados en Menú → Descuentos—; los descuentos del local viajan con fecha y gana el cambio más nuevo, editar el horario ya no los sube; cartel de Descuentos rediseñado; grises más oscuros en modo claro). Instalador: `apps/desktop/release/Arimark App Setup 0.7.11.exe`. **Migración local nueva: `0077`** (se aplica sola; pone a los descuentos ya cargados la fecha de su último cambio anotado). Sin cambios de reglas. Las columnas del descuento de vales se llaman `butcher_vale_*` por historia, pero aplican a todos los empleados.
- Versión **0.7.10** (2026-12-09, rama `kretz-pesos-enteros`: al arrancar se da de baja la copia sin PLU de un producto repetido —mismo nombre y precio que uno con PLU, sin mercadería—; el envase del proveedor viaja entre PCs; las bajas publicadas suman las de la nube y el catálogo deja de republicarse sin cambios). Instalador: `apps/desktop/release/Arimark App Setup 0.7.10.exe`. Sin migraciones ni cambios de reglas. Instalar esta en vez de la 0.7.9 (trae todo). Las copias repetidas con otro precio quedan para que un jefe elija a mano.
- Versión **0.7.9** (2026-12-09, rama `kretz-pesos-enteros`: una PC nueva ya no pisa los precios de todos los locales con la lista de fábrica; antes de publicar un catálogo se suma el historial de precios de la nube). Instalador: `apps/desktop/release/Arimark App Setup 0.7.9.exe`. Sin migraciones ni cambios de reglas. **No instalar la 0.7.8 ni anteriores en una PC nueva, ni borrar la base de una PC:** tienen el bug (pasó el 13/11 con la PC de casa del desarrollador, cuya base se recreó ese día, y el 8/12 con la de los jefes).
- Versión **0.7.8** (2026-12-08: carga del catálogo en la Systel, etiquetas 23 y 21 en la caja, importe de la Kretz en pesos enteros). Instalador: `apps/desktop/release/Arimark App Setup 0.7.8.exe`.
- Versión **0.7.7** (2026-12-08: en el Historial de turnos, la lista del filtro «Local» ya no queda tapada por el título de cada día). Instalador: `apps/desktop/release/Arimark App Setup 0.7.7.exe`. Sin migraciones ni cambios de reglas desde la 0.7.6.
- Versión **0.7.6** (2026-12-08: Catálogo con precios en tanda, Deshacer y Rehacer, campo PLU que avisa libres y ocupados, mapa de números con ficha al costado y mover o intercambiar; las cajeras llegan desde Menú → Catálogo → «Editar precios y números»). Instalador: `apps/desktop/release/Arimark App Setup 0.7.6.exe`. Sin migraciones locales nuevas y sin cambios de reglas ni índices desde la 0.7.5. Canal nuevo del proceso principal: `APPLY_PLU_MOVES`. No se probó en `dev:prod` antes de armar el instalador: solo en modo pruebas.
- Versión **0.7.5** (2026-12-08: «Consultar turno» con pestañas; anular fiados y cobros; precio fuera de la lista marcado y guardado; «Vendió» con la seña; Resumen con calendario, mes del 1 al último día, «incompleta» y semanas viejas resueltas; «los jefes» en los textos). Instalador: `apps/desktop/release/Arimark App Setup 0.7.5.exe`. Migraciones locales nuevas desde la 0.7.4: `0075` y `0076` (se aplican solas). Sin cambios de reglas ni índices: no hubo que publicar. No se llama 1.0 todavía, por decisión del desarrollador.
- Reglas: el deploy del 2026-12-01 dijo que la nube ya tenía las de `firebase/firestore.rules` (incluye `shiftRevisions` y `providerAccountTotal`). `firebase/firestore.rules.backup-2026-12-01` son las de la 0.6.20, por si hay que volver a esa versión.
- Para correr `pnpm test:rules` en esta PC, Java necesita `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=<una carpeta temporal corta>`; sin eso el emulador se cae al arrancar.
- **Checkpoint 2026-12-08:** el desarrollador confirmó la **0.7.7** instalada en los locales y que a los jefes les gusta. `main` se adelantó hasta la 0.7.7 (mismo punto que `rediseno-informacion` con este archivo). De acá en adelante, `main` se vuelve a mover solo cuando se confirme instalada y probada una versión nueva.

## Ramas

- Rama de trabajo: `rediseno-informacion`. Remoto: `origin` → `https://github.com/TomasFH/arimark-app.git`.
- `origin/rediseno-informacion` está en `1a1f86e`. Todo lo posterior es local hasta el push de este archivo. En orden, desde `1a1f86e`:
  - `237799c` fix(fiado): leer el vencimiento como día de argentina
  - `2e0c245` fix(fiado): la fecha del cliente sale de lo que sigue impago
  - `a076cb8` fix(historial): el hasta llega hasta las 23:59 de argentina
  - `0456f70` docs(agents): las fechas se leen en hora de argentina
  - `437f4a1` chore(test): dejar la suite verde en node 26
  - `12bd81c` fix(fiado): devolver la deuda al anular un fiado sin pagos
  - `53d1ba1` fix(fiado): explicar a quién vuelve la deuda al anular
  - `7b817cc` fix(fiado): anular la seña del ticket y devolver solo lo pendiente
  - `766732b` fix(fiado): avisar el cobro posterior antes de confirmar
  - `e96a05f` docs(post): el celu copia dueDate y lo manda en null
  - `81ff9ca` feat(caja): el sobre aparte no entra en el cajón
  - `fe010ff` fix(caja): el cálculo del sobre declara el total
  - `46bd0dc` fix(caja): el cierre guarda lo que quedó en la caja
  - `45f06a7` fix(reglas): nadie pisa la plata de una ficha sellada
  - `d4b7db3` docs(plan): anotar la tanda b3 y postergar el caché del historial
  - `3d62002` chore(reglas): guardar las reglas de la 0.6.19
  - `22768e3` docs(plan): el quedó en la caja se muestra dos veces
  - más el commit de este archivo
- (Histórico, antes del checkpoint del 2026-12-08: `main` estaba en `1a1f86e`, versión 0.6.19.)
- PowerShell: no usar `&&`. Git en esta carpeta: `git -c safe.directory=E:/Users/Tomas/Desktop/Proyectos/Arimark/carniceria-app`. Nunca `git config`. Nunca `--force`.

## B1

Hecho y probado en `pnpm.cmd dev:prod`. Falta publicar reglas y, después de eso, la 0.6.20.

Incluye: fechas de Argentina, anulación de fiado (la seña del mismo ticket no bloquea; un cobro posterior sí, y el aviso sale antes de confirmar), sobre aparte (no entra en el cajón; migración `0065_sobre_aparte`), el cierre propio guarda `cashLeft` y `deliveredAmount`, y la ficha sellada no se pisa (ni el admin; `sobreAparteTotal` entra en `fichaMoneyKeys`). `cashLeft` y `deliveredAmount` quedan fuera de esa lista.

Publicar, solo cuando el desarrollador avise (entre turnos, con el login de Firebase renovado):

```powershell
pnpm exec firebase deploy --only firestore:rules
```

Desde la raíz. Publica `firebase/firestore.rules`. No usa `pnpm mobile:deploy` (ese también publica el celu).

Respaldo de las reglas que están en producción: `firebase/firestore.rules.backup-2026-11-29`, copiado de `1a1f86e`. El archivo `firebase/firestore.rules.backup-2026-11-19` es un juego viejo: no sirve para volver atrás. Para volver: copiar el respaldo del 29 sobre `firebase/firestore.rules` y correr el mismo deploy.

Después de publicar: subir `apps/desktop/package.json` a `0.6.20`, pushear `rediseno-informacion` (sin `--force`) y generar el instalador con `pnpm build:prod`. Respecto de la 0.6.19, la migración nueva es `apps/desktop/drizzle/0065_sobre_aparte.sql` (journal idx 65). La `0064` ya está en `main`.

## B2, B3, Systel, pendientes

No están codeados. Están escritos en `PLAN.md`:

- B2: fiados de los dos locales, motivo al cancelar una deuda, PC de cada alta/cobro/cancelación, corregir o anular una visita solo con el turno abierto, «No se vende» recuerda nombre, precio y forma por proveedor. El celu queda afuera. Una sola publicación de reglas al final de B2, no ahora.
- B3 (anotado 2026-11-29): corregir un turno cerrado (venta, gasto, cierre) con motivo, quién y cuándo, colección `shiftRevisions`, sin reescribir la plata sellada; «a cuenta de proveedor»; índice `employeeVales` por `storeId` + `createdAt`.
- Pulir después, sin hacerlo en la publicación: en el historial de un turno cerrado, «Quedó en la caja» sale dos veces (línea de Caja y junto a «Corregir cierre»).
- El caché de la lista del historial queda fuera de las tandas B.
- **Resuelto para 0.7.3 (2026-12-04): corregir y anular ingresos.** Turno abierto: los aportes se corrigen o anulan en «Plata en la caja» (tocar «en caja») y el Efectivo por digital en la ventana que abre «en sobre» (`ShiftInjectList`, `SobreModal`, `injectCorrection.handler.ts`). La ventana de Ingreso solo carga. Turno cerrado: «Corregir importe» junto a «Anular ingreso» en el historial; queda como corrección `void_expense` (sin cambiar reglas). Corregir anula el original y crea uno nuevo. El total del sobre en el historial ahora respeta lo anulado (`sobreAparteShown`). **Pendiente conocido:** el Resumen del admin usa la plata sellada del turno cerrado, así que no refleja correcciones posteriores (igual que con gastos anulados desde B3).
- **Hecho después de la 0.7.3 (2026-12-04), falta instalador: fiar un pedido al cobrarlo.** Resuelto así: el fiado manda `orderId` y `depositCredit` a `createSale`; una venta fiada guarda `total = ítems − seña` (la deuda sale sola como total − pago inicial en `createDebt`), el pedido queda `delivered` y se borra su borrador de cobro. Si la seña cubre todo, no deja fiar (`NOTHING_TO_FIAR`) y el botón no aparece. Lo de abajo es el pedido original.
- **Hecho 2026-12-08, falta instalador: Resumen por día, semana o mes, y «incompleta» resuelto.** Pedido urgente para mostrarle el Resumen a los jefes.
  - **Selector (calendario, opción A elegida por el desarrollador):** `src/routes/summary/SummaryPeriodPicker.tsx`: flechas a los costados, en el medio el botón que abre el calendario («Ver por» Día / Semana / Mes adentro, arranca en lo que se está viendo) y «Ir a hoy» debajo. Al pasar el mouse por un día se pinta lo que abarca (`summaryPeriodSpanOf`); los días futuros y los de antes del tope quedan con `aria-disabled` y no borran lo pintado. Sin parpadeo: casillas pegadas, el resaltado se borra solo en `onMouseLeave` del grid (mira `relatedTarget`). Teclado: flechas, PageUp/PageDown, Enter, Escape. Se usan eventos de mouse (no de puntero) porque jsdom no tiene `PointerEvent` y así la prueba de «sin parpadeo» es fiel. Cuentas en `packages/shared/src/summaryPeriodPick.ts` (`offset` 0 = actual, negativo = atrás, tope de unos dos años; `summaryPickFromYmd`, `summaryPickCalendarMonth`, `summaryCalendarDays`). Un día pide su semana entera. **El mes pasó a ser el del calendario** (`calendarMonthRange`, del 1 al último día; decisión del desarrollador 2026-12-08): el servidor ya pedía las semanas que tocan el rango y filtraba por fecha, así que no cambió nada del lado de la PC ni suma lecturas. `summaryPreview` cubre los dos meses (el del celu sigue siendo el de los lunes). `summaryPickConvert` se borró (ya no se usa). La pantalla espera 250 ms antes de consultar, para no pedir a la nube cada semana que se pasa con las flechas. Las funciones viejas (`summaryPeriodQuery`, `summaryMonthStep`) quedan porque las usa el celu.
  - **«Incompleta»:** en Camarones, noviembre tenía dos turnos (25 y 26/11) cerrados sin `providerExpenseTotal` (los completó la PC de pruebas desde la nube; ese camino no calculaba lo pagado a proveedores). `fillMissingProviderTotals` en `loadAdminSummary.ts`: sin gastos es 0 sin leer nada; con gastos, `fetchRemoteProviderExpenseTotals` (`summaryRemote.ts`) lee gastos, ingresos y pagos del libro de esos turnos (de a 30) y usa `sumProviderExpenseTotal`, la misma cuenta que la PC del local. Si el turno cerró, se guarda en `shifts` (y en la caché del Resumen) y no se vuelve a pedir. No se escribe en la ficha de la nube. No hubo que publicar reglas (lectura de miembros activos).
  - **Textos:** «admin» pasó a «los jefes» en lo que se ve (cobro, aportes, proveedores, conteo de stock, vales, errores del proceso principal). La nota guardada «Ajuste de admin» no se tocó (la PC y el celu la reconocen por ese prefijo); se muestra como «Ajuste de un jefe» (`adminAdjustNoteText`).
  - **Semanas marcadas antes de tiempo (bug viejo):** `summary_week_pulls` y `merch_week_pulls` se marcaban aunque la semana no hubiera terminado (en Camarones, las semanas del 23/11 y 30/11 quedaron marcadas el 18/11), así que nunca se volvían a leer y el turno del 3/12 faltaba en Noviembre («1 turno quedó afuera»). Ahora (`summaryWeekCache.ts`: `pulledAfterWeekEnd`, `summaryWeekIsMarked`, `merchWeekIsMarked`) una semana cuenta como bajada solo si `pulledAt >= fin de la semana`; las marcas viejas mal puestas se ignoran solas, sin migración. `collectRemoteWeeks` y `loadVisits` (`loadAdminSummary.ts`) no piden semanas futuras y solo marcan las terminadas; `merchIntake.handler.ts` usa la misma regla.
  - **Carrito:** el chip del PLU y la etiqueta «manual» usan `color-mix` sobre `--text` (borde 16 %, fondo 9 %, letra 80 %), así se leen en claro, en oscuro y sobre la fila marcada.
  - **«Administrador» → «Jefe»:** la etiqueta del panel de administración (`AdminHubScreen`) y los errores del proceso principal («Solo los jefes pueden…», «Solo un jefe puede…», «Usuario desactivado. Hablá con un jefe.»). La nota que se guarda al cerrar un turno ajeno pasó a «Cerrado por un jefe» (nadie la lee para decidir). «Contactar al soporte técnico del sistema» (activación) queda: habla del desarrollador.
  - **Para después de la 1.0 (anotado en `docs/POST_1.0.md`):** avisos del Resumen que se pueden tocar, y pasar el celu al calendario y al mes del calendario.
  - **Anotado en `docs/POST_1.0.md`:** contador de billetes durante el turno (cuenta y compara con «en caja»), separar al cierre lo que se entrega y lo que queda, y el peso mal calculado cuando la balanza cobró con otro kilo (diagnóstico y propuesta).
- **Hecho 2026-12-07, falta instalador: precio fuera de la lista, marcado y guardado.** Decisiones del desarrollador: la nota de por qué es opcional (no traba a la cajera); un pedido cobrado al precio del día es normal, se marca si se cobra con el precio viejo; clientes especiales no es un caso aparte (se va a quitar). Cómo quedó:
  - Cada producto vendido guarda `list_price` (precio vigente del local al cobrar, leído en el proceso principal con `buildCurrentPriceMap`, que pasó a `electron/db/currentPrices.ts`), `price_flag` ('changed' | 'no_list' | null) y `price_origin` ('typed' | 'order' | 'ticket', lo manda la caja). Migración 0076. La cuenta es `salePriceFlag` (shared): subtotal contra cantidad × lista, menos de $1 es redondeo. Viaja en `items` de la venta en Firestore: no suma lecturas.
  - Caja: `src/lib/cartPrice.ts` hace la misma cuenta con el catálogo de la pantalla y `CartPriceTag` la muestra. El precio escrito de un PLU sin lista marca `typedPrice` en la línea. La ventana de cobro cambia «Notas de la venta» por «¿Por qué cambió el precio? (opcional)» cuando hay alguno (la nota es `sales.notes`).
  - Ventas de «Consultar turno» e Historial: `src/components/SalePriceInfo.tsx` (etiqueta, lista → cobrado por producto y la nota de la cajera, que antes no se mostraba). El 2026-12-08 el desarrollador pidió sacar la línea «N ventas con precio distinto a la lista» y que las etiquetas vayan en ámbar (token nuevo `--warning` / `--warning-soft`, en DESIGN.md), porque el rojo no se leía sobre la fila marcada del carrito.
  - Resumen → Ventas: «Ventas con precio cambiado». La ficha del turno sella `priceChangedSales` (`shifts` y `summary_shift_cache`, se sube con la ficha). La PC que abrió el turno lo cuenta de sus ventas; las demás usan la ficha. No está entre las claves de plata que protegen las reglas (es estadística): **no hubo que publicar reglas**.
  - Pendiente si el desarrollador lo pide: la plata que se dejó de cobrar por los cambios (el dato ya está guardado). El fiado no tiene la pregunta de por qué (la nota del fiado va a la deuda, no a la venta).
- **Hecho 2026-12-05, falta instalador: anular fiados y cobros desde la pestaña Fiados de «Consultar turno».** Decisiones del desarrollador: los cobros se anulan (no se editan), con motivo, solo en el turno abierto en que se cobraron; los fiados creados se anulan desde Fiados además de Ventas, con la misma acción y la misma ventana; el Historial queda para mirar; no va en la ficha del cliente por ahora. Cómo quedó:
  - **Anular un cobro** agrega un evento `reopened` por cada parte del cobro (un cobro repartido entre locales son varios eventos con la misma hora: se anulan todos), con el mismo medio, local, turno y venta, `notes` = motivo y la columna nueva `voids_event_id` (migración 0075) apuntando al cobro. El libro no se pisa. Se eligió `reopened` porque las versiones viejas ya lo cuentan como deuda: el saldo da bien aunque una PC no esté actualizada. **No hubo que publicar reglas de Firestore** (`customerDebtEvents` ya permite crear a los miembros activos). Motor: `electron/ipc/debtPaymentVoid.handler.ts` (`IPC.VOID_DEBT_PAYMENT`).
  - **Plata:** `electron/lib/debtCash.ts` (`cashDebtCollected`: cobros en efectivo suman, sus anulaciones restan) lo usan «en caja» (`shift.handler`), el detalle del turno (`history.handler`) y el armado desde la nube (`historyFirestore`, que además contaba como efectivo los cobros con tarjeta: arreglado). `shiftMoney.ts` resta al sellar. En `summaryFiado` (shared) un `reopened` es un cobro negativo, no deuda nueva. Un fiado con un cobro anulado se puede anular (`fiadoHasLaterCollection` ignora los cobros anulados).
  - **Pantalla:** `src/lib/shiftDebtBlocks.ts` arma los bloques (agrupa cobros repartidos, pone la anulación y el «cancelado» de la venta dentro del renglón que anulan; lo demás va a «Cancelados»). `ShiftDetailLists.tsx` (`DebtBlocks` con renglones desplegables y botón solo si se pasan acciones: el Historial no las pasa). `DebtPaymentVoidModal.tsx` (ventana chica con motivo obligatorio). La ventana de anular venta salió de `ShiftSalesPanel` como `CancelSaleDialog` y la usan Ventas y Fiados.
  - **Límite conocido (aceptado):** el cálculo de vencimientos (`debtDueSlices`) toma el `reopened` como una deuda nueva sin fecha: después de anular un cobro, la etiqueta de vencimiento del cliente puede desaparecer. Revisar si molesta.
- **Hecho 2026-12-05: «Consultar turno» abre al instante y no lee Firestore.** El detalle del turno (`GET_HISTORY_SHIFT_DETAIL`) completaba siempre desde Firestore si había internet, también para el turno abierto de esta PC: cada apertura leía todas las ventas, gastos, fiados, señas y vales del turno. Ahora acepta `localOnly` y «Consultar turno» lo usa. Lo que muestra la ventana se guarda en memoria (`src/lib/shiftConsultCache.ts`) y la caja lo refresca en `refreshBalance` (después de cada registro, cada 30 s y al volver a la pantalla); la ventana abre con eso y pide lo último por detrás. El Historial sigue igual (sí completa desde la nube).
- **Hecho 2026-12-05, falta instalador: «Consultar turno» con pestañas.** Quedó así: `ShiftConsultModal` (ventas en `ShiftSalesPanel`, gastos en `ExpenseListPanel`; los dos reemplazan a `ShiftSalesModal` y `ExpenseListModal`). Fiados, Señas, Vales y Entregas parciales salen de `getHistoryShiftDetail` del turno abierto (una consulta a la base local, sin Firestore) y se dibujan con `ShiftDetailLists.tsx`, que también usa el Historial. Los cobros de fiado traen su medio de pago (`paymentMethod` en `HistoryDebtRow`). En el Historial la pestaña Fiados quedó en dos bloques (el desarrollador eligió «dos bloques» en vez de marcar cada renglón). Lo de abajo es el diseño acordado. Pedido de una cajera: cobró un fiado y no tenía dónde ver que ese cobro ocurrió (no es venta). Diseño acordado con el desarrollador:
  - «Consultar turno» (hoy la ventana «Ventas del turno», `ShiftSalesModal`) pasa a tener pestañas, arrancando en **Ventas**, en el mismo orden que el Historial de un turno cerrado: Ventas · Gastos · Ingresos · Efectivo por digital · Fiados · Señas · Vales · Entregas parciales. Por ahora se muestran también las vacías (el desarrollador quiere ver cómo queda; si molesta, se esconden). Los totales de arriba (efectivo, digital, total) van dentro de la pestaña Ventas.
  - **Fiados:** dos bloques con título, separados por una línea: «Fiados creados» (con su total) y «Cobros de fiado» (con su total y el medio de pago de cada uno). El fiado nuevo sigue apareciendo también en Ventas.
  - **Gastos:** el contenido de la ventana «Gastos del turno» (`ExpenseListModal`: abrir, editar, eliminar, corregir visitas) pasa a la pestaña Gastos. El ítem «Gastos del turno» se saca del Menú.
  - **Historial, pestaña «Fiados»:** mezclaba fiados nuevos y cobros. Ahora usa los mismos dos bloques que «Consultar turno».
- **Decidido 2026-12-04: la seña de un pedido que no se retira es plata que entró, no una venta (es una reserva). No sumarla a «Vendió» ni darle más vueltas.** Contexto: La seña cuenta como plata que entró el día que se cobró (caja del turno, «Señas en efectivo/digitales», y en el Resumen dentro de «Entró en efectivo» / «Tarjeta y billetera»). Al cerrar el turno eso queda sellado (`moneySnapshottedAt` → `shiftMoneyAction` 'keep'), así que borrar el pedido después no lo saca del Resumen. Pero «Vendió» no la cuenta nunca si el pedido no se cobra. Y `purgeOldOrders` borra los pedidos pendientes o listos una semana después de la fecha de retiro (y los cancelados o entregados a los 30 días; el admin también puede eliminar un cancelado): como el detalle del turno en Historial lee las señas de la tabla `orders` (`history.handler.ts`, «Señas del turno»), ese turno pierde la seña en su pestaña «Señas» y en «Señas en efectivo/digitales» del detalle.
- **Resuelto después de la 0.7.4 (2026-12-04), falta instalador: la seña de un pedido va adentro de «Vendió».** La plata nunca se contó dos veces; lo inconsistente era `sales.total` (sin descuento guardaba ítems − seña, con descuento la seña quedaba adentro). Decisión del desarrollador: «Vendió» con la seña. Ahora `saleTotalFromQuote(quote, itemTotal)` devuelve ítems (o ítems con descuento) sin restar la seña; lo cobrado sigue siendo `quote.amountDue`. Un fiado de pedido guarda el valor entero y `createDebt` recibe `orderId`, lee la seña de la base y la resta (deuda = total − seña − pago inicial; si con seña no queda nada, `NOTHING_TO_FIAR`). Las ventas viejas no se tocaron.
- **Pedido original: fiar un pedido al cobrarlo.** Hoy las cajeras anotan un pedido, después lo pasan a la caja desde Pedidos y, al tocar Cobrar, no aparece «Fiado». Es a propósito en el código: `CashierScreen` pasa `onFiado={activeOrder ? undefined : handleOpenFiado}` (desde `923a8f1`). El motivo probable es que el camino del fiado (`handleConfirmFiado`) no sabe del pedido: no manda `orderId` ni `depositCredit` a `createSale`, no borra el borrador del cobro del pedido (`clearOrderChargeDraft`) y `DebtModal` recibe `cartTotal` sin descontar la seña. Hay que hacer lo mismo que el cobro normal de un pedido: la venta queda unida al pedido, la seña se descuenta y la deuda es lo que falta (total − seña − lo que pague ahora). **El nombre del cliente NO se completa solo desde el pedido**: la cajera lo vuelve a elegir o lo crea, porque en los pedidos a veces anotan nombres repetidos o que no distinguen bien a cada cliente. Probar con y sin seña, y que el pedido quede cobrado.
- **Hecho después de la 0.7.3 (2026-12-04), falta instalador: rediseño de la lista de ingresos** en «en sobre» y «Plata en la caja». Hoy todo se ve pegado y el motivo de una anulación ocupa mucho. Lo pedido: cada movimiento en un renglón cerrado, con una línea fina entre movimientos; al tocarlo se abre y muestra el detalle como un mini historial (el importe anulado con su motivo y quién, y el importe nuevo), y ahí están «Corregir» y «Anular». Esos dos botones abren una ventana chica al frente con lo justo para corregir o anular, no un formulario dentro de la lista. Se resolvió sin columna nueva: el original se anula y el nuevo se crea en el mismo instante, así que se unen por `voidedAt` = `createdAt`, mismo motivo de ingreso y anulación que empieza con «Corregido a» (`apps/desktop/src/lib/injectChains.ts`). Corregir y Anular abren `InjectFixModal`.
- **0.7.3: media res y delantero en Mercadería.** Se quitó la pestaña «Entró y no se pagó acá». En Mercadería están los botones «Media res» y «Delantero»; a $0 no tocan caja ni deuda (la visita queda `paymentKind: 'none'` y sigue apareciendo en «Entró y no se pagó acá» del historial). El admin anota el precio de los dos en Mercadería recibida (`isAdminPricedPieceLine`).

`docs/POST_1.0.md` es lo de después del corte. Ahí está que el celu copia `dueDate` y lo manda en `null`, y que un motivo de ingreso desconocido (incluido `sobre_aparte`) lo trata como aporte.

Systel no es esta rama. Está en `cursor/systel-cuora-max-ca23` (`4acd622`, ya en origin): `docs(systel): achicar el alcance a plu y tickets`.

## Cómo correr

Desde la raíz, con pnpm. En PowerShell, `pnpm.cmd`.

- Suite: `pnpm test`. En esta PC el shell es Node v26.13.1 y la suite quedó verde ahí (`437f4a1`). Los tests de DB usan sql.js en memoria. `better-sqlite3` está compilado para Electron (Node 22). No recompilarlo para el Node del shell.
- Reglas, solo emulador, no publica: `pnpm test:rules`. Pide Java 21. En esta PC hay OpenJDK 21.0.13.
- Probar contra la base real: `pnpm.cmd dev:prod`. `APP_ENV=production`. La base es `%APPDATA%\@carniceria\desktop\app.sqlite`. La de pruebas es `%APPDATA%\@carniceria\desktop\dev\app.sqlite`. No escribir la base real desde un script.

## Credenciales

Solo nombres y rutas. Los valores no van en este archivo ni en git.

Ignorados por `.gitignore` (`.env`, `.env.*` salvo `!.env.example`, y `apps/desktop/config/business.json`):

- `.env.production` en la raíz.
- `apps/desktop/.env.production`. Es el que empaqueta el instalador (`extraResources` de `apps/desktop/electron-builder.config.cjs`). Lo lee el proceso main en producción (`apps/desktop/electron/bootEnv.ts`).
- `apps/mobile/.env`.
- `apps/desktop/config/business.json`.

Esos `.env.production` y el `.env` del celu llevan: `APP_ENV`, `VITE_APP_ENV`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`. El celu además: `VITE_LICENSE_KEY`.

Plantillas versionadas, sin secretos: `.env.example`, `apps/desktop/.env.example`, `apps/mobile/.env.example`. También nombran, comentadas, `KRETZ_MOCK_MODE`, `KRETZ_MOCK_INTERVAL_MS`, `KRETZ_MOCK_DISCONNECT_AFTER`, `FISCAL_MOCK_MODE`.

Otras variables de entorno, no son secretos: `KRETZ_PORT`, `KRETZ_AUTOPROBE`, `NODE_ENV`, `CSC_IDENTITY_AUTO_DISCOVERY`.

`.firebaserc` y `firebase.json` sí están en git. No copian claves.

Secretos de la app instalada, cifrados con safeStorage, en `%APPDATA%\@carniceria\desktop\.secrets\`. Claves: `last-license-verified-at`, `firebase-anon-uid`, `admin-session-token`, `offline-credentials`, `kretz-port`. No están en el repo.

## Qué hay que iniciar, sin anotar las claves

En esta misma PC no hay que reescribir los `.env` ni `business.json`: ya están en el disco y git no los trae. Firestore no pide una contraseña propia. El emulador de reglas, pnpm, Java y Node tampoco. No hay certificado de firma (`CSC_IDENTITY_AUTO_DISCOVERY=false`).

Sí puede pedir una sesión:

- **Google del proyecto Firebase**, en el navegador. Hace falta para publicar reglas: `pnpm exec firebase login` y después `pnpm exec firebase deploy --only firestore:rules`. Es el mismo aviso de renovar el login, entre turnos. No hace falta para `pnpm test`, `pnpm test:rules` ni `pnpm.cmd dev:prod`.
- **GitHub del repo** `TomasFH/arimark-app`, si un push o un pull pregunta. En esta PC el último push ya pasó con la sesión guardada de Windows. Una PC nueva, o `gh auth login`, vuelve a pedirla.
- **Email y contraseña de la cajera o del admin** en la pantalla de la app, al probar con `pnpm.cmd dev:prod`. Son las cuentas de Firebase Auth del local, las de siempre. No están en el repo.
- **Usuario de Windows de esta PC.** Los secretos de safeStorage se abren solos con esa sesión. No hay una segunda clave. Otra cuenta de Windows no los descifra.

## Skills en esta PC

- Impeccable: `C:\Users\TheGamerShop-PC\.cursor\plugins\cache\cursor-public\impeccable\9dad388a41944a0d2b8d1fb547c8556d2ecb49e7\skills\impeccable`
- grill-me: no está en `.cursor`, `.claude` ni `%LOCALAPPDATA%\Claude`.
