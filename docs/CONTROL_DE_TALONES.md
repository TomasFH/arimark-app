# Control de talones — plan (2026-12-10)

Pedido del desarrollador el 2026-12-10. Incluye sus respuestas del mismo día. Amplía el renglón «Control de tickets contra el papel» de `docs/POST_1.0.md`. Antes de codear hay que cerrar las **preguntas abiertas** del final.

## Qué se quiere

1. **Buscador de ventas por monto**, para no buscar los tickets a ojo.
2. **Saber en la caja qué productos vinieron en qué ticket.** Pasa muy seguido que una clienta traiga dos tickets o más y se cobren juntos. Lo más común es una bolsa o un maple que se pidió después.
3. **Control de talones con el lector**, turno por turno:
   - **Verde:** coincide.
   - **Amarillo:** parecido; la cajera confirma.
   - **Rojo:** no aparece.

   Al final, la lista de lo que quedó sin resolver.

## Decidido el 2026-12-10

- **La app informa lo que está registrado.** Si alguien no carga algo o elige mal el medio de pago, la app informa mal, pero es un error de la persona, no de las cuentas. No se agregan funciones para errores raros; si uno se vuelve costumbre, se revisa (2026-12-10).
- **Quién controla qué:** casi siempre una cajera controla la caja de **otra**. La de la mañana controla la tarde del día anterior, la de la tarde controla la mañana. Lo normal es hacerlo durante su propio turno, pero también se puede hacer fuera de turno. **El turno que se controla casi siempre ya está cerrado.**
- **Dónde (decidido el 2026-12-10):** en el Menú de la caja, «Controlar talones», que abre directamente el **turno anterior de ese local** y deja elegir otro. También desde el detalle de un turno en el Historial, igual que las correcciones. Los jefes, desde el Historial.
- **Por turno.** El control es de un turno; lo hace quien lo hace, y queda anotado quién fue.
- **Varios tickets en una venta: se escanea el total de cada ticket** al terminar sus productos (decidido el 2026-12-10, parte 2).
- **Casi siempre en la PC del local**, que ya tiene las ventas: cero lecturas. Excepción muy rara: desde la PC de un jefe, para revisar un turno que dio muy mal. Tiene que funcionar también ahí, leyendo de la nube las ventas de ese turno solo esa vez.
- **Se espera un talón para todas las ventas, pedidos incluidos.**
  - **Bolsas.** Lo esperado es que vengan en un ticket: junto con otros productos, o en un ticket aparte si la clienta se olvidó de pedirla. Pero la cajera también puede cargarlas con «Añadir bolsas (F7)». La app maneja los dos casos: la bolsa escaneada es parte de su ticket, y la de F7 no está en ningún ticket, así que no se le pide talón.
  - Si la cajera se olvidó de escanear un ticket, lo cobra con «Otros» (PLU 999) escribiendo el total. Esa venta se compara igual con su talón.
- **Lo parecido va en amarillo hasta que la cajera confirme.** Al confirmar pasa a verde con una nota que pone la app, no la cajera. Por ejemplo: «Diferencia de $2 por el redondeo de la balanza».
- **Escaneado doble:** la pregunta no se acepta con Enter. Mientras está abierta, lo que lee el lector no hace nada.
- **El resultado se guarda en el turno.** Los jefes lo miran solo si algo dio mal.
- **Si no se hizo el control**, el detalle del turno dice «Talones sin controlar» y en la lista no aparece nada.
- **El control se interrumpe seguido.** Son unos 80 talones por turno y llegan clientas. Tiene que quedar como borrador, como el gasto o el pedido, y no perder nada de lo ya revisado (ver parte 3, «Borrador»).
- **Al revisar una coincidencia, la cajera ve el detalle de la venta** para comparar con el papel (ver parte 3, «Qué muestra un amarillo»).
- **Error de dedo al escribir** (10.380 en vez de 10.830): no se trabaja aparte. La pantalla final muestra juntos los talones sin venta y las ventas sin talón, y marca las cargadas a mano, que es donde ese error se ve a simple vista.

## Los códigos (confirmados con tickets reales del 8/12 y del 9/12)

**Kretz.** El ticket tiene dos partes separadas por una línea de asteriscos.

