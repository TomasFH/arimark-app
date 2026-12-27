# Novedades de la app

Qué cambió para las cajeras y los jefes, versión por versión. No es documentación técnica: es «antes pasaba esto, ahora se puede esto otro».

Lo más nuevo va arriba. Mientras se trabaja, lo que todavía no está instalado se anota en «En preparación». Cuando se arma el instalador, esa sección pasa a ser la versión nueva.

---

## En preparación

### Para los jefes

- **El precio de las medias reses se carga desde el Resumen.** Antes había que entrar a Mercadería recibida, abrir el día y después la visita. Ahora, en Resumen → Mercadería → Medias reses o Delantero, cada entrega tiene «Cargar precio»: se abre una ventana chica con la entrega, se escribe cuánto se pagó y muestra a cuánto sale el kilo. Tocando un precio ya cargado se cambia. Sigue sin salir de la caja.
- **El Resumen avisa cuando falta un precio.** Antes decía en letra chica que esas entregas no sumaban. Ahora, debajo de «Ventas menos compras y gastos», avisa que el número real es menor, con un botón que lleva a cargarlos. Al cargarlos, el número se corrige en el momento. También avisa por el delantero.

### Mercadería recibida

- **Las visitas a la izquierda y el detalle a la derecha.** Antes era una tabla a todo el ancho que se iba abriendo hacia abajo. Ahora se ve la lista de la semana por día, y al tocar una visita se ve al lado la deuda, lo que entró, lo que se pagó y los productos. «Ver cuenta» sigue estando.
- **Se nota qué visita no tiene el precio.** A los jefes les aparece «Falta el precio» en la lista, y lo cargan en el detalle.

- **Se ven los kilos de lo que vino en bolsas.** Antes decía solo cuántos envases. Ahora dice «3 bolsas · 15 kg».

### Registrar gasto (visita de un proveedor)

- **Bolsas, cajas y paquetes, además de cajones.** Antes, si el proveedor traía bolsas de patitas, había que cargarlas como cajones. Ahora se elige cómo vino y se pone cuántos kilos trae cada una: «3 bolsas × 5 kg = 15 kg». El precio sigue siendo por bolsa, como en la boleta. Si no se saben los kilos, se guarda igual y dice «Faltan los kilos».
- **Más claro cómo se anota el peso.** Antes las opciones eran «Sin pesar», «Cada cajón» y «Peso total». Ahora, en lo que se vende por kilo, dicen «Todas iguales» (los kilos de la etiqueta), «Una por una» y «Peso total» (un solo peso para todas). Lo que se vende por unidad sigue con «Sin pesar».
- **La próxima visita ya lo trae puesto.** Se recuerda por proveedor cómo vino y cuántos kilos traía. Si cambia, la app pregunta si lo recuerda.
- El pollo en cajones se carga como siempre.

### Mercadería entre locales

- **El producto se elige de la lista.** Antes se podía escribir cualquier nombre. Ahora tiene que ser uno del catálogo, así se sabe exactamente qué se mandó. Los envíos ya cargados siguen igual.

### Conteo de stock

- **Se puede anotar que no queda nada.** Antes, poner 0 era lo mismo que dejarlo vacío: no se sabía si no quedaba o si nadie lo había contado. Ahora 0 dice «No queda», y vacío dice «Sin contar».
- **Los conteos se ven desde cualquier PC.** Antes quedaban solo en la PC donde se contó. Ahora, al finalizarlo, se sube solo, y los jefes lo ven en Stock → Historial de conteos. Sin internet se guarda igual y se sube cuando vuelve. Los borradores no se suben, y los conteos hechos con versiones anteriores quedan en su PC.
- **Entran muchos más productos en la pantalla.** Antes se veían dos a la vez en un monitor chico; ahora, ocho. Cada producto va en un solo renglón, y con Enter se pasa al siguiente sin usar el mouse. Las filas alternan de color, como en el Catálogo. Para sumar varios pesos se escribe la cuenta en el mismo campo (12,5+2,3) o se toca «+», y al lado se ve cuánto da.
- **Mirar no es corregir.** Antes, si un jefe abría un conteo terminado y lo cerraba sin tocar nada, quedaba como editado por él. Ya no.

### Otros

- **Copia de seguridad todos los días.** Antes la app solo guardaba una copia al actualizarse. Ahora guarda una por día en la PC, sola: al abrir la app y al cerrar cada turno. Quedan las últimas 10. No hay que hacer nada.
- **Los kilos de 1.000 para arriba se guardan bien.** Antes, si se cargaban 1.250 kg en una visita, la app guardaba 1,25 kg. Y si se escribía 1250 y se borraba el último número, quedaba 1,25 en lugar de 125.
- **El aviso para cerrar la app siempre queda adelante.** Antes, con otra ventana abierta, podía quedar tapado. Además, con un cobro abierto, el Enter para cerrar la app también podía confirmar ese cobro. Ahora, mientras está el aviso, las teclas no llegan a lo de atrás.
- **Texto del icono del escritorio.** Antes, al pasar el mouse, mostraba palabras técnicas. Ahora dice solo «App de gestión para carnicerías».

---

## 0.9.0 — instalador armado el 23 de diciembre de 2026

### Tamaño de pantalla

- **Se elige un tamaño en lugar de un porcentaje, en toda la app.** Antes, el zoom agrandaba todo, también los espacios, y las pantallas se cortaban. Ahora se elige Chico, Normal, Grande o Muy grande y crece sobre todo la letra. Las cajeras lo cambian en Menú → Ajustes; los jefes, en la tuerca. Cada usuaria tiene el suyo en cada PC. Ctrl + y Ctrl − pasan al siguiente o al anterior, y Ctrl 0 vuelve a Normal.
- **El zoom que tenía cada una pasa solo al tamaño más parecido.** Por ejemplo, 190 % pasa a Muy grande y 140 %, a Normal. Quien nunca lo cambió arranca en Normal, que se lee como antes al 140 %. La pantalla de ingreso queda igual.
- **En un monitor chico, Muy grande no aparece.** No entra bien: quien lo tenía elegido ve Grande. En un monitor más grande vuelve a Muy grande.
- **Pedidos, Registrar pedido y Abrir turno ya no se cortan.** Antes, con letra grande en un monitor chico, la lista de pedidos se corría para el costado y no se veía el total. Ahora entra entera, y los nombres largos ocupan dos renglones.
- **Lo mismo en el resto de la app.** En Mercadería recibida se leen el proveedor y el local; en Mercadería entre locales, el producto y cuánto llegó; en Catálogo y Empleados, el nombre completo; en Historial y Resumen, los textos que terminaban en puntos suspensivos.
- **Los avisos y saldos se leen bien en claro y en oscuro.** Antes, algunos tenían colores pensados para un solo modo, como «Ajuste» en la cuenta del proveedor o «Saldo a favor».

### Teclado

- **Escape vuelve a la pantalla anterior.** Antes había que tocar «Volver». Ahora la tecla Escape hace lo mismo en las pantallas que tienen «Volver» arriba a la izquierda y en Cerrar caja, para las cajeras y para los jefes. Si hay una ventana abierta, primero la cierra. Si se está escribiendo en un campo, el primer Escape sale del campo y el segundo vuelve.

### Caja

- **Los botones van en un solo renglón.** Antes había títulos y botones repartidos en varios. Ahora Vaciar, Poner en espera, Bolsas y Manual están juntos arriba de la lista, y queda más lugar para los productos.
- **Los nombres largos se leen mejor.** Antes compartían el renglón con las etiquetas «manual» y «precio cambiado». Ahora el nombre usa todo el ancho y las etiquetas van abajo.
- **La carga manual va en una fila.** Antes ocupaba varios renglones. Los importes se calculan igual.
- **El total siempre se ve entero.** Si es muy largo, se achica un poco en vez de cortarse.
- **La venta cargada ya no se pierde al ir a otra pantalla.** Antes, si había productos cargados y se entraba a «Cerrar caja», Historial, Mercadería recibida o Entre locales, al volver la venta estaba vacía. Ahora, al volver, sigue todo como estaba.
- **Ticket sin PLU: la misma ventanita que el precio especial.** Antes, al elegir el producto de un ticket sin PLU, la app calculaba los kilos con el precio de lista; si el carnicero había tipeado otro precio en la balanza, los kilos quedaban mal (la plata sí daba bien). Ahora, al elegir el producto se abre «Precio de esta venta», la misma ventana del PLU de precio especial, con el precio de lista ya puesto. Si coincide con el del papel, Enter; si no, se escribe el precio por kilo del ticket y los kilos salen bien. «Cancelar» deja la línea sin producto, como antes.
- **Si hay un ticket sin producto, Cobrar explica por qué no se puede.** Antes, al apretar F1 se repetía el mismo texto en un recuadro rojo. Ahora sale un aviso arriba.
- **«Asignar producto» se ve más grande y en rojo.** Al intentar cobrar sin producto, el carrito baja solo hasta el primero que falta, lo marca y pone el cursor ahí. Antes había que buscarlo a mano.
- **Las flechas mueven el carrito.** Antes, al bajar con las flechas, el producto marcado podía quedar fuera de la vista.

### Cobrar venta

- **Las formas de pago van arriba, con color.** Quedan siempre a la vista, y el total está al lado del título.
- **Cobro dividido dice desde cuánto efectivo hay descuento.** Antes decía cuánto quedaría si se pagaba todo en efectivo, y no era el caso. Ahora dice, por ejemplo, «10% de descuento desde $ 54.000 en efectivo». Si no se puede llegar, no aparece.
- **El descuento por efectivo se explica mejor en Cobro dividido.** Antes decía «10% sobre $ 66.667» y no se sabía de dónde salía ese número. Ahora dice «$ 60.000 en efectivo pagan $ 66.667 de la compra · Descuento por efectivo: $ 6.667». Con el botón «?» se ve la cuenta: el descuento es solo por la parte en efectivo y lo digital se paga completo.
- **Al cobrar un pedido, todo lo pagado en efectivo lleva el descuento si llega al mínimo, también la seña.** Antes, la seña en efectivo solo contaba si el resto también se pagaba en efectivo con «Efectivo». Ahora cuenta igual en Cobro dividido y cuando el resto se paga con débito, billetera o crédito. Por ejemplo, en una compra de $ 100.000 con $ 60.000 de seña en efectivo, el resto en débito son $ 33.333; antes eran $ 40.000. La seña y el efectivo de ahora se suman para llegar al mínimo. Además, si la seña era digital, antes no había ningún descuento; ahora lo lleva lo que se paga en efectivo: con $ 20.000 de seña digital y el resto en efectivo se cobran $ 72.000 en lugar de $ 80.000. La parte digital se paga completa, y los fiados siguen sin descuento.
- **Si la seña ya cubre todo, el cobro se puede confirmar.** Antes daba error.
- **Aviso al poner un descuento a mano en Cobro dividido.** Antes se aplicaba sin avisar que también baja lo que se paga con medios digitales. Ahora pregunta con dos botones grandes, «Sin descuento» y «Con descuento», cada uno con lo que se va a cobrar, y dice cuánto efectivo más hay que pedir para que el descuento salga solo. Con el botón «?» se ve por qué cambia el precio, con la cuenta de esa venta. Si se aplica, queda una línea en rojo que lo recuerda. Las cuentas son las mismas de siempre.
- **En Cobro dividido, el botón que completa el monto es igual de alto que los campos.** Antes era más bajo.
- **La nota aparece al tocarla.** Antes el campo estaba siempre abierto. Si cambió un precio y falta explicarlo, el botón se ve rojo y dice «¿Por qué cambió el precio?». No obliga a escribir.

