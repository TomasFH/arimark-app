# Después de la 1.0

Esta es la única lista de lo que queda para más adelante. Si hay que decidir qué hacer después del corte, se lee este archivo y ningún otro.

`PLAN.md` guarda el diseño largo de algunas de estas deudas (sobre todo DT-06 y el stock). No es una segunda lista: si una tarea no está acá, no está pendiente.

## Resumen

- **Aspecto tipo SaaS.** El Resumen de hoy se deja. Después se le puede dar profundidad, borde fino, número grande, etiqueta chica e icono por tarjeta, en claro y en oscuro, con la paleta que la app ya tiene. No copiar stock, crecimiento, clientes ni gráfico por hora: esos datos no existen. Pantallas: `SummaryScreen` de la PC y del celu, y `SummaryCharts`.
- **Cajas, ocultas.** El bloque no se muestra. El código y `shiftCloseBox` siguen. Casi ninguna caja va a decir «cerró bien» por el redondeo de pesos. Antes de volver a mostrarlo hay que decidir una tolerancia, o el estado miente. No borrar la cuenta al retomar.
- **¿La caja dio bien o mal? (propuesta 2026-12-08, sin decidir si va antes o después de la 1.0; mañana no).** El desarrollador quiere que en el Historial (turno por turno), en el detalle del turno y en el resumen que se ve al cerrar la caja, se sepa de un vistazo, sin leer números, si la caja dio bien o mal. Hoy se muestra la diferencia y nada más, porque un faltante de $500 o $1.000 no preocupa y un número fijo envejece con la inflación (hace 5 años $1.000 era mucho). Propuesta:
  - **Margen en porcentaje de lo que suele manejar la caja del local**, no en pesos fijos ni del turno solo. Por ejemplo 0,05 % de la mediana del efectivo esperado de los últimos 20 turnos cerrados de ese local (unas dos semanas). El desarrollador dice que hoy un faltante o sobrante de $0 a $1.000 no preocupa y que más de $1.000 sí; el 0,2 % de la primera propuesta daba $4.000 y le pareció mucho, sobre todo para faltantes. En Camarones (2/12 al 6/12) la mediana del efectivo esperado dio unos $1.850.000: con 0,05 % el margen es de unos $925, que coincide con lo que él dice. Un día malo de $300.000 sigue con el margen del local (el desarrollador marcó ese hueco el 2026-12-08: con el porcentaje del turno solo, un mal día achicaba el margen a $600). Mediana y no promedio: un día raro no la mueve. Se acomoda sola con la inflación, porque lo que maneja la caja sube con los precios. Sin historia (local nuevo, primeros turnos), se usa el efectivo del propio turno. El porcentaje lo pueden cambiar los jefes en un ajuste, pero no hace falta tocarlo cada año.
  - **Antes de codear, revisar la cuenta con datos del local.** Mirado el 2026-12-08 desde la PC de la casa (copias de las fichas del Resumen): de 34 turnos cerrados de Camarones, solo 9 (del 22/10 y del 2/12 al 6/12) tienen lo que quedó y lo que se entregó; los anteriores se cerraron con una versión que no guardaba «quedó». Con esperado = apertura + efectivo + aportes + efectivo por digital − gastos (la cuenta del Resumen), 4 dieron dentro de ±$1.500 (−1.493, −775, −985, +301) y 5 dieron entre $5.000 y $12.500 (3/12 mañana −12.481, 3/12 tarde +5.439, 4/12 mañana +11.138, 5/12 mañana +11.776, 6/12 mañana −8.176; positivo = faltó). Puede ser real o que esa cuenta no sea igual a la de la pantalla de cierre (`CloseShiftScreen` usa `cashInHand` del proceso principal). Comparar con lo que vio la cajera al cerrar esos turnos antes de mostrar colores: si el estado no coincide con lo que se vio en la caja, miente.
  - **El margen se calcula al cerrar y se guarda en la ficha del turno.** Lo calcula la PC que cierra, con los turnos de su local que ya tiene (cero lecturas a la nube). Así el estado de un turno viejo no cambia con el tiempo (con la mediana de hoy, todos los turnos de hace un año darían «bien») y las otras PC y el celu lo leen de la ficha. Al codear, revisar si las reglas de Firestore dejan subir el campo nuevo de la ficha: puede hacer falta publicarlas.
  - **Tres estados, y el número siempre al lado:** «Dio bien» (dentro del margen, gris neutro con tilde), «Faltó» (más que el margen, rojo) y «Sobró» (más que el margen, ámbar). Sobrar no va en verde: también es un error (una venta sin cargar, un vuelto mal dado) y el verde invita a festejarlo.
  - **Descartado:** un monto fijo en pesos (hay que acordarse de actualizarlo); el porcentaje del turno solo (un día malo achica el margen); y un margen sacado de las diferencias de cierres anteriores (si las cajas suelen dar mal, lo malo pasa a ser normal). Ojo, no confundir: lo que se mira del historial es cuánta plata maneja la caja, no cuánto le suele faltar.
  - **Dónde va la cuenta:** `shiftCloseBox` (`packages/shared`), que hoy dice `matched` solo si da exacto al peso. Sumarle el margen y un estado `over` / `short`. Esfuerzo moderado: la cuenta ya existe; falta el ajuste del porcentaje y la etiqueta en el Historial, el detalle del turno y el resumen del cierre. Con eso, el bloque «Cajas» del Resumen se puede volver a mostrar.