- **El talón** (arriba, la parte chica) queda en el local. Dice cuántos artículos van, los kilos de lo pesable y el total. Trae **un solo código: el del total**, que es `20` + `999` + importe de 7 números + control.
  - Ejemplo: `2099904315165` = $431.516. El papel dice $431.516,70 y 6 artículos.
  - El código no dice cuántos artículos son.
- **La parte de la clienta** trae el código de cada producto y, abajo, el mismo código del total.

**Systel.** La copia 1 es de la clienta y la copia 2 queda en el local. Las dos son iguales: un código por producto y el del total al final, que es `22` + 2 números de artículos + importe de 8 números + control.

- Ejemplo: `2206001755071` = `22` · `06` artículos · `00175507` = $175.507 · `1` de control.
- **Supuesto:** que esos 2 números son la cantidad de artículos sale de un solo ticket, que dice «ARTICULOS: 6». Confirmarlo con otro ticket de distinta cantidad.

**Redondeo.**

- **Kretz:** cada producto viaja truncado y el total se trunca una sola vez. Por eso **el talón da igual o más que la suma de los productos, y la diferencia es menor que la cantidad de productos.**
  - Ticket del 9/12: da exacto. La suma de los 6 productos es 431.516 y el talón dice 431.516, porque un solo producto tenía centavos.
  - Ticket del 8/12: $1 de diferencia con 3 productos.
- **Systel:** cada producto se redondea al peso (2,205 kg × $4.300 = $9.481,5, cobrado $9.482) y el total es la suma de lo redondeado. **Da exacto siempre.** Ticket del 8/12: los 6 productos suman 175.507 y el talón dice 175.507. Un talón de la Systel parecido pero no exacto no es redondeo: es otra cosa.

**Descuento por efectivo.** El total guardado de la venta ya tiene el descuento, y el talón no. Siempre se compara con la suma de los productos.

## Parte 1 — Buscador

**Hecho el 2026-12-11** (en preparación, sin instalador). La cuenta está en `packages/shared/src/saleTickets.ts`; la usa también el control.

- Va en la lista de ventas de un turno: «Consultar turno» → Ventas para el turno abierto, y el detalle del turno en el Historial para uno cerrado.
- La cajera escribe el monto. Primero salen las ventas exactas y después las de hasta $10 de diferencia.
- Cada venta muestra el monto del ticket y lo cobrado: «Ticket $50.343 · cobrado $45.309 (10 % efectivo)».
- Una venta con varios tickets se encuentra también por el monto de cada ticket (parte 2).

## Parte 2 — Varios tickets en una venta (decidido: escanear el total)

**Hecho el 2026-12-11** (en preparación, sin instalador). La caja lee el total, junta los productos, revisa la suma y guarda con la venta el código de cada total (`sales.tickets_json`), y en cada línea su balanza y su ticket (`sale_items.scale_source`, `sale_items.ticket_no`; migración 0078). Las bolsas del botón quedan como `bag_button`. Las tres cosas viajan con la venta a la nube; las reglas no validan esos campos, así que no hubo que cambiarlas.

**El problema.** Hoy la venta guarda un solo total. Si entraron un ticket de $40.500 y otro de $10.000, se guarda $50.500, y en el control ninguno de los dos talones aparece. Si aparece, es por casualidad: otra venta de $10.000.

**Propuesta del desarrollador:** tildar productos en el carrito y decir de qué ticket son (1, 2, 3). Funciona, pero:

- es trabajo extra en cada venta con varios tickets;
- depende de que la cajera se acuerde qué producto venía en qué papel;
- con 3 tickets se complica.

**Decidido (2026-12-10): escanear el total de cada ticket al terminar sus productos.** El código del total está abajo de la parte de la clienta, en las dos balanzas.

- La app junta los productos escaneados desde el último total y los cierra como «Ticket 1 · 3 productos · $40.500».
- **Revisa la suma en el momento.** Si coincide (o es el redondeo de la Kretz), queda tildado. Si no, avisa: «La suma da $30.500 y el ticket dice $40.500: falta escanear algo». Así un producto olvidado se ve en la caja, no al final del día.
- **Cómo sabe qué productos van con cada total.**
  - **En el orden normal no hace falta ninguna cuenta.** La cajera escanea los productos de un ticket, después su total, y después los del siguiente. Lo escaneado entre un total y el anterior es de ese ticket.
  - **Si escanea todos los productos y después los totales,** la app busca qué productos suman cada total (en la Kretz, con el margen del redondeo), y prefiere siempre una suma exacta.
  - **Si hay dos maneras de separarlos** (por ejemplo, dos productos distintos de $10.000), elige una y marca esa venta «separada por la app». **No cambia el control:** el talón se compara con el código del total guardado, no con los productos. Lo único que podría quedar mal es qué producto se muestra en cada ticket en el detalle.
  - **Si no hay ninguna manera de que sume**, avisa en el momento.