### Proveedores

- **La cajera puede consultar a cualquier proveedor.** Antes, para saber si se le debía algo había que entrar a «Saldar deuda» o buscar una visita. Ahora está en Menú → Consultas → Proveedores, con todos los proveedores, también los que están al día. Abre en el local donde se trabaja y arriba se puede elegir otro. Si ese local le debe, aparece «Saldar deuda», que paga con la plata de la caja, igual que desde el Menú. Corregir una deuda sigue siendo de los jefes.
- **Si un jefe salda una deuda estando en la caja, la app pregunta de dónde sale la plata.** Antes nunca se descontaba de la caja. Ahora elige «De esta caja», que la descuenta del turno, o «De afuera», que no la toca. Desde el panel de los jefes pregunta solo si ese jefe tiene una caja abierta, y dice de qué local es. Si no tiene ninguna, no pregunta y no toca ninguna caja.
- **«Saldar deuda» muestra cuánto queda debiendo.** Antes decía «Resta pagar» y no bajaba al escribir el pago. Ahora se descuenta mientras se escribe.
- **«Registrar pago» ya no se pone verde al pasar el mouse.** Queda en un rojo más oscuro, como los demás botones. También en Sueldos, Conteo de stock y Productos.
- **La pantalla Proveedores aprovecha todo el ancho.** Antes, cada proveedor se abría como una fila que se estiraba hacia abajo y el resto de la pantalla quedaba vacío; para ver la cuenta había que abrir una ventana. Ahora la lista está a la izquierda y, al tocar un proveedor, su cuenta aparece a la derecha, con los movimientos, el saldo por local y los botones de saldar, registrar y ajustar. Editar, compensar entre locales y eliminar están en el menú de arriba de la cuenta.
- **Buscador de proveedores.** Arriba de la lista se busca por nombre o por teléfono. Mercadería recibida sigue abriendo la cuenta en una ventana, como antes.

### Resumen

- **Mercadería, más ordenada.** Antes, Medias reses, Delantero, Pollo, Sebo y huesos y lo de Entre locales eran recuadros sueltos, cada uno de un tamaño distinto. Ahora, arriba hay una tarjeta por cada uno, todas iguales, con su total; al tocar una, abajo se ve su tabla a todo el ancho, con una fila por cada ingreso (en las medias, con el peso de cada una y el precio). Lo pendiente y los movimientos entre locales quedan juntos en «Entre locales». Desde la pestaña Resumen, «Pendientes entre locales» abre directo esa tarjeta.
- **Gastos se ve de entrada.** Antes había que tocar «Ver detalle de gastos» para ver la lista. Ahora, al entrar a Gastos, arriba están el total y cuánto se fue en Mercadería, Sueldos, Vales y Otros gastos, cada uno en una tarjeta del mismo tamaño; abajo, la lista por día (con el total de cada día) y, al costado, «En qué se fue», una sola lista de mayor a menor: el proveedor si lo hay y, si no, el concepto (flete, limpieza…), con los sueldos y los vales juntos. Tocar una tarjeta deja solo esos gastos; en Sueldos y Vales se ve cada persona.
- **Gastos: cada panel se desplaza solo.** Antes se movía toda la pantalla junta; ahora las tarjetas quedan fijas y el detalle y «En qué se fue» se recorren por separado. La fecha del día que se está mirando queda siempre arriba, como en Historial de turnos.
- **Notas largas en Gastos.** Si la nota no entra, termina en puntos suspensivos; al tocarla se abre un cuadrito con el texto entero.
- **Fiados: un solo número desde el principio.** Antes, «Fiado nuevo» y «Cobros del período» mostraban un número al abrir y otro distinto después de tocar «Ver fiado del período». Ahora no hay botón: al entrar a Fiados dice «Leyendo…» un momento y aparece el número completo (con los cobros sin turno incluidos). Arriba se ve grande el total de fiados de hoy; abajo, el período como una cuenta (+ fiado nuevo, − cobros y cuánto subió o bajó la deuda) y, al costado, «Los que más deben» con barras.

- **Los filtros ocupan un renglón.** Antes, el local y el período se llevaban buena parte de la pantalla. Ahora van en una sola línea y queda más lugar para lo de abajo.
- **Se ven los kilos de todas las medias.** Antes, si una visita traía muchas medias, los pesos se cortaban. Ahora se ven todos, en un recuadro gris aparte, para no confundirlos con el total de kilos.
- **Letra más grande en Mercadería, Gastos y Fiados.** Antes las listas se leían chicas al lado de las tarjetas. Ahora la letra es más grande sin tocar el zoom y los nombres largos usan dos renglones si hace falta.

### Cerrar caja

- **Todo a la vista, en dos paneles.** Antes era una columna angosta en el medio y había que bajar. Ahora, a la izquierda, lo que pasó en el turno; a la derecha, la entrega, cuánto queda en la caja y las notas, con los botones siempre visibles.
- **El contador de billetes aparece solo si se pide.** Antes ocupaba media pantalla aunque no se usara. Ahora se abre con «Contar billetes».
- **Se puede sumar en «Queda en la caja».** Antes había que hacer la cuenta aparte. Ahora se escribe `45000+12000+3500` y la app pone el resultado.

### Contador de billetes

- **La cantidad y el monto van juntos.** Antes había que elegir «Por cantidad» o «Por monto». Ahora cada billete tiene los dos campos: se escribe uno y el otro se completa solo. También se puede sumar (`10+2`), y Enter pasa al billete siguiente. Es igual en Cerrar caja, Abrir turno y el Menú.

### Abrir turno

- **El contador aparece solo si se pide.** Antes ocupaba media pantalla y, si no se contaba, preguntaba si la caja estaba vacía. Ahora alcanza con el cambio inicial; en su lugar se ve lo que dejó el turno anterior. Si se cuenta, el total pasa solo al cambio inicial.

### Caja cerrada

- **Dice de quién fue el turno.** Antes decía solo «Turno mañana». Ahora también aparece el nombre de quien cerró, y sale en la imagen.
- **Se ve enseguida si la caja dio bien.** Antes, al terminar de cerrar el turno salía una ventana angosta con unas 25 líneas iguales. Ahora ocupa toda la pantalla: a la derecha, en grande, si dio bien, faltó o sobró, con la cuenta debajo; a la izquierda, el resto del turno en tarjetas. Está toda la información de antes.
- **La imagen del cierre se copia sola.** Antes había que sacar la captura a mano. Ahora, al aparecer «Caja cerrada», queda copiada, lista para pegar en WhatsApp. Reemplaza lo último que se haya copiado.
- **«Entrega» en lugar de «A los dueños».** «Entregado al cerrar» es lo que se entrega en ese momento; «Total entregado» suma también las entregas parciales y el efectivo por digital.

### Historial de turnos

- **El detalle se lee de un vistazo.** Antes había tres tarjetas grandes y casi vacías, y para ver las ventas había que bajar. Ahora una sola tarjeta muestra lo vendido, cómo dio la caja y los talones.
- **«Ver detalle» muestra la caja como una suma.** Con cuánto se empezó, qué entró, qué salió, el efectivo esperado y cuánto faltó o sobró. Ahora también aparecen los cobros de fiado en efectivo.
- **Todas las pestañas se ven igual.** Antes Ventas, Gastos, Fiados, Señas y Vales tenían cada una su estilo.
- **«Dio bien» va en verde.** Antes era gris. «Sobró» sigue en amarillo y «Faltó» en rojo.
- **«Controlar talones» es un botón arriba a la derecha.** Antes era un texto chico que se pasaba por alto.
- **«Corregir cierre» se abre en una ventana aparte.** Antes los campos aparecían en medio del detalle.
- **La etiqueta corregida queda al lado de «Corregido:».** Antes podía caer al renglón de abajo.

### Pagar sueldos

- **Los empleados a la izquierda y el elegido a la derecha.** Antes era una ventana angosta con todos uno abajo del otro. Ahora se ve el sueldo, los vales, el neto y el botón para pagar. Si tiene muchos vales, se ven los 3 más nuevos y un botón muestra todos.
- **«Anular pago» se ve mejor en modo oscuro.**
- **Los botones dicen «Semana anterior» y «Semana siguiente».** Antes eran solo dos flechas. Ya no está «Actualizar»: al abrir la ventana se lee siempre lo último.

### Registrar pedido

- **La ventana se abre a lo ancho.** Antes era angosta, con todo en una columna y mucho para bajar. Ahora, a la izquierda, quién y cuándo retira; a la derecha, los productos (con cuánto suma cada uno) y el total.
- **La seña y la nota aparecen al tocarlas.** Antes estaban siempre a la vista. Ahora se toca «+ Seña» o «+ Nota»; en la seña se elige el medio y se escribe el monto.
- **Ya no está la casilla «Pedido prioritario».** No se usaba. Los pedidos ya marcados siguen igual.
- **«Crear pedido» dice qué falta.** Antes el botón quedaba apagado sin explicar. Ahora lleva al dato que falta y lo marca en rojo.
- **Con seña y nota abiertas entra todo sin bajar.** Con tres o más medios de seña puede aparecer la barra.

### Empleados

- **La lista y la ficha en la misma pantalla.** Antes la ficha se abría como otra ventana encima. Ahora la lista está a la izquierda, con buscador, y la ficha al costado.
- **Si falta un dato al guardar, lo marca en rojo y lo explica.**
- **En la ficha solo se mueve la lista de vales.** El sueldo queda fijo arriba y «Eliminar» abajo. Antes se veían como mucho 30 vales, empezando por los más viejos; ahora están todos, con el último arriba.
- **«Dar acceso al celular» no aparece por ahora.** Tampoco se pide el email al crear un carnicero.
- **Filtro por local.** Quien trabaja en todos los locales aparece en cualquiera. Si se busca a alguien de otro local, lo avisa y ofrece «Ver todos».

### Gestión de locales

- **Ocupa toda la pantalla, con una tarjeta por local.** El margen de la caja está en su propio recuadro, «Para todos los locales».
- **«Crear local» dice qué falta.** Antes, sin nombre, el botón quedaba apagado sin explicar.

### Ventanas

- **Todas tienen el mismo gris de fondo en modo oscuro.** Antes, Saldar deuda, Conteo de stock y Catálogo de productos se veían más claras que el resto.

### Consultar turno

