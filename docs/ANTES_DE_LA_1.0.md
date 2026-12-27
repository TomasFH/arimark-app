# Antes de la 1.0

Lo que falta hacer antes de la 1.0. Lo de después está en `docs/POST_1.0.md`. **Lo que se termina se borra de esta lista:** al desarrollador no le interesa repasar lo hecho, salvo que lo pida.

**Meta anterior: la 1.0 lista para la primera semana de enero de 2027** (decidido el 2026-12-14; ver abajo el cambio del 27/12). El tamaño de pantalla ya no espera a enero: va uno de estos días.

Orden acordado el 2026-12-12 (a la noche): **primero el 4 (deudas de proveedores), máxima prioridad**, y después el 2, el tamaño de pantalla y Stock. El caso de Oso mostró que, con internet inestable, la caja puede mostrar una deuda equivocada en millones sin avisar.

**Qué es la 1.0 (dicho por el desarrollador el 2026-12-27, cambia lo del 14/12 y lo del 23/12):** la 1.0 es la versión con el sistema de stock completo, al menos una primera versión. Antes va una versión «semifinal»: todo lo demás cerrado y los números de los jefes confirmados por ellos. La fecha de la primera semana de enero ya no cierra con esto: falta que el desarrollador elija una nueva.

## Para la versión semifinal (armado el 2026-12-27)

Objetivo: que los jefes puedan dejar el cuaderno. La caja ya coincidió con el cuaderno varias veces. Lo que falta confirmar es el Resumen.

1. **Comparar una semana del cuaderno con el Resumen**, número por número: igual, distinto o no está. Primero el desarrollador solo, después con los jefes. Lo que «no está» es la lista de lo que falta. **Propuesto, sin arrancar:** hacen falta las fotos del cuaderno de una semana cerrada.
2. **Deuda de Oso en Camarones: revisada el 27/12, falta corregirla.** App $2.635.435, cuaderno $1.412.277. Hasta el 22/12 a la tarde coinciden ($3.908.032). La diferencia ($1.223.158) es exacta: **la visita del 23/12 a la mañana no está en la app** (mercadería $1.176.842, pagó $2.400.000).
   - **Error de cuenta en el cuaderno ese día:** morcilla 24,65 kg × $2.970 = $73.210, y está anotado $732.105 (sería con 246,5 kg). Si los kilos son 24,65, la visita suma $518.018 y la deuda real es **$753.453**. Lo decide el remito de Oso. No corregir la deuda antes de verlo.
   - Falta saber por qué no está: no se cargó, quedó como visita sin confirmar en la PC del local, o se anotó como gasto «Otros». Mirar el turno del 23/12 a la mañana.
   - **22/12 a la mañana:** se pagó con un cheque de $1.705.900 y $2.200.000 en efectivo. En la app, los $3.905.900 figuran como efectivo de la caja. Los 5 cajones de pollo ($320.000) se cargaron como pago y no como venta a cuenta. La deuda está bien; la caja de ese turno, mirarla.
   - Hoy la app no deja repartir un mismo pago entre «No salió de la caja» y efectivo. Se puede en dos pasos: la visita con el cheque tildando «No salió de la caja», y el efectivo por «Saldar deuda».
3. Probar la rama `claude/tercera-vuelta-rediseno`. De poner la misma versión en todas las PCs se encarga el desarrollador.
4. Pruebas que debe el desarrollador: deudas sin internet, tickets sin PLU, Chorizo Rosca.

**Stock:** el Conteo ya acepta 0 y sube a la nube (27/12, sin probar en la app). Sigue contar por familia, y después el resto de `docs/STOCK_DOMINIO_FUNCIONAL.md`.

## 2. Historial compacto (mejor experiencia para los jefes)

- **Lo primero que se ve de un turno:** si la caja dio bien o mal y, si dio mal, por cuánto.
  - «Dio bien» no es «caja exacta»: es que la diferencia quede dentro del margen. Mal es que falte o sobre **más de $1.000**. Una caja exacta prácticamente no existe: en dos años, lo más cerca fue un faltante de $8, en una prueba.
  - **Decidido el 2026-12-10: monto fijo, el mismo para faltante y sobrante y para todos los locales.** Lo que importa es que no sobre ni falte, sin importar cuánta plata maneje el local. Arranca en $1.000 y lo cambian solo los jefes, en «Gestión de locales», arriba de la lista: «Margen de la caja (todos los locales): $1.000 · Cambiar».
  - Más adelante, quizás, que se ajuste solo. Si nadie lo sube, con la inflación todas las cajas empiezan a dar «mal» cuando ya no debería preocupar. El porcentaje que lo resolvería está en `docs/POST_1.0.md`.
  - El margen se guarda en cada turno al cerrar, para que cambiarlo no cambie los turnos viejos.
  - **El estado tiene que contar las correcciones** (ventas olvidadas, ventas o gastos anulados, cierre corregido). Si no, cargar la venta olvidada nunca le saca el «Sobró» al turno. La ficha sellada no se toca: se calcula con las correcciones encima.
  - La plata «Sin saber el medio» no entra en el efectivo esperado, pero se muestra al lado de la diferencia (ver `docs/CONTROL_DE_TALONES.md`, parte 3).
  - Los tres estados («Dio bien», «Faltó», «Sobró», con el número al lado) y la revisión pendiente también están en `docs/POST_1.0.md`.
- **Más compacto.** Lo que muestra hoy el detalle está bien. Va un resumen corto, y lo de hoy se despliega con «ver detalle» o en una ventana.
- **Va en la 0.8.0.** El 2026-12-14 el desarrollador confirmó que el estado da bien. Migración local `0082` (margen en `stores` y en `shifts`). Sin cambiar reglas. A tener en cuenta:
  - La lista suma solo las correcciones que la PC ya tiene (no lee de la nube para eso). Una corrección hecha en otra PC se ve en el detalle, pero en la lista recién cuando esta PC la baja (por ejemplo, al mirar el Resumen de esa semana).