- **Lo escrito a mano** (Manual o «Otros») entra en el ticket abierto. Lo de «Añadir bolsas (F7)» nunca entra en un ticket.
- **Si no escanea el total, funciona como hoy:** todo es un solo ticket, y el control prueba combinaciones (parte 3).
- **Se guarda el código del total de cada ticket.** El código de abajo de la parte de la clienta es el mismo que el del talón (ticket del 9/12: `2099904315165` en los dos). En el control, ese talón coincide **exacto** con su ticket, aunque el papel diga unos pesos más que lo cobrado (en la Kretz, por el redondeo). El amarillo queda solo para los tickets a los que no se les escaneó el total. Lo vio también el desarrollador el 2026-12-10: es la razón principal para escanear el total.
- **Costo:** un escaneo más por ticket y el cambio de costumbre.

**El 999 y la Kretz.** El código del total de la Kretz lleva `999` en el lugar del PLU, el mismo número que «Otros». Según el desarrollador (2026-12-10), «Otros» no está en las Kretz: se escribe solo en la caja. Mientras eso siga así, todo código `20999…` es un total y no hay choque.

**Riesgo encontrado el 2026-12-10.**

- Desde el 9/12 «Otros» tiene precio $0 para que viaje entre PCs, y la carga a la Kretz manda los productos con $0 (`kretzSync.handler.ts` solo saltea los que no tienen precio).
- **Ya entró:** el desarrollador cargó las Kretz después del 9/12, así que el 999 debe estar en las balanzas. A los carniceros no se les dijo que existe.
- Si un carnicero lo usa, esa línea imprime un código igual al de un total, y la caja hoy **lo ignora sin avisar** (`CashierScreen`: `if (!ticket) return`). Se cobraría de menos.
- **Arreglado el 2026-12-10** (en preparación, sin instalador): la carga a la Kretz nunca manda el 999, porque es su código de suma. No hizo falta cambiarle el número a «Otros».
- **Sacarle el precio a «Otros» no sirve.** Sin precio deja de viajar a las otras PCs, que es por lo que se le puso $0. Además, no lo borra de la Kretz: la app hoy solo agrega y sobreescribe PLUs.
- **Para que desaparezca de las Kretz** hace falta que la app sepa borrar PLUs (pedido no prioritario, anotado en `docs/POST_1.0.md`) o borrarlo a mano desde iTegra.
- **Mientras tanto,** si la cajera escanea los totales (parte 2), una línea de «Otros» se tomaría como un total que no cierra con la suma, y la app avisaría. Ya no pasaría en silencio.

## Parte 3 — Control de talones

**Hecho el 2026-12-11** (en preparación, sin instalador). La comparación está en `packages/shared/src/talonControl.ts` y la ventana en `TalonControlModal`. El borrador se guarda en la tabla local `talon_controls` (migración 0079) y el resumen sube al turno como `talonControl` al tocar «Terminar». Las reglas no hubo que cambiarlas: `talonControl` no es un campo de plata de la ficha. La forma de pago «Sin saber el medio» (`unknown`) ya existe, y la venta olvidada la usa si no se elige otra.