- **Aportes, Efectivo por digital, Señas, Vales y Entregas parciales se ven como Gastos.** Antes cada pestaña tenía su propio estilo. Ahora todas muestran la hora a la izquierda, el nombre en negrita, un dato y el importe a la derecha, y el total arriba.
- **Señas, Vales y Entregas parciales se abren al tocarlas.** Antes, un pedido largo quedaba cortado y no se podía leer. Ahora se ve entero, con cuánto se pagó con cada medio, los productos de cada vale y quién lo cargó.
- **El Historial de turnos usa los mismos renglones.**
- **Al abrir una fila ya no se repite lo mismo.** Antes, la nota o el concepto aparecían dos veces. Ahora la nota está debajo del nombre, también en Gastos; si es larga, al abrir la fila se lee entera ahí mismo. Abajo solo aparece lo que falta saber.
- **Lo último aparece arriba en todas las pestañas.** Antes, solo Ventas y Gastos de Consultar turno iban así; las demás, y todo el Historial de turnos, empezaban por lo más viejo.
- **Solo se abre lo que tiene algo más para mostrar.** Antes, algunas señas se abrían vacías. Ahora, si no hay nada más que contar, la fila queda fija y sin flecha. Si el pedido es largo y no entra, se abre para leerlo entero.
- **Un gasto anulado queda tachado.** Antes desaparecía de la lista. Ahora se ve tachado, con quién lo anuló y a qué hora, igual que los aportes. La plata vuelve a la caja como siempre.
- **Una seña devuelta en el mismo turno queda anulada.** Antes, al cancelar el pedido y devolver la seña, la seña seguía contando y la devolución aparecía como un gasto. Ahora, si entró en efectivo en ese turno, se ve tachada con «devuelta», no cuenta y no suma, y no aparece ningún gasto. La plata en caja da lo mismo. Si no se devuelve, la seña sigue contando. Si entró en otro turno, o con tarjeta o billetera, la devolución se anota como gasto, igual que antes.
- **Lo anulado no se cuenta.** Antes, «Aportes (12)» incluía los anulados. Ahora el número de cada pestaña cuenta solo lo que vale, igual que el total. También en el Historial.
- **La cajera ve siempre todo su turno abierto.** Antes, si el turno llevaba más de una semana abierto, Fiados, Señas, Vales y Entregas parciales quedaban en «…».
- **Las ventas ya no se ven por detrás del encabezado.** Antes, al bajar en la lista, las filas asomaban arriba de «Hora, Ítems, Medio…». Ahora quedan tapadas.
- **En Gastos ya no está la flechita para actualizar.** Se lee al abrir la ventana.

### Turno que quedó abierto

- **Avisa apenas se llega.** Antes, si otra cajera no había cerrado su turno, «Abrir turno» quedaba apagado sin decir por qué. Ahora sale una ventana: «El turno de Amelie quedó abierto», con el día y desde qué hora, y se cierra ahí mismo. Lo que no se sabe se deja vacío.
- **Se puede dejar para después.** Al tocar «Volver», queda un aviso amarillo. No se puede abrir otro turno encima.
- **Queda anotado quién lo cerró.** En el Historial de turnos se lee «Quedó abierto: lo cerró Jaz», para entender por qué la caja puede haber dado mal.
- **Sin monto anotado, el cambio inicial queda vacío.** Antes podía quedar cargado el de un turno más viejo.

### Registrar gasto

- **Se carga en el orden en que pasa la visita.** Antes iba todo de arriba para abajo y había que desplazarse a medida que se agregaban productos. Ahora, arriba va quién vino; a la izquierda, lo que dejó; a la derecha, cuánto se le entrega.
- **Un producto abierto por vez.** Antes quedaban todos abiertos. Ahora los demás se cierran en un renglón con la cantidad, el precio y el importe, y dicen si les falta algo. Si al registrar falta un dato, la app abre ese producto y lleva al campo.
- **La cuenta se lee de corrido.** Antes decía «Entregado − $900.000». Ahora va: deuda anterior, esta visita, total a pagar, entregado y queda debiendo (o queda a favor).
- **El total se va sumando.** Antes, si a un producto le faltaba el precio, el total quedaba en $0. Ahora suma lo que ya está completo.
- **El signo $ está siempre adelante del monto** y no se puede borrar.
- **Pagar la deuda de otro local ya no figura como saldo a favor.** Antes, el resumen y el comprobante mostraban esa plata «a favor» en este local, aunque se había usado para el otro. Era solo lo que se mostraba: la deuda se guardaba bien.

### Sebo

- **La ventana de Sebo ya no se estira.** Antes, cada entrega de sebo o huesos sumaba una fila y la ventana crecía. Ahora es ancha y siempre del mismo tamaño: a la izquierda se anota y a la derecha están las entregas de la semana, que se desplazan solas. Arriba de la lista se ve el total de kilos de la semana y cuántas entregas hubo, y cada entrega muestra también el día en que se cargó.

### Mercadería entre locales (antes «Entre locales»)

- **Cambió el nombre.** En el menú de la caja y en el de los jefes ahora dice «Mercadería entre locales», para que se entienda qué es.
- **Varios productos en un solo envío.** Antes, si se mandaban tres cortes juntos, había que cargar tres envíos sueltos. Ahora se agregan todos al mismo envío con «+ Agregar», y en la lista se ven juntos, con un solo «Confirmar llegada» y un solo «Cancelar envío». Los envíos ya cargados siguen como estaban.
- **Se entiende qué hay que poner al recibir.** Antes decía «Cantidad recibida», sin aclarar de qué. Ahora hay dos columnas, «Se mandó» y «Llegó», con los kilos, unidades o cajones al lado. «Llegó» ya viene con lo que se mandó: se cambia solo si llegó distinto.
- **Colores en los estados.** Pendiente en amarillo, Confirmado en verde, Con diferencia en rojo y Cancelado en gris. Antes eran todos iguales.
- **No se puede mandar de un local al mismo local.** «Llega a» solo ofrece los otros locales y, si hay uno solo, lo completa. Si falta un dato al guardar, la app lleva a ese campo y dice qué falta.
- **La pantalla ya no se estira.** Antes, el formulario y todos los envíos de la semana iban uno abajo del otro en una columna angosta. Ahora a la izquierda está la lista de la semana, que se desplaza sola, con «Todos» o solo los «Pendientes», y a la derecha se carga el envío nuevo.
- **Cada envío es un renglón.** Se ven los productos (hasta dos renglones y cuántos más hay), de dónde a dónde va, el día y la hora en que se cargó, y el estado. Los que faltan llegar van primero. Al tocar uno, a la derecha aparece el detalle, donde se confirma o se cancela. Lo que se estaba cargando no se pierde.
- **Se ve quién lo cargó y quién lo recibió,** con el día y la hora, en el detalle.
- **Cancelar un envío se puede deshacer.** Antes, un toque lo cancelaba sin vuelta atrás. Ahora el aviso trae «Deshacer» durante unos segundos. Al irse el aviso, o al salir de la pantalla, queda cancelado.
- **Ya no está «Actualizar».** Al entrar se lee siempre lo último de la semana.

### Vales

- **La ventana de Vales ya no se estira ni aprieta lo que se carga.** Antes, los vales de la semana se apilaban uno abajo del otro y el vale nuevo se cargaba en una parte chica debajo. Ahora la ventana es ancha y siempre del mismo tamaño: se elige el empleado, a la izquierda se carga el vale (con productos o adelanto en efectivo) y a la derecha están los vales de la semana, que se desplazan solos. Arriba siguen el sueldo, los vales y el neto. En «con productos», la lista de lo que se va agregando se desplaza sola y el total queda siempre a la vista.
- **Más fácil de leer.** Antes la ventana era toda gris y los vales de productos se veían más apagados que los adelantos. Ahora cada parte tiene su fondo, Sueldo, Vales y Neto van con números más grandes y de distinto color, y cada vale dice si es de «Productos» o de «Efectivo», los dos con la misma importancia.
- **El último vale, arriba.** Antes el nuevo quedaba al final y había que bajar. Ahora aparece primero y se pinta de verde unos segundos.

### Avisos

- **Avisos nuevos.** Antes, cada pantalla avisaba a su manera: un texto suelto, un cuadro fijo o nada. Ahora todas muestran el mismo cartel chico, de color suave, que entra y sale solo, con una barra que marca cuánto le queda. La venta se avisa dentro del recuadro «Total de la Venta», sin mover el total ni tapar «Cobrar»; los demás avisos salen arriba al centro. Con el mouse encima se frena; la cruz lo cierra. Verde es que salió bien, amarillo un aviso (por ejemplo, algo anulado) y rojo algo importante. Si salen varios se apilan, como mucho 3.
- **«Venta confirmada» dice cuánto.** Antes solo decía «Venta confirmada». Ahora muestra el importe; si se pagó parte en efectivo y parte por digital, muestra los dos.
- **Más cosas avisan.** Antes, al guardar un gasto, un ingreso, un cobro de fiado, un sueldo o una anulación, no decía nada. Ahora sí.

### Carrito en espera

- **Dejar una venta en espera.** Antes, si una clienta con una compra grande pedía que la esperen, había que vaciar el carrito para atender a la siguiente. Ahora, con «Poner en espera» (al lado de «Vaciar»), la venta queda guardada en una franja arriba de la caja con el importe, los productos y hace cuánto. «Retomar» la trae entera, con los precios cargados a mano y los totales de ticket; si ya había otra venta cargada, se intercambian. Hay dos lugares como máximo y la cruz descarta (pide confirmar). Queda guardado en esa PC aunque se cierre la app o cambie el turno, y «Cerrar caja» avisa si quedó alguna. El cobro de un pedido no se puede poner en espera.

### Efectivo por digital

- **Se le puede cobrar un recargo al cliente.** Antes, si el cliente dejaba $100.000 en efectivo, se anotaban $100.000 y no había forma de cobrarle nada por el servicio. Ahora, en Menú → «Descuentos y recargos» se pone un % para el efectivo por digital (arranca en 0). Al cargar un efectivo por digital, la ventanita trae ese % (se puede cambiar o poner en 0 para esa vez) y muestra «Acreditar $95.000 · recargo $5.000». Al sobre van los $100.000 enteros. En el Historial y en el detalle del sobre se ve cuánto se acreditó y el recargo. Si se corrige el importe, el recargo se vuelve a calcular con el mismo %.
- **«Descuentos» pasa a llamarse «Descuentos y recargos» y se ve todo junto.** Antes la ventana era angosta y había que bajar para encontrar los vales y los últimos cambios. Ahora es más ancha: el pago en efectivo a la izquierda y los vales, el efectivo por digital y quién cambió qué a la derecha, sin bajar.

### Mercadería recibida

- **Cada visita muestra la cuenta de la cajera.** Antes, la fila decía «Pagado» y «Quedó debiendo» solo de la mercadería de esa visita: si a Guido le trajeron $1.187.300 y se le pagaron $1.300.000, mostraba «Pagado $1.187.300 · Quedó debiendo $0», y parecía que no se le debía nada. Ahora cada visita dice **Deuda anterior · Entró · Se pagó · Deuda que queda**: $2.440.692 + $1.187.300 − $1.300.000 = $2.327.992. Al abrir la visita, una línea dice cuánto de lo pagado fue a deuda vieja.
- **La fila del día muestra solo Entró y Se pagó.** La deuda es de cada proveedor y no se suma entre varios.
- **Visitas viejas y sin internet.** Las visitas cargadas antes de esta versión muestran «—» en las deudas (no se guardaban). Si la visita se cargó sin internet, la deuda lleva «sin confirmar».
- **Un pago es un solo abono en la cuenta.** Antes, en «Ver cuenta de …», un pago que cubría la visita y parte de la deuda vieja salía como dos «Abono» ($1.187.300 y $112.700). Ahora sale uno solo de $1.300.000.
- **«Ver cuenta de …» se abre ahí mismo.** Antes, los jefes pasaban a la pantalla de Proveedores y, al cerrar la cuenta, quedaban ahí y tenían que volver a Mercadería recibida. Ahora la cuenta se abre encima de Mercadería recibida y, al cerrarla, todo sigue como estaba (la semana, el local y lo abierto). Desde la cuenta, «Ver visita» lleva a esa visita en la misma pantalla.