- **Decidido el 2026-12-12:**
  - Arriba del detalle: fecha, turno, cajera, horario, total vendido y el estado de la caja con el número. «Cómo se cobró» y las cuentas de la caja van en «Ver detalle», desplegable en el mismo lugar. Las pestañas siguen igual.
  - Las cajeras también ven el estado (ya ven los números de la caja).
  - La cuenta es la de la pantalla de cierre (apertura + efectivo + señas + cobros de fiado + ingresos − gastos). Revisado en el código: la ficha sellada da lo mismo, así que el estado coincide con lo que vio la cajera. La cuenta del Resumen de la nota de `POST_1.0.md` era otra.
  - El margen de los jefes se guarda en la ficha de cada local (`stores`), igual en todos: se lee con los locales, sin lecturas nuevas y sin cambiar reglas. El turno guarda el suyo al cerrar; los turnos viejos usan el de hoy.
- **«Quedó en la caja» aparece dos veces:** arreglado en `2caf49b`. Si se puede corregir el cierre, aparece solo al lado de «Corregir cierre»; si no, en las cuentas de la caja.

## Tamaño de pantalla (hecho y unido el 2026-12-23)

- Que las cajeras lean grande sin usar el zoom y sin que se rompan las pantallas. Lo decidido y el plan están en `docs/TAMANO_DE_PANTALLA.md`.

## Tanda de rediseño (antes de la 1.0)

Anotado el 2026-12-13 y el 2026-12-14. Una sesión (o varias) dedicada a rediseñar pantallas. Cada punto es una tarea aparte (no mezclar uno con otro), pero van juntos en esta tanda. En todos, el agente **propone varios diseños** al desarrollador antes de tocar código, y se revisa en claro y en oscuro.

**Criterios para toda la tanda** (lo que molesta se repite en varias pantallas):
- Es una app de escritorio. Nada de una columna angosta centrada como si fuera de celular: el celu tiene su propio diseño y no reusa el de la PC.
- Usar el ancho sin rellenarlo de espacio vacío. El modelo que gusta es Pedidos y Fiados: lista y un panel al costado para ver el detalle, sin abrir ventanas nuevas.
- Los registros no se apilan dentro de una ventana hasta estirarla o llenarla de desplazamiento. Tiene que aguantar muchos registros.
- Sin sumar colores: lo llamativo sale del diseño, no del color.
- Tarjetas del mismo tamaño cuando van juntas.

**Ya aprobadas, no se tocan:** Fiados y Pedidos (de los jefes), Catálogo, Control de talones, Descuentos, Ajustes, Ingreso de efectivo, Entrega parcial, y en el Resumen las pestañas Resumen y Ventas. Mercadería recibida se vuelve a rediseñar (pedido el 2026-12-27, ver «Tercera vuelta»); sus columnas de plata ya se arreglaron (ver «Mercadería recibida: Pagado y Quedó debiendo» en Prioridad alta).

**Falta mirar antes de opinar:** Conteo de stock e Historial de conteos (nunca se probó, está vacío). El 27/12 el conteo pasó a un renglón por producto (`src/routes/StockCountLine.tsx`).

### Balanzas: revisar la configuración desde la app (pedido 2026-12-16)

- Antes de la 1.0, probar con una Kretz enchufada (por TeamViewer) la receta de `docs/BALANZAS_CONFIGURAR_DESDE_LA_APP.md`: primero solo lecturas, después un cambio por vez con ticket de prueba. Puede que no entre en la app hasta después de la 1.0; lo importante es saber si anda. **El 2026-12-22 el desarrollador aclaró que no frena la 1.0:** si no sobra tiempo, la prueba también queda para después.

### Prioridad alta

#### Resumen de los jefes: Mercadería, después Gastos, después Fiados

Pantallas: `src/routes/SummaryScreen.tsx` y `src/routes/summary/`.

- ✅ **Mercadería.** Hecho el 2026-12-21 (sin instalar), opción A: tarjetas iguales arriba (Medias reses, Delantero, Pollo, Sebo y huesos, Entre locales) y la tabla de la elegida abajo, a todo el ancho, una fila por ingreso.
- ✅ **Gastos.** Hecho el 2026-12-21 (sin instalar), opción A: total y un tipo por tarjeta arriba (filtran), lista por día y barras «En qué se fue» al costado. El detalle se lee solo al entrar a la pestaña (mismas lecturas que tocar el botón de antes).
- ✅ **Fiados (menos prioridad, es aceptable).** Hecho el 2026-12-21 (sin instalar), boceto B: arriba el «Total de fiados hoy» grande; abajo, el período como una cuenta (+ fiado nuevo, − cobros, cuánto subió o bajó la deuda) y al costado «Los que más deben» con barras. Muestra lo que tiene que mostrar, pero podría usar mejor el espacio y verse más llamativo con el diseño, no con colores.
- ✅ **Fiados: los números tienen que estar de entrada.** Hecho el 2026-12-21 (sin instalar): al entrar a Fiados se piden a la nube solos (sin botón) y mientras tanto dice «Leyendo…»; nunca se muestra el número de la PC. Un período ya cerrado queda guardado hasta cerrar la app; el abierto se vuelve a leer con «Actualizar». Sin conexión avisa con «Reintentar». Hoy al abrir se ven «Fiado nuevo» y «Cobros del período» armados con los turnos cerrados que ya tiene la PC. «Ver fiado del período» los vuelve a pedir a la nube, con todos los movimientos del período (incluidos los cobros sin turno). Por eso los números cambian al tocarlo y puede desaparecer la línea «Hay cobros sin turno…». El botón existe para ahorrar lecturas de la nube, pero confunde. Buscar cómo mostrar un solo número de entrada, sin gastar muchas lecturas (ver la memoria «Firestore Spark óptimo»). Caso visto: Camarones, semana del 7 al 13/12.
- ✅ **Fiados: «Los que más deben» se queda.** Gusta así. Revisado el 2026-12-21: se arma con los fiados que la PC ya tiene al día (sin lecturas de la nube), cada vez que se entra a Fiados o se toca «Actualizar».
- ✅ **Fiados: volver de «Ver todos en Fiados» no tiene que reiniciar el Resumen.** Hecho el 2026-12-16 (sin instalar): el Resumen queda abierto de fondo mientras se miran los Fiados, como el Historial con las visitas. Lo que se cambie en Fiados no se ve en el Resumen hasta cambiar de período o volver a entrar.