**Quedó pendiente:**
- ~~La línea «Sin saber el medio» en el Resumen.~~ Hecho el 12/12: cada corrección de un turno cerrado guarda cuánto movió en la plata, y el Resumen lo suma encima de la ficha sellada, sin reescribirla. Lo cargado sin saber el medio va en su línea. «Cambiar forma de pago» se quitó: se anula la venta y se carga de nuevo.
- **El celu** muestra «Sin saber el medio» como un medio desconocido; queda para cuando se trabaje el celu.
- **Venta de varios tickets en amarillo (revisado en el código el 2026-12-17).** Al probar el control, un talón de una venta de 2 tickets salió amarillo con «Coincide con una parte de los productos de esa venta: dos tickets cobrados juntos», y la cajera no tiene cómo saber si es esa venta: no puede sumar de memoria los productos.
  - **Así funciona, no es un error:** ese aviso sale solo cuando la venta **no tiene los totales escaneados** al cobrar (la cajera escaneó los productos pero no el total de cada ticket). La app ve la venta como un solo bloque de productos y busca cuáles suman el talón; por eso es amarillo. Cuando el talón de la otra parte aparece, también sale amarillo («parte»).
  - **Con los totales escaneados** (parte 2), cada ticket es aparte: el talón coincide en verde por el código del total o por el monto exacto de su ticket, y el otro ticket queda esperando su talón («Ventas sin talón»). Ahí no sale el aviso de «una parte».
  - **Propuesta, sin decidir:** que el amarillo de «una parte» diga qué productos forman ese talón (resaltados en la lista de la venta) y cuánto falta: «Este talón serían Asado y Vacío ($40.500). Falta otro talón de $10.000». Y que el texto aclare la causa: «La venta no tiene los totales escaneados». Para eso, `matchTalones` tiene que devolver los productos elegidos de la parte (hoy solo devuelve la venta).
  - **Verificado el 2026-12-17** con `apps/desktop/scripts/contar-tickets.mjs` (solo lectura de la nube): Amelie, 16/12 mañana y tarde, 135 ventas y **ninguna** con totales escaneados; Jaz, 17/12 mañana, 63 de 69 con totales (10 con 2 o más). Los dudosos del control del 16 vinieron de la carga, no de la app. Primero: enseñarle a Amelie a escanear los totales. La mejora del aviso sigue como propuesta, de menor prioridad. Pendiente aparte: ver si «Controlar talones» abierto desde otra PC usa las ventas de la nube.
- ✅ **Explicar un talón sin venta (pedido 2026-12-17, hecho el mismo día, sin instalar).** Antes solo se podía «Deshacer el último», y un rojo que después se entendía (un ticket anulado que nadie tiró) quedaba para siempre. Ahora cada rojo tiene «Explicar»: motivo obligatorio de una lista (Ticket anulado, Escaneado por error, Otros) y nota opcional. El talón no se borra: pasa a «Explicados», con quién y cuándo, y deja de compararse con las ventas. «Quitar explicación» lo devuelve a rojo. El nombre lo pone el proceso principal; una explicación ya guardada conserva el suyo. Viaja dentro de `talonControl` de la ficha (`explained` y problemas `explained`), sin reglas nuevas ni migración (el borrador es JSON). Una PC vieja ignora los explicados en la lista y en los números.
- **«Terminar» (charlado el 2026-12-17):** se queda como está. Un control sin terminar se retoma otro día como si siguiera abierto; la app no bloquea nada por eso y el Historial dice «En curso».
- ✅ **Desplazamiento en los dudosos (pedido 2026-12-17, hecho el mismo día, sin instalar):** la fila se ubica debajo del encabezado fijo (lector y aviso): centrada si entra, y si no, con su comienzo justo debajo (`src/lib/talonScroll.ts`). Antes: al escanear un talón dudoso, la lista baja hasta la venta pero queda un poco corrida hacia abajo: no se ve el comienzo de la fila (el total de la venta), solo el detalle expandido. Tiene que quedar a la vista la fila entera desde arriba, para saber de qué venta habla el aviso.

Se abre «Controlar talones» para un turno, desde el Menú de la caja o desde el Historial. Es una ventana que escucha al lector. Lo que se escanea ahí no va al carrito.

Para cada talón se busca entre los tickets del turno que todavía no tienen talón (ventas confirmadas, no anuladas).

- **Verde:** coincide exacto con un ticket de la venta (parte 2) o con la suma de los productos de una venta.
- **Amarillo:** algo parecido, a menos de $10.
  - Entra el redondeo de la Kretz.
  - Entra también un talón que coincide con una parte de los productos de una venta: dos tickets cobrados juntos sin separar.
  - **Qué muestra un amarillo:** lo que trae el talón al lado de la venta candidata, para comparar con el papel.
    - **El talón:** monto y marca, y en la Systel cuántos artículos.
    - **La venta:** hora, monto del ticket, **cantidad de productos** y la lista de productos con sus montos.
    - **Si la venta vino en varios tickets:** «Esta venta vino en 2 tickets: $40.500 y $10.000», y cuál de ellos sería este talón.
    - En la Kretz, la cantidad de artículos no viaja en el código, pero está impresa en el talón («06 ART.»): la cajera la compara a ojo con la de la venta. En la Systel la compara la app.
  - **Cómo se responde:** «Es esta» y «No es», o las teclas **S** y **N**. El lector manda solo números y Enter, así que no las puede tocar sin querer. **Enter no hace nada.**
  - **No frena:** se puede seguir escaneando y resolverlo después desde la lista.
  - **«Es esta»:** pasa a verde con la nota automática.
  - **«No es»:** la app ofrece la siguiente venta más parecida, si hay. Si no hay, va a rojo. No vuelve a ofrecer la misma pareja.