- **Cobros de fiado y deuda de ahora en el celu.** En la PC se ven. En el celu dicen «pendiente» a propósito: no hay forma barata de pedirlos por local y fechas, y no se baja el libro entero. No reemplazarlos por cero.
- **Fecha de fiado en el celu.** El celu copia `dueDate` al leer los eventos (`fetchCustomerDebtEvents` y `fetchAllCustomerDebtEvents` en `apps/mobile/src/lib/adminFirestore.ts`) y lo manda en `null` al cobrar, al cancelar y al abrir un cliente con saldo (`DebtsScreen`). No muestra «vence» ni «Fecha acordada». Tratarlo junto con el resto del celu: la fecha se lee en hora de Argentina, no por UTC.
- **Ficha mensual, PDF y rango libre.** Desde el 2026-12-08 el Resumen se elige en un calendario («Día / Semana / Mes», al pasar el mouse se pinta lo que abarca) y con flechas, hasta unos dos años para atrás. El mes es el del calendario, del 1 al último día. Un PDF para mandarlo, un año entero o un rango libre (del 10 al 25) quedan para cuando alguien los pida. No sellar el mes antes: un «sin anotar» se congelaría.
- **Avisos del Resumen que se pueden tocar (decidido 2026-12-08: después de la 1.0).** «1 turno quedó afuera…» y «8 ingresos de media res sin precio no suman» solo dicen cuántos son. Idea: al tocarlos se despliega la lista (qué turnos, qué ingresos) y cada uno lleva a su lugar: el turno, a su detalle en el Historial; la media res sin precio, a Mercadería, donde el jefe pone el precio. Hace falta que el Resumen devuelva cuáles son (hoy devuelve solo la cuenta) y que el Historial y Mercadería abran directo en un turno o un ingreso.

## Reglas ya publicadas, sin probar en el celu

- **Carnicero, cajera y admin en el celu (2026-11-20).** Las reglas nuevas ya están en la nube: un carnicero no entra a los datos operativos y la cajera y el admin sí. No se probó en un teléfono. Hay que revisarlo porque el celu lee Firestore directo, sin pasar por la PC. Si el carnicero sigue viendo Pedidos, la regla no lo está frenando. Si la cajera o el admin, con la sesión que ya tenían abierta, dejan de cargar Pedidos o Fiados, la regla les cerró la puerta y hay que volver a las del 19. En la PC de los dueños el Resumen sí se probó ese día: fiado del período en 0 y «No hay transferencias pendientes.»

## El celu (decidido 2026-12-01)

La 1.0 es la PC. El celu queda para después de la 1.0, y quizás para más adelante que la 1.1. Mientras tanto no se trabaja en el celu. Lo que se hizo en la PC y algún día va a tener que llegar al celu:

- **Corregir un turno cerrado.** En la PC el historial del turno muestra «Correcciones (N)»: corregir el cierre, anular ventas, agregar una venta olvidada, gastos y visitas. El celu no las muestra. Como mínimo, que las lea.
- **Fiados con quién y por qué.** En la PC cada movimiento dice quién lo hizo, y cancelar una deuda pide motivo. Revisar que el celu muestre las dos cosas y que también pida el motivo.
- **Saldar deuda.** En la PC se ve de entrada a quién le debe el local, y al escribir se busca en todos los locales.
- **Caja en vivo.** En la PC la caja dice «$… en caja» y al tocarla muestra la cuenta. Los ingresos son solo Aporte y Efectivo por digital (ver «Sobre aparte en el celu»).
- **Comprobantes al corregir o anular una visita**, con el saldo con el proveedor antes y ahora.
- **Fiados como tablero.** En la PC, Fiados es una tabla con filtros Deben, A favor y Todos, un buscador que encuentra también a los que están al día, y la ficha del cliente al lado. El Resumen muestra los 5 que más deben y lleva a Fiados.
- **Mes del Resumen y calendario.** Desde el 2026-12-08 la PC usa el mes del calendario (del 1 al 30/11) y elige el período en un calendario. El celu sigue con la lista vieja y con el mes de los lunes (las semanas cuyo lunes cae en el mes: noviembre = 02/11 al 06/12, con `summaryPeriodQuery` y `summaryMonthStep`). Hasta pasarlo, «Noviembre» no da lo mismo en la PC que en el celu.
- **A cuenta de proveedor** y **visitas corregidas**: ya anotados más abajo.