#### Mercadería recibida: Pagado y Quedó debiendo (pedido 2026-12-17)

- ✅ **Hecho el 2026-12-21 (sin instalar), opción A.** Fila de cada visita: Deuda anterior · Entró · Se pagó · Deuda que queda. La deuda se guarda al cargar la visita (sin lecturas nuevas a la nube), en el local de la visita; la corrección de esa visita la ajusta, las siguientes no. Visitas viejas: «—». Sin internet: «sin confirmar». Fila del día: solo Entró y Se pagó. Al abrir la visita: «De lo pagado, $X fue a deuda vieja». En «Ver cuenta», un pago partido en dos abonos se ve como uno. Migración local 0086 (agrega 3 columnas; no toca reglas de Firestore).

Pantalla: Menú de la caja → Mercadería recibida (`src/routes/IngresosScreen.tsx`).

- **El caso (Camarones, jueves 17/12, Guido):** trajo $1.187.300 de mercadería y la cajera le pagó $1.300.000. Esa plata salda la visita de hoy y una parte de la deuda vieja, pero no toda. La pantalla muestra «Mercadería recibida $1.187.300 · Pagado $1.187.300 · Quedó debiendo $0».
- **Por qué confunde:**
  - «Pagado» no es lo que se pagó ($1.300.000). Es solo la parte que cubre la mercadería de esa visita: el código le resta lo que fue a la deuda vieja (`visitMerchandisePaid(paid, oldDebtSettled)`). Los $112.700 que fueron a la deuda vieja no se ven en la fila.
  - «Quedó debiendo $0» se lee como «Guido no tiene deuda», pero es solo lo que quedó sin pagar de esa visita. La deuda total con Guido sigue abierta y no aparece.
  - Lo mismo pasa en la fila del día (suma de las visitas).
- **Lo que tiene que quedar claro en cada visita:** cuánto entró, cuánto se pagó de verdad, cuánto de eso fue a deuda vieja y con cuánta deuda total quedó el proveedor después de esa visita.
- **A resolver al diseñar** (proponer varias opciones, como en toda la tanda):
  - Nombres de columnas que no se presten a confusión (por ejemplo, «Se pagó», «A deuda vieja», «Deuda de la visita» y «Deuda total del proveedor»), o menos columnas y el desglose en el detalle de la visita.
  - La deuda total «después de esa visita» es un saldo en el tiempo: ver si se puede guardar o calcular sin lecturas nuevas a la nube (el saldo ya existe en «Ver cuenta de …»). Cuidado con el caso de Oso (punto 4): el saldo de la caja puede estar desactualizado sin internet; si no se sabe seguro, decirlo.
  - Qué mostrar en la fila del día, donde se mezclan varios proveedores (ahí la deuda total por proveedor no suma).
  - **Por dónde va el desarrollador (2026-12-17, sin decidir):** seguir la cuenta que hace la cajera: deuda vieja + lo que entró − lo que pagó = lo que queda. Ejemplo de Guido: $2.440.692 + $1.187.300 − $1.300.000 = $2.327.992.
    - Fila de cada visita (al expandir el día): **Deuda anterior · Entró · Se pagó · Deuda que queda**. Las deudas se guardan al cargar la visita; sin internet, «sin confirmar».
    - Fila del día: solo Entró y Se pagó (se pueden sumar entre proveedores; la deuda no).
    - Historial de movimientos del proveedor: hoy un pago de $1.300.000 sale como dos «Abono» ($1.187.300 y $112.700) y confunde. Mostrarlo como un solo abono, juntando los dos registros solo al mostrarlos (sin cambiar cómo se guarda la plata).

#### Proveedores (de los jefes)

- ✅ **Hecho el 2026-12-21 (sin instalar), diseño A:** lista con buscador a la izquierda y la cuenta del proveedor al costado (`src/routes/ProvidersScreen.tsx`; la cuenta es `ProviderDebtHistoryModal` con `embedded`, y Mercadería recibida la sigue abriendo en ventana). El buscador de Proveedores queda hecho (nombre o teléfono). Lo que sigue abajo es el pedido original.
- Para llenar la pantalla, rellena con espacio vacío. Se busca algo parecido a Pedidos o Fiados: mejor uso del espacio y un panel al costado para ver el detalle sin entrar en ventanas nuevas.

#### Entre locales (de los jefes y de la caja)

- ✅ **Hecho:** carga a la izquierda, lista de la semana a la derecha con desplazamiento propio y filtro Todos / Pendientes. Desde el 21/12 se llama «Mercadería entre locales», un envío lleva varios productos y los estados tienen color. Falta que los jefes y las cajeras la prueben.
- No gustaba para nada: era sencillo y la información se mostraba en la misma sección y la estiraba (lo mismo que pasaba con el cebo).

#### Ventana de Vales (caja)