### Catálogo

- **«Editar precios y números» abre directo la edición de precios.** Antes, desde el Menú de la caja → Catálogo, ese botón abría la lista de productos y había que volver a tocar los tres puntitos → «Editar precios». Ahora abre directo la edición de varios precios a la vez. Para ordenar los números, se sale de «Editar precios» y se pasa a «Mapa», como siempre.

### Control de talones

- **Un talón sin venta se puede explicar.** Antes, si un talón quedaba en rojo y después se entendía por qué (por ejemplo, un ticket que el carnicero anuló y no tiró), no había forma de sacarlo: «Deshacer» solo saca el último. Ahora cada talón rojo tiene «Explicar»: se elige el motivo (Ticket anulado, Escaneado por error u Otros) y, si se quiere, una nota. El talón no se borra: pasa a «Explicados», con quién lo explicó y a qué hora, y los jefes lo ven en el Historial. «Quitar explicación» lo vuelve a poner en rojo.
- **Volver al control sigue directo donde quedó.** Antes, al pausar y volver por Menú → Controlar talones, había que tocar «Seguir controlando» para retomar. Ahora abre ya listo para escanear, con lo revisado a la vista.
- **El talón dudoso muestra la venta entera.** Antes, al escanear un talón dudoso, la lista bajaba hasta la venta pero el comienzo de la fila (la hora y el total) quedaba tapado por la parte de arriba de la ventana. Ahora la venta queda a la vista desde arriba, con la pregunta debajo.

---

## 0.8.2 — instalador armado el 16 de diciembre de 2026

### Resumen y Mercadería

- **«Clientes especiales» ya no aparece en el panel de los jefes.** Antes había un botón que no se usa. Ahora está escondido (no se borró nada; se puede volver a mostrar).
- **«Deuda de ahora» pasa a llamarse «Total de fiados».** Antes se confundía con lo que el local le debe a los proveedores. Ahora el nombre dice que es lo que deben los clientes por fiados.
- **Pollo: el nombre del local ya no se corta.** Antes aparecía «Arimark Cam…» y las columnas no coincidían con sus títulos. Ahora se lee entero y todo queda alineado.
- **«Ventas por hora» ya no tiene la barra de desplazamiento.** Antes las 24 horas se pasaban un poco del ancho. Ahora entran todas.
- **Volver de Fiados deja el Resumen como estaba.** Antes, al tocar «Ver todos en Fiados» y volver, el Resumen arrancaba de cero (local, período y pestaña). Ahora queda donde se dejó.
- **Mercadería recibida muestra el peso de cada media res.** Antes decía solo «4 u · 412 kg». Ahora, al abrir la visita, aparece el kilo de cada una.

### Sebo y huesos

- **Los huesos se anotan aparte.** Antes, en «Sebo» se cargaban solo los kilos de sebo. Ahora hay dos casilleros: «Sebo (kg)» y «Huesos (kg)». Se puede llenar uno solo o los dos. Si los dos quedan vacíos, la app no guarda y los marca en rojo.
- **El importe es por toda la entrega.** Si el que se lleva el sebo y los huesos paga algo, se anota un solo importe por los dos. En las ventas del turno aparece como «Sebo y huesos».
- **Los jefes ven cada entrega de sebo y huesos.** Antes el sebo cargado no se veía en ningún lado fuera de esa ventana. Ahora, en el Resumen, pestaña Mercadería, hay un recuadro «Sebo y huesos» con el total del período y una fila por entrega: el día y los kilos de sebo y de huesos. Al tocar una fila se ve quién la cargó y a qué hora, la nota y, si se cobró, cuánto y cómo. Con «Todos los locales» cada fila dice el local y abajo está el total de cada uno.

### Sueldos

- **«Liquidación» pasa a llamarse «Pagar sueldos».** Es la misma pantalla: cambia solo el nombre, en el Menú de la caja y en Personal.

---

## 0.8.1 — instalador armado el 14 de diciembre de 2026

### Cobrar

- **Recargo en una venta.** Antes, para cobrar un recargo había que cargar el monto extra con el PLU 999 «Otros». Ahora, en la pantalla de cobro, hay una casilla chica «Recargo»: se tilda, se escribe el % y el total sube solo. Sirve con cualquier medio de pago, en el cobro dividido, en el fiado (también si paga una parte y el resto queda debiendo) y a cuenta de proveedor. En crédito la casilla se ve más grande, arriba de las cuotas, pero hay que tildarla igual. Si se tilda y no se escribe el %, la app no cobra y marca el campo en rojo.
- **Recargo o descuento, no los dos.** Con el recargo tildado no aparece el descuento, y con un descuento tildado no aparece el recargo.

### Historial y ventas del turno

- **Se ve el recargo de cada venta.** Al lado de la venta dice «recargo 10%», y debajo de los productos, «Recargo 10% +$…». El Resumen lo suma en «Vendió», sin línea aparte.

---

## 0.8.0 — instalador armado el 13 de diciembre de 2026

### Historial de turnos

- **Se ven los turnos que empiezan después de las 21.** Antes, un turno abierto a la noche (por ejemplo a las 22) no aparecía en el Historial hasta el día siguiente. Ahora aparece en su día.
- **Se ve de un vistazo si la caja dio bien.** Antes había que leer los números para saber si faltó o sobró plata. Ahora cada turno cerrado dice «Dio bien» (en gris), «Faltó $…» (en rojo) o «Sobró $…» (en ámbar), en la lista y arriba del detalle. «Dio bien» es que la diferencia no pasa del margen (arranca en $1.000), y también muestra cuánto faltó o sobró.
- **Si se carga una venta olvidada o se anula algo, el estado se acomoda y queda la historia.** Antes, cargar la venta olvidada no cambiaba lo que se veía del turno. Ahora se ve cómo dio al cerrar y cómo quedó: «Sobró $10.000 → Corregido: ✓ Dio bien · sobraron $300». Si la corrección no cambió el estado, dice «corregido» al lado.
- **El detalle del turno es más corto.** Antes se veían todas las cuentas de la caja de entrada. Ahora arriba está lo importante (vendido y estado de la caja) y el resto se abre con «Ver detalle».
- **«Quedó en la caja» aparece una sola vez** en el detalle de un turno cerrado (antes salía dos veces).
- **Las cuentas de la caja están juntas.** Antes «Quedó en la caja» y «Se retiró» iban en un bloque aparte, con letra más grande, y lo retirado se repetía con «Entregó». Ahora «Quedó en la caja» está con el resto de la caja, y el botón «Corregir cierre» va al lado del título «Caja».
- **Un turno de otra PC ya no muestra botones que fallan.** Antes, desde otra PC aparecían «Corregir visita» y las demás correcciones, pero daban error («No se encontró la visita»). Ahora un turno se corrige desde la PC donde se abrió, y el detalle lo dice.

### Cierre de caja

- **El cierre usa el margen.** Antes decía «Faltante» o «Sobrante» por cualquier diferencia, aunque fueran $50. Ahora, mientras la cajera escribe lo que queda y en el resumen final, dentro del margen dice «✓ Dio bien» con el número al lado; si se pasa, «Faltó» (en rojo) o «Sobró» (en ámbar).

### Locales (solo los jefes)

- **Margen de la caja.** Nuevo: arriba de la lista de locales, «Margen de la caja (todos los locales): $1.000 · Cambiar». Es el mismo para todos los locales. Cambiarlo no cambia los turnos ya cerrados.

### Internet

- **Aviso cuando se corta internet.** Antes solo había aviso si se entraba a la app sin internet; si se cortaba con la app abierta, no se enteraba nadie. Ahora aparece arriba la franja amarilla «Sin internet. Lo que cargues se guarda y se sube cuando vuelva.», y se va sola cuando vuelve.
- **Los saldos de proveedores y fiados se acomodan solos al volver internet.** Antes la app tardaba en darse cuenta del corte (podía mostrar como confirmado un saldo viejo) y, al volver internet, podía quedar un rato largo en «Saldo sin confirmar» con «Ajustar deuda» bloqueado. Ahora pasa a «sin confirmar» apenas se corta y vuelve a confirmarse apenas vuelve.

### Liquidación

- **Se ve quién registró cada pago de sueldo.** Antes decía solo cuándo («Registrado 08/12/2026, 04:48 p. m.»). Ahora dice también quién: «… por Nombre».
- **Se puede anular un pago de sueldo.** Antes, un pago hecho por error quedaba para siempre. Ahora, en la tarjeta del empleado, «Anular pago» pide un motivo. El pago queda tachado con quién lo anuló y por qué, y la semana vuelve a pendiente. La plata vuelve a la caja del turno en que se pagó. Los jefes pueden anular cualquier pago; la cajera, solo los de su turno abierto.

---

## 0.7.15 — instalador armado el 12 de diciembre de 2026

### Mercadería recibida

- **«Ver cuenta» abre en el local que se está mirando.** Antes, si en Mercadería recibida se cambiaba a otro local (por ejemplo de San Martín a Camarones) y se tocaba «Ver cuenta de…», la cuenta se abría siempre en el local de la cajera. Ahora se abre en el local que estaba elegido en la pantalla. Si estaba en «Todos los locales», sigue abriendo en el local de la cajera.

### Deudas con proveedores y fiados

- **El saldo de una deuda ya no aparece inflado cuando falla internet.** Antes, si la PC no podía preguntarle a la nube, mostraba la suma de todos los movimientos viejos guardados en esa PC (así Camarones mostró que se le debían $1.780.914 a Oso cuando la deuda era $0). Ahora muestra el último saldo que confirmó la nube más lo que se cargó en esa PC y todavía no se subió, con el aviso «Saldo sin confirmar: falta internet».
- **«Saldar deuda» funciona sin internet.** Si se le paga a un proveedor sin conexión, el pago se registra igual, con el monto que se escriba (aunque el saldo que se ve sea menor), y se sube cuando vuelve internet. El comprobante dice «Pago guardado» en vez de inventar cuánto queda.
- **Sin saldo confirmado no se ajusta ni se compensa.** Antes se podía ajustar con un saldo equivocado. Ahora «Ajustar deuda» y «Usar saldo a favor de otros locales» esperan a que vuelva internet, y lo dicen. Cargar la visita, registrar deuda y cobrar fiados siguen funcionando igual.
- **Al volver internet se actualiza solo.** Antes había que cerrar y volver a abrir la pantalla. Ahora el aviso se va y los botones se destraban solos.
- **En el Menú de la caja dice «Saldar deuda»** en vez de «Saldar».
- **«Ajustar deuda» avisa si un local está sin conexión.** Antes un jefe podía ajustar desde su casa sin saber que la caja de un local estaba sin internet y con pagos sin subir. Ahora, si la caja de ese local no se conecta hace más de media hora, avisa: «Camarones se conectó por última vez el 12/12 21:30. Puede tener pagos sin subir». Es un aviso: se puede ajustar igual.
- **La cajera ve el saldo al día desde que elige el local.** Antes, al entrar con usuario y contraseña, la PC no seguía los saldos de la nube en vivo y cada consulta tenía que preguntar de nuevo. Ahora los sigue, y si entró sin internet, empieza apenas vuelve la conexión.
- **Una conexión mala ya no cierra la sesión.** Antes, si la cajera había entrado sin internet y al volver la conexión la nube tardaba o fallaba, la app la sacaba. Ahora solo cierra la sesión si la cuenta se deshabilitó o la contraseña cambió.
- **«Ajustar deuda» calcula contra el saldo de la nube.** Antes la diferencia salía del número que había quedado en pantalla. Ahora la PC la calcula en el momento, con el saldo confirmado.
- **Borrar un gasto con deuda ya subida se borra también en la nube, aunque falte internet.** Antes, si en ese momento no había conexión, el movimiento quedaba en la nube y seguía sumando. Ahora queda anotado y se borra en cuanto vuelve internet.
- **Lo cargado sin internet suma al saldo apenas se sube, y nada se cuenta dos veces.** Antes, una mercadería o un pago cargado sin internet y subido días después quedaba escondido en el saldo unos 5 días y después aparecía de golpe; y si un movimiento se volvía a subir, a los días se sumaba otra vez. Ahora suma en cuanto llega a la nube, y un movimiento que ya está arriba no se vuelve a subir. Vale para proveedores y fiados, en la PC y en el celu.