## Caja y celu

- **La misma caja en la PC y en el celu (DT-06).** Si se corta la luz con el turno abierto en la PC, el celu sigue ese turno. Al volver la luz, la PC retoma esas ventas y no abre otra caja. Hoy son dos turnos. El cómo está en `PLAN.md`, sección DT-06.
- **POS del celu, más viejo que el de la PC.** Funciona. El rediseño es visual, con Impeccable, sobre las pantallas del celu. No clonar la PC.
- **Sobre aparte en el celu.** En la PC el motivo `sobre_aparte` no entra en la caja. El celu sigue leyendo un motivo desconocido como aporte (`adminFirestore` y `CashInjectModal`). Tratarlo con el resto del celu para que no lo sume como si hubiera entrado. Además, desde el 1/12 la PC ya no ofrece el «Efectivo por digital» viejo que entraba a la caja: ese nombre ahora es el sobre aparte. El celu todavía lo ofrece y lo suma a la caja; alinearlo cuando se trabaje el celu.
- **Entrega parcial en el celu (0.7.2).** En la PC, un jefe puede llevarse plata de la caja durante el turno. Se guarda en la tabla local `shift_cash_deliveries` y viaja dentro del turno en la nube (`partialDeliveries`). Al cerrar, la PC la suma a `deliveredAmount` y `closingCash`; el celu no la conoce. Si un turno con entregas parciales se cierra desde el celu, el celu no la suma. Enseñarle a leerla y mostrarla cuando se trabaje el celu.
- **Fiar el resto.** En un cobro en efectivo que no cubre el total, un botón chico abre el fiado con ese pago ya cargado. No tiene que salir solo por tipear de menos.
- **Varios tickets en una venta.** La venta no cuenta cuántos tickets físicos entraron al carrito. Más adelante, un entero `ticketCount`, 1 si no se indica otra cosa. No hace falta el control en la caja todavía.
- **Cliente especial en el cobro.** El selector está oculto. Los acuerdos se ven en el menú. Mostrarlo en el POS queda para después.
- **Asistencia.** La UI está pausada.
- **Contador de billetes durante el turno (pedido 2026-12-08).** Hoy el conteo de billetes solo aparece al abrir y al cerrar la caja. La cajera tiene que poder usarlo en cualquier momento del turno, como una herramienta del Menú, no como botón de la barra lateral. Se reusa la grilla del conteo (`BillCountGrid`) en una ventana que se abre desde el Menú de la caja. Decidido: **cuenta y compara con «en caja»** («Te sobran $X» / «Te faltan $X»), porque darse cuenta a mitad de turno es mejor que al cierre. Si no cierra, sugerir qué revisar (señas, gastos, ingresos o cobros de fiado sin anotar). Falta decidir si ese conteo queda guardado como control o se descarta al cerrar la ventana. Al abrir caja tampoco hace falta separar billetes. Puede hacerse antes de la 1.0 si hay un hueco.
- **Separar al cerrar lo que se entrega y lo que queda (pedido 2026-12-08).** Solo para el cierre. Se cuenta todo una vez, como hoy, y después se dice qué billetes van a los jefes y cuáles quedan de cambio. El caso difícil: hay $1.050.000, se entrega $1.000.000 en billetes de $20.000 y $10.000, pero un par de billetes de $10.000 quedan en la caja. Propuesta para charlar antes de construir:
  1. **Contar todo** con la grilla de siempre.
  2. **Elegir cuánto queda de cambio** (por ejemplo $50.000, o lo que se suele dejar en ese local). La app arma sola la entrega desde el billete más grande para abajo y deja los chicos en la caja.
  3. **Ajustar fila por fila.** Cada billete muestra dos números: «Entrego» y «Queda», con botones para pasar un billete de un lado al otro. Ejemplo: «$10.000 · 22 billetes → entrego 20 · quedan 2». El total contado no cambia; solo cambia de montón.
  4. Abajo: «Entregás $1.000.000 · Queda $50.000». Eso completa solo los campos de entregado y de lo que queda, y el detalle de «Queda» es lo que la próxima cajera espera encontrar al abrir.
  Otra forma, por si a las cajeras les resulta más natural: separar físicamente los dos montones y contar cada uno en su columna. Se puede ofrecer esa como segunda opción. Ver cómo encaja con la entrega parcial durante el turno (`shift_cash_deliveries`) y con los billetes que espera la apertura siguiente.