- **Qué se queda:** la columna de la izquierda (elegir el empleado) y arriba el nombre del empleado con sueldo, vales sacados y neto.
- **Qué molesta:** lo de abajo. «Vales de la semana» es plano y apila los vales uno abajo del otro; con muchos escalaría mal. Y la parte chica donde se carga el vale nuevo (con productos o adelanto en efectivo), sobre todo «con productos».
- **Qué se busca:** otra forma de consultar los vales de la semana y de cargar uno nuevo.
- **Dónde:** `src/routes/ValesModal.tsx`.
- ✅ **Hecho el 2026-12-21 (sin instalar):** ventana ancha de alto fijo, carga del vale a la izquierda y vales de la semana a la derecha con desplazamiento propio; la lista de ítems del vale en armado se desplaza sola con el total fijo. Mismos cálculos, descuento y precio abierto.

### Prioridad media

#### Cebo (caja)

- ✅ **Hecho el 2026-12-21 (sin instalar):** ventana ancha de alto fijo, carga a la izquierda y entregas de la semana a la derecha con desplazamiento propio y total de kilos (`src/routes/CeboModal.tsx`).
- Poco para mejorar, pero pasa lo mismo que con Vales: los registros se apilan en la ventana, que se estira o se llena de desplazamiento.
- **Reforzado el 2026-12-17:** cada entrega de sebo o huesos de la semana suma una fila a la ventana, así que una semana con muchas entregas la estira y queda muy fea. La ventana tiene que tener un alto fijo y aguantar muchos registros (por ejemplo, lista con desplazamiento propio o lista y detalle al costado), como pide el criterio de toda la tanda.

### Segunda vuelta (pedida el 2026-12-23)

Tamaño de pantalla ya está unido: esto es lo que sigue. **Bocetos antes de tocar código** en los tres rediseños. Se revisa en claro, en oscuro, y en Normal y Muy grande.

#### Consultar turno: todas las pestañas como Gastos

- ✅ **Hecho, probado y unido a `pre-1.0` el 2026-12-23 (rama `claude/segunda-vuelta-rediseno`).** El renglón es uno solo para todas (`src/components/MovementRow.tsx`), también en Gastos y en el Historial. Fiados y Ventas no se tocaron.
- ✅ **Segunda pasada, 2026-12-23, misma rama (probado y aprobado el 23/12).** La nota va debajo del nombre en todas y no se repite al abrir. **Decidido:** un gasto anulado con el turno abierto queda tachado (antes se borraba de la base) y lo anulado no cuenta en el número de la pestaña. Si pagaba a un proveedor, su movimiento de deuda se sigue borrando, como antes. En la nube el gasto anulado viaja con `voidedAt` y también con `deleted`, para que el celu no lo sume.
- ✅ **Lo último arriba y filas vacías fijas, 2026-12-23, misma rama (falta probarlo).** En Consultar turno y en el Historial (`src/lib/newestFirst.ts`, `hasDetail` en `MovementRow`).
- ✅ **Seña devuelta, 2026-12-23, misma rama (probado y aprobado el 23/12).** **Decidido:** las devoluciones se hacen siempre en efectivo, sin importar cómo entró la plata. Si entró entera en efectivo en el mismo turno, devolverla la anula: `deposit_shift_id` pasa a null (ningún total la suma, tampoco el celu) y quedan `deposit_refunded_*` (migración 0088). Si es de otro turno o digital, sigue siendo un gasto «Devolución de seña». Costo en la nube: una consulta más al abrir un turno de otra PC en el Historial.
- ✅ **Escape = Volver** en todas las pantallas con ese botón (`src/lib/useEscapeBack.ts`, dentro de `AdminSectionHeader`).
- Aportes, Efectivo por digital, Señas, Vales y Entregas parciales tienen que verse lo más parecido posible a Gastos: fila un poco más alta, nombre en negrita, hora a la izquierda y algún dato a la derecha. Si un dato no corresponde, no se pone.
- **Dónde:** `src/components/ShiftDetailLists.tsx` (Señas, Vales, Entregas parciales), `ShiftInjectList` (Aportes y Efectivo por digital) y `ExpenseListPanel` (el modelo). Las listas de `ShiftDetailLists` también las usa el Historial: ver que quede bien en los dos.

#### Registrar gasto en dos paneles

- ✅ **Hecho el 2026-12-23, aprobado y unido a `pre-1.0` (boceto C).** Quién vino arriba, qué dejó a la izquierda, plata a la derecha. «Otros» y la edición siguen en una ventana chica. Mismos importes guardados; se corrigió lo que se mostraba al pagar deuda de otro local. Lo de abajo es el pedido original.
- Hoy va todo de arriba para abajo y hay que desplazarse a medida que se agregan cosas. Se busca algo parecido a Registrar pedido o a Vales: un panel a la izquierda y otro más grande a la derecha con lo más importante.
- **Dónde:** `src/routes/ExpenseModal.tsx` y `ProviderVisitMerchBlock.tsx`. Mismos cálculos.

#### Mercadería entre locales: que se distinga cada envío

- ✅ **Hecho el 2026-12-23, aprobado y unido a `pre-1.0` (boceto B).** Lista a la izquierda; a la derecha, envío nuevo o detalle. **Deshacer:** se cancela de verdad cuando el aviso se va o al salir de la pantalla; si la app se cierra antes, el envío queda pendiente. Los nombres de quién cargó y recibió salen de esta PC, sin lecturas nuevas. Lo de abajo es el pedido original.
- Al desarrollador le gusta la información, pero la lista de la derecha abruma: todo está muy junto y no se nota dónde termina un envío y empieza otro (la ruta se repite en todos).
- **Propuesta para el boceto:** cada envío cerrado en un renglón (producto y cantidad primero, después ruta, fecha y estado) y se abre uno por vez para poner cuánto llegó, confirmar o cancelar. Los pendientes primero, con más aire entre uno y otro.
- **Deshacer «Cancelar envío»:** hoy un toque lo cancela sin vuelta atrás. Se pide un botón «Deshacer» en el aviso. Las reglas de la nube no dejan que un cancelado vuelva a pendiente, así que **la propuesta es** que el envío recién se cancele cuando el aviso desaparece: si se toca «Deshacer», no pasó nada. Sin reglas nuevas ni lecturas. Cuidar qué pasa si se sale de la pantalla o se cierra la app en esos segundos. `AppToast` todavía no acepta botones. Sin decidir.

