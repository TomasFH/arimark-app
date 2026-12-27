# Cambios por versión

Para recordar qué se hizo en cada versión: una línea corta por cosa, en palabras de todos los días. Se actualiza con cada cambio, no recién al armar el instalador. Lo nuevo va arriba. El detalle («antes / ahora») está en `docs/NOVEDADES.md`.

Empezó con la 0.7.12. Para versiones anteriores, ver Novedades.

---

## En preparación (después de la 0.9.0)

**Nuevo**
- Resumen: ahora los jefes pueden cargar ahí mismo lo que pagaron por las medias reses y el delantero.
- Resumen: si falta algún precio, ahora avisa que el número real es menor y te lleva a cargarlo.
- Registrar gasto: ahora se puede elegir si vino en bolsa, caja, cajón o paquete.
- Registrar gasto: ahora se anotan los kilos de cada bolsa y la app suma el total. Lo recuerda para la próxima.
- Conteo de stock: ahora se puede poner 0 cuando no queda nada.
- Conteo de stock: ahora los conteos terminados se ven desde cualquier PC.
- La app ahora guarda sola una copia de seguridad por día en la PC.

**Cambió**
- Mercadería recibida: diseño nuevo, con las visitas a la izquierda y el detalle de la elegida a la derecha.
- Mercadería recibida: las visitas sin el precio de las medias reses ahora dicen «Falta el precio».
- Registrar gasto: las opciones del peso ahora dicen «Todas iguales», «Una por una» y «Peso total».
- Mercadería recibida: ahora se ve cuántas bolsas y cuántos kilos llegaron.
- Mercadería entre locales: ahora el producto se elige de la lista del catálogo.
- Conteo de stock: ahora entran muchos más productos en la pantalla y Enter pasa al siguiente.
- Conteo de stock: ahora se pueden sumar pesos en el mismo campo (12,5+2,3) y se ve cuánto da.
- El icono del escritorio ahora dice solo «App de gestión para carnicerías».

**Arreglado**
- Conteo de stock: abrir un conteo terminado y cerrarlo ya no lo marca como editado.
- El aviso para cerrar la app ya no queda detrás de otra ventana, y su Enter ya no puede confirmar un cobro abierto.
- Kilos: escribir o corregir 1.000 kg o más ya no los convierte en 1 kg.

---

## 0.9.0 — 23 de diciembre de 2026

**Nuevo**
- Caja: ahora se puede dejar una venta en espera y seguir con otra.
- Caja: si falta asignar un producto, al cobrar te lleva a ese producto.
- Abrir turno: si quedó abierto el turno de otra cajera, ahora avisa y se cierra ahí.
- Historial de turnos: ahora dice quién cerró un turno que quedó abierto.
- Cerrar caja y Abrir turno: ahora se pueden escribir sumas, como 45000+12000.
- Caja cerrada: la imagen se copia sola para pegarla en WhatsApp.
- Caja cerrada: ahora dice quién cerró.
- Efectivo por digital: ahora se le puede cobrar un recargo al cliente.
- Mercadería entre locales: ahora se mandan varios productos juntos.
- Mercadería entre locales: ahora se puede deshacer al cancelar un envío.
- Mercadería entre locales: ahora se ve a qué hora se cargó cada envío y quién lo cargó y lo recibió.
- Control de talones: ahora se puede explicar un talón sin venta.
- Proveedores: ahora hay un buscador.
- Proveedores: ahora la cajera puede consultarlos desde el Menú y saldar una deuda ahí mismo.
- Proveedores: si un jefe con una caja abierta salda una deuda, ahora elige si la plata sale de la caja o de afuera.
- Consultar turno: ahora se puede tocar una seña, un vale o una entrega parcial para ver el detalle.
- Empleados: ahora hay un buscador y se puede filtrar por local.
- Cobro dividido: ahora dice desde cuánto efectivo hay descuento.
- Cobro dividido: ahora se entiende mejor el descuento por efectivo, y con «?» se ve la cuenta.
- Cobro dividido: ahora avisa cuánta plata de menos se cobra al poner un descuento a mano, y con «?» explica por qué.
- Al confirmar una venta, el aviso ahora dice cuánto se cobró.
- Ahora hay un aviso al guardar un gasto, un ingreso, un cobro de fiado o un sueldo.
- Ahora se puede volver a la pantalla anterior con la tecla Escape.
- Ahora se puede elegir el tamaño de la app: Chico, Normal, Grande o Muy grande.