## Mercadería, stock y catálogo

- **Stock de bolsas (anotado 2026-12-01).** Los dueños quieren saber cuántas bolsas debería haber, para que salte si se dan sin cobrar. Las bolsas vienen en unidades fijas, así que el control puede ser exacto (la carne no). El proveedor de bolsas es un proveedor más: a veces se le queda debiendo. Trae las bolsas con otros nombres que los del catálogo (bolsa chica, mediana, grande): hace falta decir qué renglón del proveedor es qué producto del catálogo, y cuántas trae cada paquete. Entra con el stock.
- **Stock (Fase 8).** No es la 1.0. El libro de ingresos ya guarda las visitas. La charla con el carnicero ya se hizo. El diseño, revisado el 2026-12-03, está en `docs/STOCK_DOMINIO_FUNCIONAL.md` (con lo que ya existe en la app y el orden propuesto); `PLAN.md` tiene el resumen.
- **Pagar una media res después.** Hoy la visita de media res no genera gasto ni deuda. Un pago posterior es otro flujo.
- **Editar el catálogo en el celu.**
- **Rollback masivo de precios (FEAT-CAT-03).** El historial de un precio ya existe. Volver atrás una lista entera, no.
- **Aviso de balanza conectada.** La detección en caliente ya está. Un indicador visible, o un reintento en el modal de cargar el catálogo del instalador, queda para después. No rehacer la detección.

## Plata que no es una pantalla nueva

- **Ganancia de verdad.** No hay costo de cada corte vendido contra el precio del ticket. No mostrar un «vendió menos gastos» como si fuera ganancia. La lectura de caja y de venta está en `PLAN.md`, «Caja y ganancia».
- **Aguinaldo.**

## Pedidos del desarrollador (anotados 2026-12-04)

- **El peso que calcula la caja sale mal cuando la balanza cobró otro kilo (diagnosticado 2026-12-08).** El código del ticket de la balanza trae el PLU y el importe, no el peso. La app saca los kilos con importe ÷ precio de lista. En la carga manual por kilo pasa lo mismo: al escribir el total, la app recalcula el peso con el precio de lista. Si la balanza cobró con otro kilo (precio especial tipeado en la balanza, precio de la balanza sin actualizar, promoción), el total queda bien pero el peso que muestra la app es otro. Ejemplo: el ticket dice 0,500 kg a $20.000/kg = $10.000, la lista de la app dice $19.000/kg → la app muestra 0,526 kg. Además, como peso × lista da justo el total, no aparece «precio cambiado». Propuesta: en la carga manual, si la cajera escribió el peso y después el total, no tocar el peso; calcular el kilo como total ÷ peso y marcarlo «precio cambiado» si no es el de lista. En el ticket escaneado, mostrar el peso como estimado y dejar corregirlo con el peso del papel, que también lo marcaría. Confirmar con el desarrollador cuando vuelva a pasar, con el ticket a mano.

- **Empleado eliminado que bloquea uno nuevo con el mismo nombre.** En Admin Hub → Empleados, si se eliminó a «Horacio» y se crea otro «Horacio», la app pide restaurar el viejo y no deja crear uno limpio. Eliminar hoy no borra: lo deja en «eliminados» para poder restaurarlo. La decisión se tomó con Cursor y no está claro por qué. Al retomarlo, primero leer a fondo el código (alta, baja, restaurar y el chequeo de nombre repetido), entender qué protege (historial de turnos, vales y liquidaciones que apuntan a ese empleado) y recién ahí proponer. El desarrollador quiere mantener que no haya dos empleados activos con el mismo nombre; lo que no le gusta es no poder empezar de cero.
- **Crear la contraseña de cajeras y empleados.** Hoy el mail de invitación lleva a una página en blanco con un solo campo para la contraseña nueva. Mejor: hacerlo dentro de la app la primera vez (escribe su email, se comprueba que está invitado y elige la contraseña), o al menos que la página del link se vea cuidada (marca, explicación, repetir contraseña, aviso de error). Decidir el camino con el desarrollador antes de construir.
- **Ver lo que se abre.** En toda la app, cuando una tarjeta, fila o bloque se estira y lo nuevo queda fuera de la pantalla, desplazar solo lo necesario para que se vea entero. Ejemplo: Admin Hub → Historial de turnos → un turno con ingresos → tocar un aporte; con cierto zoom, lo que se abre queda cortado abajo. Hacerlo una vez, junto con `CollapseReveal` (DESIGN.md, «Movimiento — estirar»), no pantalla por pantalla.