#### Proveedores en el Menú de la caja (Consultas)

- ✅ **Hecho, probado y unido a `pre-1.0` el 2026-12-23.** Lo de abajo es el pedido original.
- ✅ **Agregado el 2026-12-23, misma rama:** la cajera salda desde la cuenta con la plata de la caja (abre la misma ventana de «Saldar deuda» con el proveedor elegido). Al jefe que entró desde la caja, `PaySourceModal` le pregunta si sale de esa caja o de afuera. Desde el panel de los jefes se pregunta solo si ese jefe tiene una caja abierta (cambio pedido el 23/12); sin caja propia abierta, nunca toca una caja. Registrar y Ajustar deuda no mueven plata: no preguntan. Lo mismo para el jefe en «Ver cuenta» de Mercadería recibida, si entró desde la caja.
- **Pedido:** que la cajera pueda consultar la cuenta de cualquier proveedor, también de uno al que no se le debe nada, sin pasar por «Saldar deuda».
- **Se sostiene:** solo los jefes corrigen una deuda a mano; las cajeras ven que ese movimiento se hizo.
- **Averiguado:** no se encontró una decisión escrita en contra (documentos e historial de cambios). La pantalla nació solo para los jefes; el 27/11 (`e04aa36`) se abrió la cuenta a la cajera en solo lectura, desde Mercadería recibida, y ahí quedó. Hoy la ve en «Ver cuenta», pero solo de un proveedor con una visita en la semana que se mira.
- **Qué falta:** la entrada en el Menú y que la lista funcione para la cajera (`GET_PROVIDERS_WITH_DEBT` solo responde a los jefes). La cuenta ya tiene el modo solo lectura (`canManageDebt`), pero en `ProvidersScreen` hay que esconder también Nuevo, editar, ocultar, borrar y compensar entre locales. La lista no lee la nube (usa los saldos que ya tiene la PC); abrir una cuenta sí. Por eso, para la cajera no conviene abrir sola la cuenta del primero de la lista.
- **Decidido (2026-12-23):** la cajera puede ver las deudas de los dos locales, pero la pantalla abre en el local donde trabaja, como en otras partes de la app. Para ver el otro se elige arriba (`HistoryStoreSelect` ya hace eso).

### Tercera vuelta (pedida y hecha el 2026-12-27, falta probarla e instalador)

Rama `claude/tercera-vuelta-rediseno`, sin unir a `pre-1.0`. El desarrollador aprobó la idea y pidió aplicarla directo.

- ✅ **Medias reses y delantero: el precio se carga donde se nota que falta.** Resumen → Mercadería → «Cargar precio» en cada entrega; el aviso debajo de «Ventas menos compras y gastos» lleva ahí. El mismo control está en el detalle de Mercadería recibida (`src/components/PiecePriceField.tsx`): botón amarillo y ventana chica (rediseñado el mismo día, el campo dentro de la fila no gustó). Al guardar, la cuenta se corrige sin volver a leer la nube.
- **Para qué sirve (dicho por el desarrollador):** que los jefes vean si la semana dejó plata o no. Sin ese costo, el Resumen mostraba $22 millones de más. La deuda y cómo lo pagan no interesan: sigue siendo un costo informado, sin caja ni deuda.
- ✅ **Mercadería recibida: lista por día a la izquierda, visita a la derecha.** Se mantienen «Ver cuenta» y la cuenta Deuda anterior · Entró · Se pagó · Deuda que queda. La cajera no ve el precio de media res ni de delantero.

## Cómo crece la información (revisado el 2026-12-27, sin decidir)

Diagnóstico y propuestas en `docs/CRECIMIENTO_DE_DATOS.md`: copia diaria de la base (hecha el 27/12), índices de las ventas y versiones viejas del catálogo. El desarrollador pidió no hacerlo todavía.

## Balance semanal de la carnicería (cuándo, sin decidir)

Anotado el 2026-12-14. El desarrollador tiene un balance semanal bastante limpio de esta semana (lo que hay en la carnicería al arrancar el lunes 14/12). Quiere pasar esos datos a la app para trabajar con ellos y ver qué se puede sacar. Va esta semana, en otra sesión (decidido el 2026-12-14). Falta decidir cómo entran. Antes de diseñar, ver qué ya existe (conteo de stock, `docs/STOCK_DOMINIO_FUNCIONAL.md`) y pedirle el balance.

## Caja: dejar un carrito en espera (hecho el 2026-12-21, sin instalador)

Una clienta con una compra grande (muchos precios especiales cargados a mano) pide que la esperen, y hoy la cajera tiene que vaciar el carrito para atender a la siguiente. La idea es poder dejar ese carrito en espera, sin perder nada, cobrar a otras y retomarlo.

- Temor: que las cajeras acumulen pestañas sin darse cuenta. Por eso, mejor algo acotado que pestañas libres.
- **Decidido (el desarrollador aprobó la propuesta; el 2026-12-21 eligió dos lugares):** **dos lugares de espera**, cada uno con su franja. Botón «Poner en espera» junto al carrito; arriba de la caja queda una franja chica «En espera: $45.300 · 12 productos · hace 5 min · Retomar». Si ya hay uno en espera, no deja poner otro sin retomarlo o descartarlo. Se guarda en la PC (sin lecturas de la nube) y sobrevive a cerrar la app. Al cerrar el turno con un carrito en espera, avisa.
- **Acordado al hacerlo (2026-12-21):** retomar con una venta cargada intercambia las dos; al cerrar el turno el carrito queda guardado en esa PC; el cobro de un pedido no se pone en espera.
- Ya existe algo parecido: Registrar pedido y después pasarlo a la caja. Sirve, pero es para retirar más tarde y ensucia Pedidos con esperas de cinco minutos.