**Cambió**
- Diseño nuevo, más ancho y ordenado: Proveedores, Resumen, Cerrar caja, Caja cerrada, Historial de turnos, Pagar sueldos, Registrar pedido, Registrar gasto, Empleados, Gestión de locales, Vales, Sebo y Mercadería entre locales.
- Registrar gasto: ahora se ve el total a pagar, con la deuda anterior incluida, y cuánto queda debiendo.
- Mercadería entre locales: se toca un envío de la lista para ver el detalle.
- Los avisos se ven igual en toda la app y se van solos.
- Contador de billetes: escribís la cantidad o el monto y el otro se completa solo.
- Consultar turno e Historial de turnos: Gastos, Aportes, Señas y Vales ahora se ven todos igual.
- Consultar turno e Historial de turnos: lo último ahora aparece arriba en todas las pestañas.
- Consultar turno: un gasto anulado ahora queda tachado en la lista.
- Pedidos: si se devuelve en efectivo una seña del mismo turno, ahora queda tachada y no se cuenta.
- Los botones rojos ya no se ponen verdes al pasar el mouse.
- Consultar turno e Historial de turnos: lo anulado ya no se cuenta en el número de cada pestaña.
- Abrir turno: contar los billetes ahora es opcional.
- Mercadería recibida: cada visita muestra cuánto se debía, cuánto entró, cuánto se pagó y cuánto queda.
- Mercadería recibida: la cuenta del proveedor se abre ahí mismo.
- Caja: con un ticket sin número de producto, ahora se pone el precio por kilo.
- Catálogo: «Editar precios y números» va directo a los precios.
- Control de talones: al volver, sigue donde quedó.
- El zoom de cada una pasa solo al tamaño más parecido.
- En un monitor chico, el tamaño más grande es Grande.
- Pedidos: el total siempre se ve y los nombres largos van en dos renglones.
- Mercadería recibida, Mercadería entre locales, Catálogo, Empleados, Historial y Resumen: ya no se cortan los nombres con la letra grande.
- Los avisos y saldos se leen bien en modo claro y en modo oscuro.
- Caja: los botones van en un renglón y la carga manual, en una fila.
- Caja: los nombres largos de los productos se leen mejor.
- Cobrar venta: las formas de pago van arriba, con color, y la nota se abre al tocarla.
- Cobrar un pedido: todo lo que se paga en efectivo, también la seña, ahora lleva el descuento aunque haya una parte digital.
- Cobro dividido: el botón que completa el monto ahora es igual de alto que los campos.
- «Entre locales» ahora se llama «Mercadería entre locales».
- «Descuentos» ahora se llama «Descuentos y recargos».

**Se quitó**
- La casilla «Pedido prioritario».
- El acceso al celular para carniceros, por ahora.
- El botón «Actualizar» donde no hacía falta.

**Arreglado**
- Registrar gasto: lo que se paga de la deuda de otro local ya no aparece como saldo a favor.
- Cobrar un pedido: si la seña cubre todo, ahora se puede confirmar.
- La venta cargada ya no se borra al ir a otra pantalla.
- Un pago a un proveedor ya no aparece partido en dos.
- Consultar turno: las ventas ya no se ven por detrás del encabezado.
- Abrir turno: si no se anotó cuánto quedó, ya no aparece el monto de un turno más viejo.
- Saldar deuda: ahora se ve cuánto queda debiendo mientras se escribe el pago.
- Consultar turno: las filas sin nada más para mostrar ya no se abren vacías.
- Consultar turno: la nota y el concepto ya no aparecen dos veces.
- Consultar turno: si el turno lleva muchos días abierto, ahora se ven todas las pestañas.
- Resumen: un gasto anulado ya no aparece en la lista de Gastos.
- Control de talones: la venta dudosa ahora se ve entera.

---

## 0.8.2 — 16 de diciembre de 2026

**Nuevo**
- Sebo: casillero aparte para los huesos («Sebo (kg)» y «Huesos (kg)»), con un solo importe por la entrega.
- Resumen → Mercadería: recuadro «Sebo y huesos» con cada entrega y su detalle.
- Mercadería recibida: el peso de cada media res al abrir la visita.

**Cambió**
- «Liquidación» pasa a llamarse «Pagar sueldos».
- Resumen: «Deuda de ahora» pasa a llamarse «Total de fiados».
- La venta de sebo aparece como «Sebo y huesos».

**Se quitó**
- «Clientes especiales» del panel de los jefes (escondido, no borrado).

**Arreglado**
- Volver de Fiados ya no reinicia el Resumen.
- Pollo: el nombre del local ya no se corta y las columnas quedan alineadas.
- «Ventas por hora» ya no tiene barra de desplazamiento.

---

## 0.8.1 — 14 de diciembre de 2026