### Caja

- **Contador de billetes en el Menú.** Antes, para contar los billetes durante el turno había que usar la calculadora y multiplicar a mano. Ahora, en Menú → Caja → «Contador de billetes», se escribe cuántos billetes hay de cada tipo y la app suma sola. Abajo dice si cuadra con lo que tiene que haber en la caja: «Cuadra justo», «Te sobran $X» o «Te faltan $X». Hasta $1.000 de diferencia lo dice tranquilo; si pasa de $1.000, lo marca y recuerda revisar señas, gastos, ingresos o cobros de fiado sin anotar. Lo contado queda guardado durante el turno: si la cajera se interrumpe o cierra la ventana, al volver sigue donde estaba, con la hora del último cambio. «Borrar conteo» lo limpia. El conteo del cierre sigue siendo aparte.

### Resumen y correcciones de turnos

- **El Resumen suma las correcciones de un turno cerrado.** Antes, si después de cerrar se cargaba una venta olvidada, se anulaba una venta o se agregaba o anulaba un gasto, el Resumen seguía mostrando los números del cierre. Ahora los suma: «Vendió», efectivo, tarjeta y gastos dan con lo corregido. Lo que muestra el Historial del turno, sin tocar.
- **Línea «Sin saber el medio» en el Resumen (Ventas).** Antes, una venta olvidada cargada sin saber cómo se pagó sumaba en «Vendió» y no aparecía en ningún otro lado. Ahora tiene su línea, debajo de «Tarjeta y billetera». Solo aparece si hay algo.
- **Se quitó «Cambiar forma de pago»** del Historial. Una venta que existió no se cambia: si se anotó en efectivo y era con débito, se anula esa venta y se carga de nuevo con el medio que corresponde.

---

## 0.7.14 — instalador armado el 11 de diciembre de 2026

### Ingreso y pantalla

- **El zoom cambia al entrar, no en el ingreso.** Antes, al poner la contraseña, la pantalla de ingreso se agrandaba o achicaba antes de entrar. Ahora el ingreso queda igual y la caja o el panel aparecen directamente con el zoom de cada una.
- **La pantalla de ingreso tiene siempre el mismo tamaño.** Antes tenía el zoom de la última que usó la PC: si la de la tarde lo usaba chico, la de la mañana veía el ingreso chico. Ahora siempre está en 120 %.
- **La versión se ve en el ingreso.** Antes no había forma de saber qué versión tenía la PC. Ahora dice «Versión 0.7.14» abajo de todo, en la pantalla de ingreso.

### Control de talones

- **Lo revisado se ve aunque no se toque «Terminar».** Antes, si se escaneaban talones y se cerraba la ventana, el Historial decía «Talones sin controlar». Ahora dice «En curso», con cuántos talones van, cuántos verdes, dudosos y sin venta, y el botón «Seguir controlando». Los jefes lo ven desde su PC cuando se pausa o se cierra la ventana. «Terminar» queda para cuando se revisó todo.

### Pedidos

- **Arranca en «Hoy».** Antes la lista abría en «Vencidos». Ahora abre en los pedidos de hoy; los vencidos siguen arriba, subiendo con el mouse.
- **Las fechas se mueven con la rueda del mouse.** Antes había que arrastrar la barrita de abajo. Ahora, con el mouse arriba de las fechas, la rueda las corre a los costados.
- **Menos fechas arriba.** Antes había un botón por cada día con pedidos, aunque fuera para dentro de un mes. Ahora arriba quedan los vencidos y los próximos 7 días; el resto está en «Más adelante», un calendario chico con los días que tienen pedidos. Al elegir uno, la lista salta ahí y el botón dice qué día se está viendo.
- **Arriba se marca el día que se está viendo.** Antes se marcaba el día del pedido abierto. Ahora se marca el día que está arriba de todo en la lista, y va cambiando al bajar.
- **El detalle del pedido se puede recorrer.** Antes, con zoom grande, la rueda o el clic central movían la lista de pedidos en vez del detalle. Ahora el detalle se mueve solo, y «Cobrar» queda siempre a la vista abajo.
- **«Cobrar» sin el dibujito de Enter.** Enter sigue abriendo el cobro.
- **«Cobrar» y los tres puntitos tienen el mismo alto.**

---

## 0.7.13 — instalador armado el 11 de diciembre de 2026

### Pantalla

- **El zoom es de cada cajera.** Antes, el zoom era de la PC: si una cajera lo cambiaba, a la otra se le desconfiguraba. Ahora cada una tiene el suyo, y al entrar se pone el de ella. En la pantalla de ingreso queda el de la última que usó la PC. Al actualizar, todas arrancan en 100 %: cada una tiene que ajustar su zoom una vez (Ctrl + / Ctrl −) y le queda guardado.

### Consultar turno

- **Se ve si una venta fue en varios tickets.** Antes, al abrir el detalle de una venta no se sabía si se había cobrado con uno o con varios tickets. Ahora, si fueron más de uno, dice por ejemplo «(4 tickets)».

### Pedidos

- **La pantalla se ve por día y se cobra con el teclado.** Antes, cada pedido era una tarjeta que había que abrir y mostraba «Listo» y «Pendiente». Ahora hay botones arriba para saltar a «Vencidos», «Hoy», «Mañana» o un día, un renglón fino por pedido (hora o turno, cliente, primer producto y «+2 más», total) y, al tocarlo, el pedido completo a la derecha: productos, seña y cómo se pagó, cuánto resta y quién lo registró. Con las flechas de arriba y abajo se cambia de pedido y con Enter se abre «Cobrar».
- **Pedidos sin hora y vencidos más claros.** Antes decían «Mañana» a secas. Ahora dicen «Turno mañana» o «Turno tarde», y un pedido que quedó sin retirar dice «Vencido · mié 9 dic» en rojo.
- **Sin «Listo» ni «Pendiente» por ahora.** Se vuelven a mostrar cuando los carniceros marquen pedidos listos desde el celular. Las pestañas pasan a llamarse «Por retirar» y «Entregados y cancelados».

### Productos y mercadería

- **Sin productos repetidos «Falta PLU».** Antes, unos 20 productos (Calabaza, Carbón chico, Provoleta…) aparecían dos veces, una sin PLU, y la mercadería recibida seguía entrando a la copia sin PLU. Ahora la copia se une sola en la del PLU: su mercadería y el último precio de cada proveedor pasan a esa, y la copia se da de baja. Si un producto queda sin PLU porque otra PC usó ese número para otro producto, los jefes lo ven en la historia del producto.
- **«Otros» (999) en todos los locales.** Antes solo aparecía en el local donde tenía precio. Ahora llega a todas las PCs y locales con $0.

---

## 0.7.12 — instalador armado el 11 de diciembre de 2026

### Caja

- **Escanear el total de cada ticket.** Antes, el código del total que está abajo de la parte de la clienta no hacía nada al escanearlo, y si la clienta traía dos tickets se cobraban mezclados. Ahora, al terminar los productos de un ticket, se escanea su total: la caja junta esos productos como «Ticket 1 · 3 productos · $40.500» y revisa la suma en el momento. Si coincide, lo dice en verde (en la Kretz acepta los pocos pesos de redondeo). Si no, avisa «Lo escaneado antes suma $30.500 y el ticket dice $40.500: falta escanear algo» y esos productos quedan abajo, sin total. Si se escanearon todos los productos primero y después los totales, la caja busca sola qué productos van con cada total. Lo escrito a mano («Manual» u «Otros») entra en el ticket abierto. Las bolsas de «Añadir bolsas (F7)» no van en ningún ticket y se ven aparte. Si un total se escaneó de más, «Quitar total» lo saca sin tocar los productos. No es obligatorio: sin escanear el total, la venta se cobra como siempre. La venta guarda el código de cada total y de qué balanza vino cada producto, para el control de talones.
- **Buscar una venta por monto.** Antes, para encontrar la venta de un ticket había que recorrer la lista a ojo. Ahora, en «Consultar turno» → Ventas y en el detalle de un turno del Historial hay un campo «Buscar por monto». Se escribe el monto del ticket y aparecen las ventas exactas y las de hasta $10 de diferencia, la última arriba, cada una marcada como «Exacta» o con su diferencia. Cada una dice el monto del ticket y lo cobrado, por ejemplo «Ticket $50.343 · cobrado $45.309 (10 % efectivo)». Una venta que vino en varios tickets se encuentra también por el monto de cada uno. «Ver todas» vuelve a la lista completa.
- **Controlar los talones con el lector.** Antes, para ver si a algún talón le faltaba su venta había que comparar a mano, papel por papel. Ahora, en Menú → **Controlar talones**, se elige el turno (viene puesto el último cerrado) y se escanea el código del total de cada talón. Se ven todas las ventas del turno, la última arriba, con la hora, el medio de pago y el total (tachado el precio sin descuento); tocando una se ven sus productos. Al escanear un talón, la lista se mueve sola hasta su venta y la pinta: verde si coincide, amarillo si se parece (el redondeo de la Kretz, dos tickets cobrados juntos o unos pocos pesos de diferencia). La del último talón tiene además un borde marcado y la etiqueta «Último talón», para distinguirla de las ya pintadas. Un talón sin ninguna venta (rojo) va a la lista «Talones sin venta», arriba de todo. En el amarillo se ve la venta parecida, con la hora y sus productos, y se contesta «Es esta» o «No es» (o las teclas S y N); los dudosos que quedan tienen «Revisar este dudoso». Si se escanea el mismo talón dos veces, pregunta antes de contarlo. Si el código no se lee, se escribe el monto a mano. «Deshacer el último» saca el último talón. Todo se guarda solo: si llega una clienta, «Pausar», y después «Seguir controlando». Al «Terminar» quedan las listas de talones sin venta, dudosos y ventas sin talón; un talón sin venta se puede cargar como venta olvidada con el monto ya puesto. Se puede abrir también desde el detalle del turno en el Historial.
- **«Otros» pide solo el importe.** Antes, para cobrar algo con «Otros» (999) desde «Manual», había que escribir 1 kg y el total para que el precio diera bien. Ahora, al elegir el 999, aparece un solo campo, «Importe ($)». En el carrito la línea dice «Importe escrito a mano», sin kilos. Si querés explicar por qué se usó, están las notas de siempre.