## Avisos emergentes con mejor diseño (hecho el 2026-12-21, falta probar e instalador)

Se hizo con el cartel entero teñido del color; «Venta confirmada» muestra el importe.

Los avisos de «venta confirmada», «gasto guardado», «pedido registrado», etc. tienen que ser un cartel que entra con una animación, se queda un rato y sale solo con otra animación.

- Debajo del cartel, una barra que se va vaciando como un temporizador. Cuando termina, el cartel se va.
- Con el mouse encima, la cuenta se pausa; al sacarlo, sigue.
- Una cruz lo cierra al instante. El temporizador se cancela bien, para que no queden carteles fantasma ni cierres dobles.
- Colores: verde para lo que salió bien, amarillo para avisos y rojo para errores o cosas importantes.
- Ya existe `AppToast` (`src/components/ui/AppToast.tsx`): un solo mensaje, 3,2 s, sin tono, sin barra ni cruz. Conviene mejorar ese y no hacer otro. Antes de hacerlo, ver qué avisos de la app hoy son texto suelto en la pantalla y cuáles pasan a ser cartel.
- **Decidido el 2026-12-21:** abajo a la derecha. Si salen varios, se apilan, como mucho 3; el más viejo se va primero.
- **Cambiado el mismo día, después de probarlo:** abajo a la derecha tapaba «Cobrar» y el cartel se veía grande. Ahora es más chico y con fondo de color suave; la venta se avisa dentro del panel «Total de la Venta», en el espacio libre arriba de «Total» (no mueve nada al aparecer o irse), y el resto sale arriba al centro, en la franja de arriba.
- Revisar en modo claro y en oscuro.

## Efectivo por digital con recargo (pedido y decidido el 2026-12-21, hecho el 2026-12-21)

Caja → Menú → Ingreso → Efectivo por digital. El local puede cobrarle un porcentaje al cliente por el servicio: si deja $100.000 en efectivo, se le acreditan $95.000 (5% de ejemplo).

- **Dónde se configura:** la sección «Descuentos» pasa a llamarse **«Descuentos y recargos»** y suma un bloque «Efectivo por digital: X%». Lo pueden cambiar cajeras y jefes, con registro de quién, igual que los descuentos.
- **En cada carga:** la ventanita muestra ese % ya puesto; la cajera lo puede cambiar o poner en 0 para esa vez (sugerido, no obligado).
- **Qué escribe la cajera:** el efectivo que deja el cliente. La app muestra «Acreditar $95.000 · recargo $5.000». Al sobre van los $100.000.
- **Hecho:** el importe del ingreso sigue siendo el efectivo del sobre; cada ingreso guarda además el % y el recargo en pesos enteros (lo acreditado = efectivo − recargo). Migración local 0087 (los viejos quedan sin recargo). Viaja en el mismo documento del ingreso y el % con los descuentos del local: sin lecturas de más ni cambios de reglas. Se ve en el Historial y en el detalle del sobre; el cierre y el Resumen siguen contando el efectivo. La ventana pasó a «Descuentos y recargos», a lo ancho.
- **Pendiente si los jefes lo piden:** un total de recargos cobrados en el Resumen. Necesita un dato nuevo en la ficha del turno en la nube y sumarlo a las reglas que la protegen una vez sellada.

## Talones: recordarle a la cajera los talones sin venta de su turno (propuesta del 2026-12-18, sin hacer)

Hoy, cuando una cajera encuentra un talón sin venta del turno de otra, se avisan por el grupo de WhatsApp con los jefes. La que tiene que explicarlo puede hacerlo desde «Controlar talones» (ya funciona), pero la app no se lo recuerda.

- Nada al abrir la app ni al cerrar el turno: al abrir tiene a los proveedores encima y al cerrar ya se quiere ir. Sin temporizadores ni avisos repetidos.
- Propuesta: una franja chica y fija arriba de la caja, solo para la cajera de ese turno: «Tu turno de ayer: 1 talón sin venta · Revisar». No salta ni tapa nada; la toca cuando el negocio está tranquilo y va directo al control. Se va cuando el talón se explica o se resuelve; se puede ocultar por ese día.
- Sale de lo guardado en la PC, sin lecturas de la nube.
- Primero probar unos días con el aviso por WhatsApp; si se olvidan, hacerlo.

## Separar Chorizo Rosca de Chorizo común

Anotado el 2026-12-14, al cargar el balance semanal del 14/12. Hoy «Chorizo Rosca» se carga como Chorizo Parrillero (mismo PLU y precio que el común): mismo producto, solo más grande. Pasó con Morcilla/Morcilla Vasca también. Igual que se hizo con Bola/Cuadrada (mismo precio, PLU distinto para el stock), separar el Rosca con su propio PLU antes de la 1.0, para que el conteo distinga cuánto queda de cada uno.

## 4. Deudas de proveedores: el caso de Oso y dos fallas del saldo (con Opus)

**Qué pasó.** La cajera de la mañana dijo que la deuda con Oso no daba. Unos días antes, el 9/12 a las 12:06, el desarrollador había hecho un ajuste de jefe en el local. Esa mañana el local estuvo un rato sin internet y Oso llevó mercadería. Se revisaron todos los movimientos de Oso en Camarones del 24/11 al 11/12, solo leyendo una copia de la base de la PC de casa.