- **Rojo:** no hay nada a menos de $10.

**Otras reglas:**

- **Cada talón se compara con su balanza:** uno de la Kretz, con productos de la Kretz; uno de la Systel, con los de la Systel. Para eso, desde ahora la caja guarda de qué balanza vino cada producto. Las ventas viejas se comparan con todo.
- **En la Systel, la cantidad de artículos del código** ayuda a elegir entre dos ventas del mismo monto.
- **Un talón, una venta.** Con 3 ventas de $10.000 (huevos) se esperan 3 talones de $10.000. No importa cuál se marca. Con 2, queda una venta sin talón; con 4, sobra un talón.
- **Escaneado doble.** El talón no trae número de ticket, así que la app no puede saber si es el mismo papel.
  - Si ya están todas las ventas de ese monto, abre una pregunta: «Ya están las 3 ventas de $10.000. ¿Escaneaste este talón dos veces?», con «Sí, sacarlo» y «No, es otro talón».
  - Ningún botón queda elegido de entrada y **Enter no responde**. Mientras está abierta, el lector no hace nada.
  - Propuesta: al responder, si se escaneó algo mientras tanto, avisa «Mientras estaba la pregunta escaneaste 2 talones y no se contaron. Volvé a escanearlos».
- **Código de un producto en vez del total** (`20` con otro PLU, `23` o `21`): avisa «Ese es el código de un producto. Escaneá el del total».
- **Se puede deshacer el último.**

**Al terminar:** la app vuelve a acomodar todo para que quede la mayor cantidad posible en verde, porque el orden en que se escanearon puede haber tapado una coincidencia exacta. Después muestra:

- **Talones sin venta** (rojo): un ticket que no se cobró, o que se cobró sin registrar.
- **Dudosos sin resolver** (amarillo).
- **Ventas sin talón**, con una marca en las cargadas a mano.

**Borrador.** Cada talón escaneado se guarda en el momento en la PC.

- Cerrar la ventana es pausar: al volver sigue directo donde quedó, aunque se haya cerrado la app (desde el 2026-12-17 ya no pide tocar «Seguir controlando»).
- Hay **un solo control por turno**. Volver a abrirlo es seguir o corregir ese mismo, no empezar otro.
- A la nube va solo al tocar «Terminar», como resumen.
- Si se termina y después aparece otro talón, se puede reabrir, agregarlo y volver a terminar. El resumen guardado se actualiza.
- **El modo tiene que ser obvio.** Con la ventana del control abierta, el lector escribe ahí y no en el carrito.
  - **La app distingue por el formato del código.** Total: Kretz `20999…`, Systel `22…`. Producto: Kretz `20` con otro PLU, Systel `23` o `21`.
  - Si se escanea un producto, avisa «Esto es un producto, no un talón. ¿Llegó una clienta? Pausá el control para cobrar». Al cobrar se escanean primero los productos, así que el aviso salta enseguida.
  - **Lo que no puede saber** es si un total es de un talón de la pila o del ticket de una clienta que está ahora en la caja: el código es el mismo. Si pasa, esa venta todavía no existe y el talón queda en rojo. Cuando la venta se cobra, el reacomodo del final lo encuentra. Si después se escanea también el talón de la pila, salta la pregunta del escaneado doble.

**Talones sin venta: anotarlos como venta (decidido el 2026-12-10).** Un ticket que no se anotó es mejor cargarlo, aunque sea solo con el total, que dejar que la caja dé un sobrante grande. Si después aparecen los kilos o los productos, mejor todavía. Y cuanto antes, mejor: durante la jornada antes que después.