**Nuevo**
- Cobro: casilla «Recargo» en %, con cualquier medio de pago, en el fiado y a cuenta de proveedor.
- En crédito, la casilla del recargo se ve más grande, arriba de las cuotas.
- Historial y ventas del turno muestran el recargo de cada venta.

**Cambió**
- Recargo y descuento no van juntos en la misma venta.

---

## 0.8.0 — 13 de diciembre de 2026

**Nuevo**
- Historial: cada turno cerrado dice «Dio bien», «Faltó $…» o «Sobró $…».
- Historial: después de una corrección se ve cómo dio al cerrar y cómo quedó.
- Locales: margen de la caja para todos los locales (arranca en $1.000).
- Franja «Sin internet» cuando se corta la conexión con la app abierta.
- Liquidación: «Anular pago», con motivo.
- Liquidación: dice quién registró cada pago.

**Cambió**
- El cierre de caja dice «Dio bien» dentro del margen, en vez de «Faltante» o «Sobrante».
- Detalle del turno más corto: lo demás, en «Ver detalle».
- «Corregir cierre» va al lado del título «Caja».
- Un turno se corrige solo desde la PC donde se abrió.

**Se quitó**
- «Se retiró» del detalle del turno (repetía lo entregado).

**Arreglado**
- Los turnos que empiezan después de las 21 aparecen en su día en el Historial.
- «Quedó en la caja» aparece una sola vez.
- Un turno de otra PC ya no muestra correcciones que daban error.
- Al volver internet, los saldos de deudas se confirman enseguida.

---

## 0.7.15 — 12 de diciembre de 2026

**Nuevo**
- Contador de billetes en Menú → Caja, con borrador durante el turno.
- Resumen → Ventas: línea «Sin saber el medio».
- Deudas: aviso «Saldo sin confirmar: falta internet».

**Cambió**
- El Resumen suma las correcciones hechas después de cerrar un turno.
- «Ver cuenta» abre en el local que se está mirando.
- Sin internet, «Saldar deuda» registra el pago; «Ajustar deuda» espera a que vuelva la conexión.
- «Ajustar deuda» avisa si un local no se conecta hace más de media hora.
- En el Menú de la caja dice «Saldar deuda».

**Se quitó**
- «Cambiar forma de pago» en el Historial: se anula la venta y se carga de nuevo.

**Arreglado**
- El saldo de una deuda ya no aparece inflado cuando falla internet.
- Lo cargado sin internet suma al saldo apenas sube, y nada se cuenta dos veces.
- Borrar un gasto con deuda sin internet se borra en la nube cuando vuelve la conexión.
- Una conexión mala ya no cierra la sesión de la cajera.

## 0.7.14 — 11 de diciembre de 2026

**Nuevo**
- La versión se ve abajo en la pantalla de ingreso.
- Pedidos: «Más adelante» con un calendario de los días que tienen pedidos.

**Cambió**
- La pantalla de ingreso queda siempre en 120 %; el zoom de cada una se pone recién al entrar.
- Control de talones: lo revisado se guarda sin «Terminar»; el Historial lo muestra «En curso» y sube a la nube al pausar o cerrar.
- Pedidos abre en «Hoy», muestra arriba solo los próximos 7 días y marca el día que se está viendo.
- Pedidos: la rueda mueve las fechas de costado y el detalle tiene su propio desplazamiento.

**Se quitó**
- El dibujito de Enter en «Cobrar».

## 0.7.13 — 11 de diciembre de 2026

**Nuevo**
- En Consultar turno, una venta cobrada con varios tickets dice «(N tickets)».

**Cambió**
- El zoom es de cada cajera, no de la PC. Al actualizar, todas arrancan en 100 %.
- Pedidos se ve por día, con el detalle a la derecha y cobro con Enter. Sin «Listo» ni «Pendiente» por ahora.

**Arreglado**
- Los productos repetidos «Falta PLU» se unen solos en el que tiene PLU.
- «Otros» (999) llega a todos los locales.

## 0.7.12 — 11 de diciembre de 2026

**Nuevo**
- Control de talones con el lector: verde, amarillo y rojo. Se abre en Menú → «Controlar talones» o desde el Historial.
- En la caja, escanear el código del total de cada ticket: junta sus productos y revisa la suma.
- Buscar una venta por monto, en «Consultar turno» → Ventas y en el Historial.
- Venta olvidada sin forma de pago: queda «Sin saber el medio» y se puede cambiar después.

**Cambió**
- «Otros» (999) pide solo el importe, sin kilos.
- Las correcciones de un turno tienen menos texto.
- Los avisos rojos y verdes tienen color de fondo.

**Arreglado**
- «Otros» ya no se carga en las Kretz.
- Las ofertas vuelven a saber de qué corte salen, y en un pedido ocupan el renglón de su corte.