**Qué se encontró (2026-12-11).**
- La app registró todo bien, también sin internet: cada mercadería tiene su deuda, cada pago y cada venta a cuenta está una sola vez, y no quedó vivo ningún movimiento que debía borrarse. El saldo de la app al 11/12 es **$3.403.162**.
- La diferencia sale del ajuste del 9/12: dejó la deuda en $2.220.206 cuando la app tenía $3.154.036 (−$933.830). Ese número es la mercadería del 9/12 ($2.412.206) menos $192.000. O sea que el ajuste borró los $869.830 que se debían desde el 4/12 (en la app no hay ningún pago a Oso entre el 4 y el 9/12) y descontó $64.000 más que las ventas a cuenta registradas ese día ($128.000).
- Ya había habido un ajuste igual el 25/11: −$255.977 para dejarla en $0.

**Cuaderno contra app (2026-12-12).** El cuaderno de la cajera de la tarde es la referencia. Se comparó desde el 7/12.

| Fecha | Cuaderno | App | Diferencia |
|---|---|---|---|
| 7/12 | Mercadería $692.724, pagada toda; deuda $0 | No está cargada. La app seguía con $869.830 desde el 4/12 | La deuda no cambia; falta el ingreso (stock y pago) |
| 9/12 | Mercadería $2.412.206 − 3 cajones de pollo $192.000 = $2.220.206 | Mercadería $2.412.206 − 2 cajones $128.000. Ajuste de jefe a $2.220.206 | Ninguna después del ajuste |
| 11/12 | Mercadería $2.252.055 − 4 cajones $256.000 − pagó $560.000 → $3.656.261 | Mercadería $1.998.956 − 4 cajones $256.000 − pagó $560.000 → $3.403.162 | **La app tiene $253.099 menos de mercadería** |
| 12/12 | Mercadería $1.339.792 − pagó $4.000.000 → **$996.053** | No está en la copia (si se cargó bien, la app muestra $742.954) | Sigue la misma diferencia de $253.099 |

- **Causa.** El ajuste del 9/12 no fue un error: dejó la app igual al cuaderno. Para el cuaderno, los $869.830 del 4/12 ya no se debían el 7/12, y el 9/12 Oso se llevó un tercer cajón de pollo que no se cargó como venta a cuenta. El desfase de hoy sale de la mercadería del 11/12. El cuaderno tiene pechito dos veces: 44,5 kg por $253.100 y 27 kg por $156.600. En la app se cargó solo el de 27 kg. Falta el primero.
- **Arreglo propuesto.** Un jefe corrige la visita de Oso del 11/12 y le agrega el renglón de pechito que falta, con lo pagado igual ($560.000). Se puede porque el turno es de esta semana; pasada la que viene, ya no. Así quedan bien la deuda, el stock y los costos. La deuda queda en $996.053 (o $996.054, por un peso de redondeo del cuaderno).
- Ojo con ese renglón: en la foto dice 44,5 kg × $5.800 = $253.100, pero la cuenta da $258.100. Es un error de cuenta del cuaderno. Mirar el remito de Oso: si cobró $258.100, la deuda real es $5.000 más que en el cuaderno.
- **12/12, foto de la caja de Camarones sin internet: saldo $1.780.914.** Sin internet, la app suma todo lo que guardó esa PC desde octubre y no usa el saldo de la nube. Por eso ahí el saldo anterior al 12/12 daba $5.184.076, cuando en la nube era $3.403.162: hay $1.780.914 de diferencia. La cajera registró un abono de $3.403.162 (justo el saldo de la nube). Con eso, la nube queda en $0 y esa PC en $1.780.914. **Ninguno de los dos es la deuda real.**
- **12/12, confirmado con la nube y la cajera.** Pagó $4.000.000 y la mercadería de ese día fue $1.339.792 (chorizo y bondiola). En la app quedó así:
  - una visita de Oso con «Asado» a $1, pagada, con $3.403.162 de pago de deuda anterior (lo que la app decía que se debía);
  - un gasto «Otros» con el concepto «oso» por $596.837, que no está ligado al proveedor y no baja la deuda.

  La mercadería real del 12/12 no se cargó. En la nube la deuda quedó en $0 y en el cuaderno en $996.053. La diferencia es el pechito ($253.099) más la mercadería del 12/12 ($1.339.792) menos el pago que quedó en «Otros» ($596.837). Fue un mal uso: lo correcto era cargar la visita real y pagar ahí, o usar «Saldar» en el menú de la caja.