### Historial (cajeras y jefes)

- **Venta olvidada sin saber cómo se pagó.** Antes, al «Agregar venta olvidada» había que elegir sí o sí cómo se cobró. Ahora la forma de pago es opcional, con una ayuda: «Revisá el posnet (débito, crédito, QR) y las transferencias. Si no está ahí, seguramente fue efectivo». Si no se sabe, queda como «Sin saber el medio»: suma a lo vendido pero no al efectivo ni a lo digital. En «Cómo se cobró» aparece aparte, y debajo de la Caja una frase dice cómo quedaría la diferencia si fue en efectivo. Si después aparece el medio, el botón «Cambiar forma de pago» de la venta lo corrige, con motivo y quién lo hizo.
- **Las correcciones de un turno, con menos texto.** Antes, ventanas como «Agregar venta olvidada» tenían varios párrafos de explicación. Ahora quedan las etiquetas y una ayuda corta.
- **El control de talones queda en el turno.** Antes no había forma de saber si los talones de un turno se revisaron. Ahora el detalle del turno tiene el bloque «Control de talones»: quién lo hizo, cuántos talones, verdes, dudosos, sin venta y ventas sin talón, con la lista de cada problema. Si no se hizo, dice «Talones sin controlar». En la lista de turnos, solo cuando algo dio mal, se ve «Talones: 2 sin venta» en rojo o «1 dudoso» en amarillo.

### Pedidos

- **La etiqueta de una oferta vuelve a ocupar el renglón del corte.** Antes, si el pedido decía «Asado» y al cobrarlo se escaneaba la etiqueta de «Asado x2kg», la oferta entraba como renglón aparte y el «Asado» quedaba tildado para cobrarse con los kilos anotados: había que destildarlo a mano. Ahora la etiqueta de la oferta ocupa el renglón del «Asado» y se cobra el total del ticket. Manda el PLU de la etiqueta, no los kilos: una etiqueta de «Asado» se cobra como asado común aunque pase de 2 kg.

### Catálogo (cajeras y jefes)

- **Las ofertas vuelven a saber de qué corte salen.** Antes, desde noviembre, las PCs habían perdido ese dato. Por eso las ofertas (por ejemplo «Asado x2kg» o «Vacío pieza entera») aparecían para elegir en la visita del proveedor y en los envíos entre locales, la ficha del «Mapa» no decía de qué corte eran y en «Editar precios» no tenían la marca «oferta». Ahora vuelven las 35 ofertas de octubre con su corte, en todas las PCs, y la visita del proveedor las esconde otra vez, también en el celular. Falda puchero x2kg, Milanesas x3kg y Bola/cuadrada pieza siguen sueltas, como antes. Una PC instalada de cero ya arranca con esos datos y no se los puede borrar a las demás.

### Balanzas

- **«Otros» (999) ya no se carga en las Kretz.** Antes, al cargar el catálogo en una Kretz, también se mandaba «Otros». En la Kretz el 999 es el número del total del ticket: si un carnicero lo usaba, esa línea salía con el mismo código que el total y la caja no la cobraba. Ahora la carga lo saltea y lo muestra en la lista de omitidos con el motivo. «Otros» sigue igual en la caja. El 999 que ya quedó cargado en las Kretz no se borra: la app todavía no sabe borrar productos de la balanza.

### Toda la app

- **Los avisos rojos y verdes ahora tienen color de fondo.** Antes, en muchas pantallas, los avisos de error, los mensajes de «todo bien» y las filas marcadas con un problema salían sin fondo y con un borde gris, así que se distinguían poco del resto. Ahora tienen su fondo suave rojo o verde y el borde del mismo color, en modo claro y en oscuro. También se ve el contorno de color que marca en qué botón o campo está parado el teclado al moverse con Tab.

---

## 0.7.11 — instalador armado el 10 de diciembre de 2026

### Caja (cajeras y jefes)

- **Descuento para los vales de mercadería de los empleados.** Antes, cuando un empleado (carnicero o cajera) se llevaba mercadería como vale, se le descontaba del sueldo el precio entero. Ahora se le puede aplicar un descuento según cuánto se lleva. En Menú → **Descuentos** (antes «Desc. efectivo») hay una sección nueva, «Vales de empleados», con tres números: desde qué monto, qué % va si el vale llega a ese monto y qué % va si no llega. Vienen en 0, sin descuento: los carga la cajera o un jefe. Al armar el vale se ve el total, el descuento y lo que se descuenta del sueldo. En la lista de vales de la semana queda anotado el descuento de cada uno. Los adelantos en efectivo no llevan este descuento.
- **El cartel de Descuentos, más corto y claro.** Antes tenía párrafos de explicación, los montos aparecían sin el punto de los miles (60000) y la lista de cambios crecía sin fin. Ahora cada bloque tiene sus campos en una fila y abajo una frase que dice lo que quedó cargado (por ejemplo «10% desde $ 60.000»). Los montos se ven con punto (60.000). «Otro descuento algunos días» tiene su propio botón, a la vista. En «Últimos cambios» se ven los 2 más nuevos, y «Ver anteriores» muestra el resto.
- **Un descuento viejo de otra PC ya no pisa el que está bien.** Antes, si una PC tenía algo del local sin subir (por ejemplo, un cambio de horario), al subirlo mandaba también su descuento en efectivo, aunque fuera viejo, y pisaba en la nube el que había cargado otra cajera. Ahora cada cambio de descuentos lleva su fecha, y entre PCs gana el más nuevo. Cambiar el horario ya no manda los descuentos. Los descuentos que ya estaban cargados toman la fecha de su último cambio anotado: el cambio de Camarones queda como el más nuevo.

### Modo claro

- **Los textos grises se leen mejor en modo claro.** Antes, los textos secundarios (los nombres del costado de la caja, el «Escaneá un producto para empezar», las etiquetas de los campos) tenían un gris muy suave sobre el blanco. Ahora son un poco más oscuros, y el «$ … en caja» de arriba a la derecha tiene la letra más gruesa. El modo oscuro no cambió.

---

## 0.7.10 — instalador armado el 9 de diciembre de 2026

### Catálogo (cajeras y jefes)

- **Los productos repetidos sin número se limpian solos.** Antes, algunos productos aparecían dos veces en el catálogo del local: uno con número y otro sin número (por ejemplo Aceite, Bastón de merluza, Bastón espinaca). Pasó porque esos productos se crearon a mano en octubre y después se agregaron a la lista de fábrica como si fueran otros. Ahora, al abrir la app, la copia sin número se da de baja sola y queda la del número, que es la que usa la balanza. Solo se hace cuando las dos tienen el mismo nombre y el mismo precio, y la copia no tiene mercadería cargada. Si alguna repetida queda, es porque tiene otro precio: un jefe tiene que mirar cuál vale y dar de baja la otra. En el historial de la copia queda anotado «Copia repetida sin PLU… dada de baja», firmado «Sistema (catálogo)».
- **El envase del proveedor ahora pasa de una PC a otra.** Antes, el envase que se anotaba en la ficha del producto (por ejemplo «Caja x12») se quedaba en la PC donde se anotó, y a veces se borraba solo. Ahora llega a todas las PCs como el nombre o el precio.
- **El catálogo ya no se sube a la nube una y otra vez sin cambios.** Antes, dos PCs que no tenían exactamente los mismos datos (el envase, o productos dados de baja que una conocía y la otra no) volvían a subir el catálogo cada vez que se sincronizaban; el 8 de diciembre pasó 8 veces en 9 minutos. Ahora, cuando no cambió nada, no se sube.

---

## 0.7.9 — instalador armado el 9 de diciembre de 2026

### Catálogo (cajeras y jefes)

- **Abrir la app en una computadora nueva ya no vuelve los precios atrás.** Antes, la primera vez que se abría la app en una PC nueva, les ponía a todos los productos de todos los locales los precios de la lista de fábrica de agosto, firmados «Sistema (catálogo)», y los subía a la nube. Como eran los más nuevos, les ganaban a los precios reales en todas las PCs: así volvieron el maple a $5.500 y el maple x2 a $11.000. Ahora la lista de fábrica es solo un relleno: la PC nueva primero baja los precios de la nube, y esos siempre ganan. Los precios que ya volvieron atrás hay que corregirlos una vez, a mano.
- **Mover números o editar un producto ya no puede dejar en la nube precios viejos del otro local.** Antes, hacerlo desde una PC con la copia atrasada del otro local podía subir esa copia vieja. Ahora, antes de subir el catálogo de un local, la PC suma los precios más nuevos que haya en la nube.

---

## 0.7.8 — instalador armado el 8 de diciembre de 2026

- **Cargar el catálogo en una balanza Systel.** Antes, «Cargar en balanza» solo funcionaba con la Kretz. Ahora el mismo botón sirve para las dos: la app se da cuenta sola de qué balanza está enchufada y lo dice en la ventana. Si es una Systel, antes de cargar muestra los productos que en la balanza se verían con el mismo nombre (la Systel muestra solo 18 letras), para cargar igual o cancelar y cambiar los nombres. Al final dice cuántos quedaron bien, cuáles la balanza guardó distinto, cuáles fallaron y cuáles se saltearon. Una Systel que todavía no fue preparada por el desarrollador no se carga, y la ventana explica por qué.
- **Los tickets de más de $100.000 ya salen con código de barras.** Antes, cuando un producto o el total del ticket pasaban los $99.999,99, la balanza Kretz no imprimía el código y la cajera tenía que cargar ese renglón a mano. Ahora sale siempre: la balanza imprime el importe sin los centavos, que igual se cobran. Para que funcione, el desarrollador tiene que cambiar una opción en cada balanza Kretz; hasta que estén todas cambiadas, la app vieja y la nueva no se pueden mezclar.
- **La caja, los vales y los pedidos cobran las etiquetas de la Systel.** Antes solo se leían las etiquetas de la Kretz (las que empiezan con 20). Ahora también las de la Systel: 23 para lo que se vende por kilo y 21 para lo que se vende por unidad. El ticket de suma de la Systel (empieza con 22) no se cobra, a propósito.

---

## 0.7.7 — instalador armado el 8 de diciembre de 2026

### Para los jefes

- **Historial de turnos: la lista de locales se ve entera.** Antes, al abrir el filtro «Local», la lista de locales quedaba tapada por el título del día (por ejemplo «Martes 08/12») y no se podía leer ni elegir bien. Ahora la lista queda arriba de todo.

---

## 0.7.6 — instalador armado el 8 de diciembre de 2026

### Catálogo (cajeras y jefes)