## Deuda técnica del código (anotada 2026-11-29)

No la ve la cajera. Hace más fácil que un error nuevo pase sin aviso. En orden de prioridad:

1. **Revisión de tipos de las pantallas en rojo.** `pnpm typecheck` corta en el renderer con 7 errores viejos (`BagsPanel`, `lib/bags.ts` y cuatro tests; el de `CashierScreen` se arregló el 2026-12-04), y por el `&&` ni llega a revisar el proceso principal. Mientras siga en rojo, un error nuevo no se distingue de los viejos. Arreglar los 8 y dejarlo en verde. Va primero porque es la red que ataja a todo lo demás.
2. **ESLint no arranca.** Falla al cargar `eslint.config.js` (no encuentra `@eslint/js` y avisa que falta `"type": "module"`). Volver a dejarlo corriendo, sin `--max-warnings` relajado.
3. **El mismo tipo escrito dos veces.** `DebtEventRow` está en `electron/ipc/debts.handler.ts` y en `src/types/hw-api.ts`. Que haya uno solo y el otro lo importe. Revisar si pasa lo mismo con otros tipos del IPC.
4. **Migraciones a mano.** AGENTS.md dice que se generan con Drizzle Kit, pero `drizzle/meta` solo tiene el snapshot de `0000`, así que `db:generate` no arma bien la siguiente. Desde hace meses se escriben a mano y se prueban en `migrations.test.ts`. Decidir: o se regenera el snapshot y se vuelve a Drizzle Kit, o se cambia la regla de AGENTS.md por «a mano, con test». Es la última porque hoy no rompe nada.
5. **Los tests escriben en el log de la app instalada.** Las pruebas de copias de seguridad dejan renglones `carniceria-backup-test` en `%APPDATA%\@carniceria\desktop\logs\main.log`, que es el log de producción de la PC. Que en los tests `electron-log` escriba en otro lado.

## Fiados entre locales (pasado de la tanda B2, 2026-11-29)

- **Ver los fiados de los dos locales y cobrar en uno la deuda del otro.** Es posible, pero muy raro. El diseño está en `PLAN.md`, «Plan de la tanda B2», pasos 3 y 4: la cajera elige la cuenta, la plata entra en su caja, la deuda baja en el local del cliente y el Resumen suma el cobro donde entró la plata. La columna `debt_events.cash_store_id` ya existe (migración `0066`) y queda vacía hasta entonces. Hasta ese momento, un cobro guarda el local de la cuenta y el turno de la caja, como hoy.

## Visitas corregidas en el celu (2026-11-29)

- **El celu no muestra la marca «Corregida» o «Anulada».** La PC guarda en la visita quién la corrigió, el motivo y cuánto era antes (`revisedByName`, `revisionReason`, `originalJson`, `voided`). El celu ya lee los totales corregidos, y una anulada le llega sin renglones y en $0, pero sin la marca. Agregarla cuando se trabaje el celu.

## Lo que quedó afuera de la tanda B (2026-11-29)

- **A cuenta de proveedor combinado con otro medio.** Hoy la venta va entera a cuenta. Pagar una parte en efectivo y el resto a cuenta, más adelante.
- **Corregir un turno de otra PC.** Las correcciones de un turno cerrado usan las ventas y los gastos que están en esta PC. Un turno cerrado en la otra PC se corrige en esa PC.
- **Correcciones en el Resumen.** El Resumen muestra la ficha sellada. Las correcciones de un turno cerrado se leen en el historial de ese turno, no como una línea del Resumen.
- **El celu y las ventas a cuenta de proveedor.** El celu no conoce esa forma de pago: la muestra como un medio desconocido. Tratarlo con el resto del celu.
- **Ventas anuladas antes del 29/11.** Hasta el 29/11 anular una venta en la caja no la volvía a subir a la nube: la nube la seguía viendo vigente. Desde ese día sí. Las anuladas antes quedaron vigentes en la nube; si molestan en el Resumen, hay que reenviarlas a mano.