- **Resuelto a mano el 12/12:** con la 0.7.15 instalada, el desarrollador ajustó la deuda de Oso en Camarones a $996.053 (igual al cuaderno). Las visitas del 11 y 12/12 no se corrigieron, así que el stock y los costos de esos días quedan corridos (aceptado). Si el saldo vuelve a desviarse, revisar.
- **Falla vista el 12/12: «No se encontró la visita».** El Historial con «Todos los locales» muestra «Corregir visita» en visitas de otro local, pero el modal (`findVisit` → `listShiftMerch`) solo busca en el local de la sesión. Desde la PC de casa no se puede corregir una visita de Camarones: hay que hacerlo en la PC de Camarones, con un jefe. **Resuelto el 2026-12-13 (sin instalar):** en un turno abierto en otra PC se ocultan todas las correcciones y se avisa en una línea. Que funcione desde cualquier PC quedó en `POST_1.0.md`.
- **Dos PCs, dos saldos (12/12).** En la PC de casa (con la nube) Oso aparece «Sin deuda». En la de Camarones, con el cartel «Sin conexión — sesión guardada localmente», aparece $1.780.914. Esa PC suma sus movimientos guardados desde octubre y no usa el corte de la nube. Para saber de dónde sale ese número exacto hay que leer una copia de la base de esa PC. Es el punto 3 de la tarea técnica, y es grave: la cajera puede pagar o ajustar con un saldo falso. Propuesta: sin internet, mostrar el último saldo que llegó de la nube más lo que esta PC todavía no subió, y avisar que es «a confirmar».
  - **Ya con internet, «Saldar» en Camarones sigue mostrando $1.780.914** (después de 7 s en «Consultando datos»). Confirmado con la copia de la base y el registro de esa PC (12/12 a la noche):
    - Todos los movimientos de Oso de esa PC subieron: no hay nada pendiente.
    - La suma de todos los movimientos que esa PC guarda da $1.780.914 desde el **22/10**: el ingreso del 22/10 ($1.370.947) y un cargo suelto de $409.967 sin nota, a las 09:34, justo después de un ajuste a $0 por ese mismo monto. Para la nube esos $1.780.914 ya no se deben (el 24/11 el saldo de la nube era $0). Falta ver en la nube qué los saldó; eso es trabajo del desarrollador, no de los jefes.
    - El registro dice, a las 20:01: «No se pudo leer el saldo compartido… the client is offline». La lectura a la nube falló, y `providerBalanceFromSources` mostró la suma local **sin avisar**.
    - El saldo en vivo (`startDebtBalanceLiveSync`) **nunca se prende para las cajeras**. Se prende en el login de jefe (`IPC.LOGIN` con rol admin) y en `LOGIN_CASHIER`, pero no en el ingreso actual de cajera (`IPC.LOGIN` → `select-store`). En esa PC, el 12/12 no arrancó ni una vez. Por eso cada consulta de saldo va a la nube (lenta) y, si falla, cae a la suma local.
    - A las 19:32, la sesión sin internet se cortó con «Sesión offline revocada { outcome: 'invalid' }» y pidió volver a entrar. Revisar por qué dio `invalid` y no `upgraded`.
  - **Arreglado en código el 12/12 (falta probar en las PCs, sin commit):** saldo en vivo para la cajera al elegir el local (y al volver internet si entró sin conexión); lectura a la nube con 4 s de límite; sin respuesta, último saldo confirmado guardado en la PC más lo pendiente, con aviso «Saldo sin confirmar»; «Saldar deuda» sí registra el pago sin internet (es un hecho, no depende del saldo); «Ajustar deuda» (ahora calcula la diferencia la PC) y compensar no se hacen sin saldo confirmado; si un jefe ajusta mientras la caja de un local no se conecta hace más de 30 min, «Ajustar deuda» avisa (cada caja avisa su conexión cada 15 min en `ops/connection-<local>`, sin cambiar reglas); la sesión sin internet solo se corta por cuenta deshabilitada o contraseña cambiada. Migración 0081. Detalle en NOVEDADES «En preparación».
  - Pedido original — **Arreglo a planificar (Opus):** prender el saldo en vivo también para las cajeras; si la nube no contesta, no usar la suma local de toda la historia sino el último saldo conocido de la nube más lo pendiente, con aviso «saldo sin confirmar»; poner tiempo límite a la lectura; y que «Saldar», «Ajustar deuda» y el historial no dejen mover plata con un saldo sin confirmar.
  - Hasta arreglarlo, en Camarones: no usar «Saldar» con Oso ni «Ajustar deuda», y pagar según el cuaderno. Las correcciones de visitas sí se pueden hacer (no dependen del saldo que se ve), pero conviene esperar al arreglo para poder controlar el resultado.
- Ideas que salen del caso (decidir si van): ~~buscador en Proveedores~~ (hecho); avisar cuando un gasto «Otros» lleva el nombre de un proveedor («¿Es un pago a Oso? Usá Saldar»).
- Esto sube la prioridad del punto 3 de la tarea técnica de abajo: el saldo sin internet no es «algo menor», puede estar corrido en millones y llevar a pagar mal o a ajustar mal.
- Sueltos, para la cajera: la mercadería del 7/12 no está en la app, y el tercer cajón del 9/12 tampoco. Si ese cajón se cobró como venta común, en la caja de ese turno habrá una diferencia de $64.000. Esta PC no tiene las ventas de Camarones, así que no se pudo ver.
- No se sabe por qué la app tenía $869.830 al 4/12 y el cuaderno $0 al 7/12. Hace falta la página del cuaderno del 4 al 6/12. Puede ser un pago a Oso hecho fuera de la app. Ya no cambia el saldo.

**Tarea técnica (no causó lo de Oso, pero puede dar el mismo síntoma).** El saldo compartido es «saldo acumulado» (los movimientos de hace más de 5 días) más lo nuevo:
1. **(Hecho en código el 12/12, sin commit: la subida no toca lo que ya está en la nube y la pantalla cuenta por hora de llegada. Falta desplegar el celu junto con las PCs.)** **La pantalla y el acumulado no deciden igual qué es «nuevo».** La pantalla mira la fecha en que se hizo el movimiento. El acumulado mira la hora en que llegó a la nube. Una PC que sube algo varios días tarde lo deja escondido unos 5 días, y después aparece de golpe; si en ese tiempo un jefe ajusta, el saldo queda corrido. Un movimiento que se vuelve a subir cambia su hora de llegada: la pantalla lo esconde, pero el acumulado lo suma otra vez. Lo de «no recontar un cargo que ya está en el corte» (26/11) solo atrasa ese doble conteo. Pasa en proveedores y en fiados.
   - Propuesta: al subir un movimiento, si ya existe en la nube, no se toca (una lectura por movimiento subido). Después, la pantalla cuenta todo lo que llegó después del corte, sea de la fecha que sea, igual que el acumulado.
2. **(Hecho en código el 12/12, sin commit.)** **Editar o borrar un gasto de proveedor sin internet.** El borrado del movimiento viejo en la nube se intenta una sola vez y no se reintenta. Si falla, quedan el viejo y el nuevo, y la deuda sale más alta. Propuesta: anotarlo en la PC y reintentarlo hasta que salga, como el resto de lo que se sube.
3. **(Hecho en código el 12/12, sin commit: ahora usa el último saldo confirmado y avisa.)** Menor: mientras la caja no recibió el saldo de la nube (al abrir o sin internet), muestra la suma de lo que tiene esta PC, que puede estar incompleta. Se corrige sola al conectarse.

No hace falta cambiar reglas de la nube.