- **Subir o bajar muchos precios de una vez.** Antes, cuando aumentaba la carne, había que cambiar los precios uno por uno. Ahora, en «Editar precios», se tildan productos (uno por uno, todo lo que se ve con la búsqueda, o por categoría: Vacuno, Aves, Cerdo, Otros, Bolsas; las ofertas entran y se pueden destildar) y se sube o baja por pesos o por porcentaje. El precio se redondea (arranca en «a $100, para arriba») y al lado del nuevo se ve el viejo tachado. Nada cambia hasta apretar «Guardar». Los productos sin precio, con precio abierto ($0), los que quedarían en $0 o menos y los que pasarían de $99.999 se saltean, y un aviso dice cuáles y por qué. Las ofertas de varios kilos se avisan para revisarlas a mano. Después de guardar, un cartel ofrece «Cargar en balanza» y, a los jefes, «Repetir en el otro local», que hace el mismo ajuste sobre los precios de ese local y los deja para revisar.
- **Deshacer y Rehacer en «Editar precios».** Antes, si se aplicaba un aumento por error, la única salida era «Cancelar» y se perdía todo lo hecho. Ahora «Deshacer» vuelve un paso atrás (un aumento aplicado o un precio escrito a mano) y «Rehacer» lo vuelve a poner. Recuerda hasta 50 pasos, mientras no se guarde.
- **Las cajeras llegan a estas herramientas desde la caja.** Antes, «Editar precios» y el mapa solo estaban en el panel de los jefes. Ahora el catálogo de la caja (Menú → Catálogo) tiene el botón «Editar precios y números», que abre la pantalla completa del Catálogo; «Volver» regresa a la caja con la venta como estaba. El catálogo de la caja sigue igual para lo rápido.
- **La pantalla completa del Catálogo se parece más a la de la caja:** el número de PLU en negrita y color, arriba dice cuántos productos hay y el buscador también encuentra por categoría (por ejemplo «cerdo»).
- **Si guardar falla, los precios escritos no se pierden.** Antes, un error al guardar en «Editar precios» borraba todo lo escrito. Ahora queda para volver a intentar.
- **El número de PLU avisa al escribirlo.** Antes, al crear o editar un producto, recién al apretar Guardar se sabía si el número estaba ocupado, y para ver los libres había que cerrar la ventana. Ahora, mientras se escribe, dice «Libre» u «Ocupado por Vacío», sugiere los primeros números libres de la categoría y el botón «Ver números» abre el mapa encima del formulario para elegir uno sin perder lo escrito. Si al guardar el número está ocupado, el campo queda en rojo y explica qué pasó.
- **Mapa de números.** Antes no había forma de ver qué números estaban libres, y para intercambiar dos productos había que vaciar uno primero. Ahora el Catálogo tiene «Lista» y «Mapa». El mapa muestra los números por bloque (Vacuno 1 a 99, Pollo 100 a 149, etc.) con cuántos hay en uso y cuántos libres, y una franja con los productos sin número. Tocar un producto abre su ficha al costado (categoría, cómo se vende, envase del proveedor, de qué corte es si es oferta y el precio en cada local; la cajera ve solo el suyo). Con «Mover» se lo lleva a un número libre o se lo intercambia con otro producto. Los cambios quedan pendientes hasta «Guardar» y antes de guardar se muestra un resumen con dos avisos: el número viejo sigue cargado en la balanza hasta que se borre, y conviene hacerlo con el local cerrado. Las cajeras también pueden mover números.

---

## 0.7.5 — instalador armado el 8 de diciembre de 2026

### En la caja (cajeras)

- **«Consultar turno» muestra todo el turno, por pestañas.**
  Antes, «Consultar turno» solo mostraba las ventas, y un cobro de fiado no aparecía en ningún lado. Ahora tiene pestañas, en el mismo orden que el historial: **Ventas · Gastos · Aportes · Efectivo por digital · Fiados · Señas · Vales · Entregas parciales**. Arranca en Ventas. (En el historial de un turno cerrado, «Aportes» se sigue llamando «Ingresos», porque en turnos viejos ahí también aparece el «Efectivo por digital» de antes del sobre.) Cada pestaña dice cuántos hay, aunque sea (0).
  - **Fiados** tiene dos partes separadas: «Fiados creados» y «Cobros de fiado», cada cobro con cómo se pagó (efectivo, débito, etc.). Cada parte tiene su título en mayúsculas chicas con espacio entre letras, para que se note que es un título y no se confunda con las pestañas ni con los nombres de los clientes.
  - **Abre al instante.** Los números de cada pestaña ya están listos al abrir la ventana, sin «…» de espera: la caja los va actualizando cada vez que se registra algo.
  - **Aportes** se ve más completo. Antes cada aporte era solo la hora y el importe; ahora dice «Aporte de efectivo» (y la nota, si la hubo). El texto «Vale este importe» pasó a «Importe vigente», para que no se confunda con los vales de los empleados. «Corregir» y «Anular» ahora son botones simples con ícono, separados del historial por una línea.
  - **Motivo al corregir o anular un aporte:** ahora tiene un máximo de 100 letras. Mientras se escribe, aparece un contador (por ejemplo 37/100) y al llegar al tope avisa «Límite máximo de caracteres alcanzado».
  - **Gastos** ahora se ve igual que Aportes: la flechita para desplegar va a la derecha, junto al importe, el detalle se abre con animación y el movimiento abierto queda en una tarjeta gris que incluye sus botones (en Aportes también). Los botones se llaman igual en todas las pestañas: «Corregir» y «Anular» (antes en Gastos eran «Editar» y «Eliminar»). «Anular» lleva el borde rojo y, en Gastos, pide confirmar en una ventana aparte antes de sacar el gasto.
  - **Gastos** es lo que antes estaba en Menú → «Gastos del turno»: se abre, se edita, se elimina y se corrige la visita igual que antes. Ese ítem ya no está en el Menú.

- **Un precio distinto al de la lista queda marcado.**
  Antes, si se cobraba un producto a otro precio (escrito a mano, el precio viejo de un pedido, un producto sin precio de lista), en el carrito a veces aparecía una etiqueta «precio», pero al cobrar se perdía: la venta no recordaba cuál era el precio de lista. Ahora el carrito marca siempre esos productos con «precio cambiado» o «sin precio de lista», en color ámbar para que se lea bien sobre el producto marcado (que ya es rojizo), y en la ventana de cobro aparece la pregunta **«¿Por qué cambió el precio?»**. Es opcional: si no se escribe nada, se cobra igual. La venta guarda el precio de lista de ese momento.

- **Los avisos hablan de «los jefes».**
  Antes, algunos textos decían «admin» o «administrador» (por ejemplo, al cobrar con un precio cambiado: «Queda anotado para el admin.», «Plata que mandan los admin.» en los aportes, o «Usuario desactivado. Contactar al administrador.» al entrar). Ahora dicen «los jefes»: «Solo los jefes pueden…», «Usuario desactivado. Hablá con un jefe.». En el panel de administración, debajo del nombre del negocio, dice «Jefe» en vez de «Administrador».

- **El número de PLU y la etiqueta «manual» del carrito se leen mejor.**
  Antes eran un gris muy clarito, que casi no se veía, sobre todo en el producto marcado (que es rojizo). Ahora tienen más contraste, en modo claro y en modo oscuro.

- **La seña de un pedido nuevo se ve en «en caja» al instante.**
  Antes, al cargar un pedido desde la caja con seña en efectivo, «en caja» no cambiaba hasta la actualización automática (hasta 30 segundos después), y parecía que la seña no había entrado. Ahora se actualiza apenas se guarda el pedido.

- **Un cobro de fiado mal cargado ahora se puede anular.**
  Antes, si se cobraba un fiado por error (otro cliente, otro importe, cargado dos veces), no había forma de deshacerlo: la caja contaba esa plata, el cliente quedaba debiendo menos y la venta fiada no se podía anular porque «ya tuvo un pago». Ahora, en «Consultar turno» → Fiados → «Cobros de fiado», se toca el cobro, aparece **«Anular cobro»** y se escribe el motivo (obligatorio). El cobro queda tachado con la etiqueta «Anulado», quién lo anuló, a qué hora y por qué. La plata vuelve a la deuda del cliente (en los dos locales) y, si fue en efectivo, la caja deja de contarla. Si hacía falta, se vuelve a cobrar bien. Solo se puede con el turno abierto en que se cobró.

- **Un fiado también se anula desde la pestaña Fiados.**
  Antes, para anular una venta fiada había que buscarla en Ventas. Ahora también se puede desde Fiados → «Fiados creados»: se toca el fiado y aparece **«Anular fiado»**, que abre la misma ventana de siempre. Es la misma anulación: hecha en un lado, se ve anulada en los dos. Si el fiado ya tuvo un cobro, el aviso dice que primero hay que anular el cobro en la pestaña Fiados.

### Turnos cerrados (historial)

- **Ventas con precio cambiado, a la vista.**
  En Ventas de «Consultar turno» y del historial, la venta con algún precio fuera de la lista lleva la etiqueta «Precio cambiado». Al abrir la venta, cada producto dice «Lista $10.000/kg → cobrado $9.000/kg» y de dónde salió el precio (escrito a mano, precio del pedido o ticket de balanza). También se ve la nota que dejó la cajera al cobrar. Antes esas notas se guardaban pero no se mostraban en ningún lado. Las ventas de antes de esta versión no tienen el dato.

- **La línea «Fiados» del resumen da bien.**
  Antes sumaba todo junto: los fiados nuevos, los cobros (que restaban) y los anulados. Por ejemplo, un fiado de $30.000 y un cobro de $12.000 se veían como «Fiados (2) $18.000». Ahora cuenta solo lo que se vendió fiado en ese turno, sin las ventas anuladas: «Fiados (1) $30.000», igual que en el cierre de caja. Los cobros se ven en la pestaña Fiados, en «Cobros de fiado».

- **Fiados, separados.**
  Antes, la pestaña Fiados mezclaba los fiados nuevos con los cobros. Ahora son dos partes, «Fiados creados» y «Cobros de fiado», con el medio de pago de cada cobro.

### Para los jefes

- **El período del Resumen se elige en un calendario.**
  Antes, el período era una lista con «Hoy», «Esta semana», «Este mes» y solo el mes anterior: no había forma de ver una semana vieja ni un mes de hace dos meses. Ahora, al tocar el período, se abre un calendario. Arriba se elige **Día, Semana o Mes** (arranca en Semana) y, al pasar el mouse por un día, se pinta todo lo que abarca: con Semana, el 3/12 pinta del 30/11 al 6/12. Tocar el día lo elige. Los días que todavía no pasaron se ven apagados y no se pueden elegir. Se puede ir para atrás hasta unos dos años. Las flechas de los costados siguen sirviendo para ir de a una semana (o día, o mes), y debajo están las fechas exactas y el atajo «Ir a hoy» (o «Ir a esta semana» / «Ir a este mes»). También se maneja con el teclado: flechas para moverse, Enter para elegir, Escape para cerrar.

- **«Noviembre» es del 1 al 30 de noviembre.**
  Antes, el mes del Resumen eran las semanas cuyo lunes caía en ese mes: «Noviembre» iba del lunes 2/11 al domingo 6/12 (incluía la primera semana de diciembre y dejaba el 1/11 en octubre). Ahora el mes es el del calendario, del 1 al último día, como lo entiende cualquiera. Una semana que empieza en un mes y termina en otro se reparte: sus días van cada uno a su mes. (En el celu, por ahora, el mes sigue como antes.)

- **«Ventas menos compras y gastos» ya no dice «incompleta» por turnos cerrados en otra PC.**
  Antes, si un turno lo había cerrado otra PC con una versión vieja, su ficha no tenía lo pagado a proveedores y el Resumen lo dejaba afuera: la cuenta decía «incompleta» y Ventas podía quedar en $0 aunque «Vendió» mostrara plata. Ahora la app completa ese dato una sola vez (un turno sin gastos cuenta cero, sin pedir nada) y lo guarda. Si el turno sigue abierto en otra PC, se calcula cada vez con lo que ya subió.