- **Si es de su propio turno** (todavía abierto): lo cobra como una venta más. Con los productos si los tiene, o con «Otros» y el total.
- **Si es del turno que está controlando** (ya cerrado): desde el talón rojo, «Cargar como venta olvidada». Abre lo que ya existe en las correcciones de un turno cerrado («Agregar venta olvidada»: monto, forma de pago y motivo) con el monto ya puesto. Queda anotado quién la cargó.
- **La forma de pago es opcional** (decidido el 2026-12-10). La corrección puede ser al día siguiente, y la cajera puede no acordarse. No se tiene que trabar por eso.
  - Al lado del campo, una pista: «Revisá el posnet (débito, crédito, QR) y las transferencias. Si no está ahí, seguramente fue efectivo».
  - **Efectivo:** suma al efectivo esperado de ese turno. **Débito, crédito, QR o transferencia:** suma en ese medio.
  - **«No sé», o sin elegir:** va a una categoría aparte, **«Sin saber el medio»**: plata que entró sin saber cómo. Suma en lo vendido, pero no en el efectivo esperado ni en lo digital.
  - **La caja lo pone al lado de la diferencia** (decidido el 2026-12-10): «Sobran $10.500. Hay $10.000 sin saber el medio: si fue en efectivo, la diferencia queda en $500».
  - **Si después aparece el medio** (por ejemplo, en el posnet), se puede cambiar, y queda anotado quién lo cambió (decidido el 2026-12-10; va a pasar poco).
- **«Agregar venta olvidada» es solo para turnos cerrados** (decidido el 2026-12-10). Si la cajera se da cuenta durante su turno, la cobra como una venta más (Manual → «Otros» → importe → forma de pago). El cobro normal no lleva «No sé»: si no se acuerda, elige el que le parece.
- **Talón que el lector no lee** (código roto o borroso): se escribe el monto a mano y se compara igual.

## Dónde lo ven los jefes

Se guarda en el turno:

- quién lo hizo y cuándo;
- cuántos talones, cuántos verdes, dudosos y rojos, y cuántas ventas sin talón;
- la lista de lo que dio mal, con monto y hora. No se guarda cada talón verde.

Dónde se muestra:

- **Lista del Historial de turnos:** una marca solo si algo dio mal, como «Talones: 2 sin venta» (rojo) o «2 dudosos» (ámbar). Si todo dio bien, no se muestra nada.
- **Detalle del turno:** un bloque «Control de talones» con el resumen. Si hubo problemas, las listas se despliegan. Si no se hizo el control, dice «Talones sin controlar», solo en el detalle (supuesto).
- **Lecturas y escrituras:** una escritura por control, dentro de la ficha del turno. Al codear, revisar si las reglas dejan subir ese campo.

## Para el código

- `packages/shared`: leer el código de un talón (Kretz `20999…`, Systel `22` + artículos + importe) y decir marca, importe y artículos, o «es un producto». Reusar `verifyEan13CheckDigit`, `KRETZ_SUM_PLU` y `SYSTEL_SUM_PREFIX`.
- `packages/shared`: la comparación como función pura, con tests de:
  - los huevos repetidos;
  - el redondeo del 8/12;
  - los dos tickets de las fotos (Kretz 431.516, Systel 175.507);
  - dos tickets en una venta;
  - el escaneado doble;
  - la Systel exacta;
  - el código de producto.
- Migración local:
  - en `sale_items`: de qué balanza vino cada producto (Kretz, Systel, escrito, botón de bolsas) y a qué ticket de la venta pertenece;
  - el total escaneado de cada ticket.

  Tiene que viajar con la venta a la nube. Revisar las reglas.
- **Hoy las bolsas de «Añadir bolsas (F7)» se guardan como si vinieran de un ticket** (`priceOrigin: 'ticket'`, porque no son manuales). Hay que distinguirlas desde ahora. En las ventas viejas no se puede.
- Se compara con la suma de `sale_items.subtotal` (sin las bolsas del botón), nunca con `sales.total`.
- «Sin saber el medio» es una forma de pago nueva en `sale_payments` (hoy: `cash`, `debit`, `wallet`, `credit`, `provider`). Revisar las reglas de Firestore (pueden validar la lista), el Resumen (una línea aparte) y el celu (la va a mostrar como un medio desconocido; queda para cuando se trabaje el celu). `addClosedShiftSale` hoy exige `method`.
- **Revisar cómo escucha la caja al lector.** Mientras la ventana del control está abierta, nada de lo escaneado puede caer en el carrito.

## Preguntas abiertas

Ninguna por ahora.