- **El Resumen ya no se pierde turnos cerrados en el otro local.**
  Antes, si la PC miraba una semana mientras todavía estaba en curso (o antes de que empezara), la daba por «ya bajada» y no volvía a preguntar nunca más. Un turno que el otro local cerraba después no aparecía: por ejemplo, en Noviembre faltaba el turno del 3/12 de Camarones y por eso decía «1 turno quedó afuera». Ahora una semana solo se da por terminada si se bajó después de que terminó: las semanas en curso se vuelven a mirar y las que todavía no empezaron no se piden. Lo mismo con las visitas de proveedores.

- **Resumen → Ventas: «Ventas con precio cambiado».** Un número más, junto a efectivo y tarjeta, para ver cuántas ventas se cobraron fuera de la lista en el período. Cuenta desde esta versión.

- **«Vendió» cuenta la seña de los pedidos.**
  Antes, un pedido de $100.000 con $20.000 de seña figuraba como vendido por $80.000 (salvo que se cobrara con descuento por efectivo). La seña aparecía en lo que entró, pero nunca en «Vendió». Ahora la venta figura por su valor entero, $100.000. Lo que entró en efectivo y en tarjeta no cambia. Las ventas de antes quedan como estaban.

---

## 0.7.4 — instalador armado el 4 de diciembre de 2026

### En la caja (cajeras)

- **Ingresos más fáciles de leer, en «en caja» y «en sobre».**
  Antes, la lista mostraba todo abierto y pegado, y el motivo de una anulación ocupaba mucho lugar. Ahora cada ingreso es un renglón cerrado, separado del siguiente por una línea fina, con una etiqueta «Corregido» o «Anulado» si corresponde. Al tocarlo se abre su historia: el importe de antes tachado, con el motivo y quién lo cambió, y el que vale ahora. **Corregir** y **Anular** abren una ventana chica al frente.

- **Fiar un pedido al cobrarlo.**
  Antes, al pasar un pedido a la caja y tocar Cobrar, no aparecía «Fiado». Ahora sí. Si el pedido tenía seña, la seña ya viene descontada: se fía solo lo que falta, y la ventana lo aclara («Ya descontada la seña de $…»). El cliente no se completa solo con el nombre del pedido: se elige o se crea, como en cualquier fiado. El pedido queda cobrado igual que con un cobro normal.

---

## 0.7.3 — instalador armado el 4 de diciembre de 2026

### En la caja (cajeras)

- **Corregir o anular un ingreso con el turno abierto.**
  Antes, si se cargaba mal un ingreso o un «Efectivo por digital» (por ejemplo, la clienta iba a dejar $570.000 y al final solo transfirió $100.000), no había cómo arreglarlo. Ahora se revisan tocando el número de arriba de la caja:
  - **«$… en caja»** abre «Plata en la caja». En «Ingresos de efectivo» aparece cada aporte.
  - **«$… en sobre»** (solo aparece si hubo Efectivo por digital) abre la lista de lo que va en el sobre.
  - En cada uno: **Corregir** (se escribe el importe que entró de verdad y el motivo; el de antes queda tachado) o **Anular** (con motivo, si no entró nada). La caja o el sobre se actualizan en el momento.

- **Botones de la barra de la izquierda, con nombre más claro.**
  Antes decían «Pedido», «Vales», «Gastos» y «Turno», y «Gastos» se podía confundir con los gastos del turno. Ahora dicen **Registrar pedido**, **Registrar vale**, **Registrar gasto** y **Consultar turno**, en dos renglones. Los atajos (Alt+2 a Alt+5) siguen iguales.

- **Media res y delantero, en la misma pestaña.**
  Antes, el delantero estaba escondido en la pestaña «Entró y no se pagó acá». Ahora todo va en **Mercadería**, con los botones **Media res** y **Delantero**. Se cargan unidades y kilos de cada pieza, a $0. La pestaña «Entró y no se pagó acá» ya no está.

### Turnos cerrados (historial)

- **Corregir el importe de un ingreso.**
  Antes solo se podía anular entero. Ahora, en el turno cerrado (esta semana y la anterior), junto a «Anular ingreso» está **«Corregir importe»**. Queda anotado en «Correcciones», con el motivo y quién lo hizo.

### Para los jefes

- **Precio del delantero.**
  Antes, en Mercadería recibida solo se le podía poner precio a la media res. Ahora también al delantero, cada uno con su monto. La cajera no ve esos montos.

---

## 0.7.2 — instalador armado el 3 de diciembre de 2026

### En la caja (cajeras)

- **Nuevo: «Entrega parcial».**
  Antes, si un jefe se llevaba plata de la caja en medio del turno, no había dónde anotarlo y al cerrar la caja daba de menos. Ahora, en el menú → Caja → **Entrega parcial**, se escribe cuánto se lleva y, si se quiere, a quién se le dio.
  - La caja de arriba («$… en caja») baja en ese momento.
  - En el cierre aparece «Entregas parciales» y se suma a «Total a los dueños».
  - Si se cargó mal, se anula desde la misma ventana, con motivo, mientras el turno siga abierto.
  - En el historial del turno se ve cada entrega con su hora y su aclaración.

---

## 0.7.1 — aprobada el 2 de diciembre de 2026

Instalada en Camarones. El 2/12 se trabajó una jornada completa sin problemas.

Acá está todo lo que cambió desde la **0.6.9** hasta la **0.7.1**.

### En la caja (cajeras)

- **El cambio inicial se ve siempre.**
  Antes no se veía con cuánta plata había arrancado el turno. Ahora aparece arriba de la caja, en el cierre y como primera línea del historial del turno.

- **Cuánta plata hay en la caja, en vivo.**
  Arriba dice «$… en caja». Al tocarlo muestra la cuenta: el cambio inicial, más lo cobrado en efectivo, menos los gastos.

- **Efectivo por digital ya no descuadra la caja.**
  Antes, al cargarlo, se sumaba a la caja y en el cierre parecía que sobraba plata. Ahora esa plata va a un **sobre aparte**: arriba de la caja dice «$… en sobre» y en el cierre aparece en «Total a los dueños», junto con lo que se entrega.
  ⚠️ Es solo para plata que **entra**: alguien les da efectivo y ustedes le transfieren. Si **sale** efectivo de la caja porque alguien les transfirió, todavía no hay un botón para eso, y la caja va a dar de menos por ese monto.

- **Nuevo: venta «A cuenta de proveedor».**
  Antes no existía. Ahora, en el cobro, si un proveedor se lleva mercadería, se puede cobrar contra lo que el local le debe. Muestra el saldo de antes, lo que se descuenta y el saldo nuevo. No entra en la caja. Si se anula la venta, la deuda vuelve.

- **Saldar deuda con proveedores, más fácil.**
  Antes había que buscar al proveedor sin saber a quién se le debía. Ahora, al abrir la ventana, aparece la lista de proveedores a los que este local les debe, con cuánto. Si escribís, busca también en los otros locales y muestra de qué local es cada deuda. Se maneja con flechas, Enter y Escape, igual que Gastos.

- **El gasto de una visita no se borra desde Gastos.**
  Antes se podía borrar y quedaba la deuda descuadrada. Ahora se corrige desde la visita.

### Visitas de proveedores (ingreso de mercadería)

- **Nuevo: corregir o anular una visita con el turno abierto.**
  Antes, si se cargaba mal, no había cómo arreglarlo. Ahora se puede corregir o anular, siempre con un motivo. Sale un comprobante igual al de Gastos. Lo de antes queda gris y tachado, para que se vea qué cambió.

- **Si se le pagó de más, queda saldo a favor.**
  Al corregir una visita, si sobra plata pagada, queda como saldo a favor con ese proveedor.

- **El pago de la visita y el de deuda anterior van separados.**
  Antes se mezclaban en un solo número. Ahora se ve cuánto se pagó por la mercadería de hoy y cuánto por deuda vieja, y los dos se pueden corregir.

- **Los insumos que no se venden se recuerdan.**
  Bolsas, bandejas y cosas así: antes había que escribirlos cada vez. Ahora la app recuerda el nombre, la forma de pago y el último precio de cada proveedor, sin crearlos como productos de venta. Se comparte entre los dos locales.

### Fiados

- **Fiados es un tablero nuevo.**
  Antes era una lista que crecía sin fin, con el texto cortado. Ahora es una tabla:
  - Filtros **Deben · A favor · Todos**.
  - Se ordena por nombre, por último movimiento o por saldo.
  - Al tocar un cliente, a la derecha aparece su ficha con el saldo y cada movimiento.
  - Con las flechas ↑ ↓ se pasa de un cliente a otro.

- **El buscador encuentra a todos.**
  Antes, los clientes que estaban al día no aparecían. Ahora se busca por nombre, teléfono o DNI, y aparecen también los que no deben nada.

- **Cada movimiento dice quién lo hizo y por qué.**
  Antes decía la PC. Ahora dice la cajera o el admin que lo hizo, y el motivo si lo hay.

- **Cancelar una deuda pide motivo.**
  Antes se cancelaba sin explicación. Ahora hay que escribir por qué, y queda anotado.

- **Se ve el saldo a favor.**
  Si un cliente pagó de más, ahora aparece «a favor» en vez de quedar escondido.

- **Anular un fiado devuelve bien la deuda.**
  Antes podía quedar mal la cuenta del cliente. Ahora:
  - El aviso dice exactamente qué le pasa a la deuda.
  - Si había una seña en el mismo ticket, se anula también.
  - Si el cliente ya pagó algo después, avisa antes de confirmar.

- **Las fechas de vencimiento son las de Argentina.**
  Antes, a veces se veía un día corrido.

### Turnos cerrados (historial)

- **Nuevo: corregir un turno ya cerrado.**
  Antes, un turno cerrado no se podía tocar. Ahora, en los turnos de esta semana y la anterior, la cajera y el admin pueden:
  - Corregir el cierre.
  - Anular una venta. Si era fiado o a cuenta de proveedor, la deuda vuelve.
  - Agregar una venta olvidada (total, cómo se cobró y motivo).
  - Agregar un gasto olvidado o anular un gasto.
  - Corregir o anular una visita de proveedor.

  Siempre con motivo. Queda anotado quién lo hizo, cuándo, y cómo estaba antes y después, en «Correcciones» dentro del turno. Lo que se cerró originalmente no se borra.

- **El filtro «hasta» del historial incluye todo el día.**
  Antes dejaba afuera lo de la noche del último día.

### Para los jefes

- **Resumen → Fiados, más corto.**
  Antes listaba a todos los clientes con todos sus movimientos. Ahora muestra los totales y los 5 que más deben, con un botón «Ver todos en Fiados».

- **Cuenta de cada proveedor, completa.**
  Se ve cada visita y cada pago. La cajera también la puede ver, sin poder cambiar nada. El historial abre en el local que se está consultando.

- **«A cuenta de proveedor» se ve donde corresponde.**
  Aparece en el historial de ese proveedor, no mezclado en el Resumen.

- **La ventana dice «Arimark».**

### Arreglos que no se ven, pero importan

- El cierre guarda bien cuánto quedó en la caja para el turno siguiente.
- La plata de un turno ya cerrado no la puede pisar nadie por error, ni siquiera el admin.
- Una PC que no abrió un turno no cambia sus números.
