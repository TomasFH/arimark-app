# Dominio funcional de Stock

Este documento es la fuente de verdad para la **Fase 8 (Stock)**. Las reglas del proyecto la llamaban «Fase 6» de cuando el plan tenía menos fases: es la misma. Registra las decisiones acordadas con los dueños del negocio y con el desarrollador, y el criterio de diseño del sistema.

La charla con los dueños y el carnicero ya se hizo (jul 2026). El desarrollador lo confirmó el 2026-12-03. El bloqueo general quedó levantado. Siguen bloqueados solo los puntos de «Decisiones pendientes» al final.

**Revisión 2026-12-03.** Se agregaron las decisiones del desarrollador de esa fecha, el modelo de mercadería y familias con su herramienta en el catálogo, las formas de compra del proveedor, las estadísticas por producto y una lista de lo que la app ya tiene, para reusarlo y no duplicarlo. Las secciones marcadas **Propuesta** todavía no están decididas. El diseño sigue abierto: no está cerrado ni publicado.

**Revisión 2026-12-10.** El desarrollador respondió punto por punto. Se agregaron sus decisiones de esa fecha (16 a 32): nada es exacto, ni bolsas ni huevos; permisos de la herramienta de familias y dónde arranca (el Mapa del catálogo); envíos entre locales; devoluciones; comida del personal; alertas; pollo y cerdo. Se corrigió «Lo que ya existe»: los vínculos oferta → corte están vacíos y las bolsas ya tienen PLU.

**Revisión 2026-12-10, segunda tanda.** El desarrollador aprobó las propuestas que no comentó y agregó las decisiones 33 a 40: el PLU decide si es oferta o común, bolsas nuevas desde la visita, rentabilidad de la vaca y el pollo por el total, la comida del personal no es un vale, quién carga el descarte, la tolerancia se observa antes de fijarla y el conteo lo carga la cajera.

**Revisión 2026-12-10, tercera tanda.** Decisiones 41 a 45: recetas postergadas, bolsas de arranque fuera del stock, número de bolsa nueva sugerido y no impuesto, «Salida de mercadería» con motivos opcionales, y la milanesa de pollo dentro de la familia del pollo.

No contiene migraciones ni algoritmos. Sí nombra dónde vive cada pieza que ya existe, para quien programe.

---

## Vocabulario

Dos cosas distintas se llaman «bolsa» en el local. No mezclarlas:

- **Bolsas para el cliente:** las que se le dan al cliente para llevar la compra. Son productos del catálogo (bolsa ecológica, blanca, negra) y se venden por unidad desde la caja.
- **Envase del proveedor:** como llega la mercadería. Puede ser una bolsa (patitas de pollo congeladas, 5 kg), una caja o un cajón (pollo, maples). Desde el 2026-12-27 la visita deja elegir cajón, bolsa, caja o paquete.

No usar la palabra «bulto» en la app ni en los documentos.

Otras palabras de este documento:

- **Mercadería:** lo que hay en la cámara y se cuenta. Es lo que tiene stock (Asado, Vacío, Patitas de pollo, Huevo, Bolsa blanca).
- **Producto de venta:** lo que tiene PLU y se cobra (Asado, Asado x2kg, Vacío pieza entera).
- **Familia:** una mercadería con todos los productos de venta que salen de ella. En pantalla, «Vacío» con sus variantes: Vacío, Vacío x2kg, Vacío pieza entera.
- **Variante u oferta:** cada producto de venta dentro de una familia, incluido el común.

---

## Decisiones del desarrollador (2026-12-03)

1. **Sin apodos de clientes.** No se cargan «costillar», «gancho de chorizo» ni otros nombres de mostrador. La cajera sabe que costillar es la pieza entera de asado. Si una pieza lleva otro precio, lo deciden el carnicero, la cajera o los dueños en el momento: no es de la app.
2. **Familias armadas a mano, con una herramienta para cajeras y admins.** Una oferta «sale de» un producto. Se agranda el vínculo que ya existe. La app no decide sola si algo es oferta mirando los kilos del nombre. Las familias se arman desde el catálogo sin llamar al programador (ver «La herramienta de familias»).
3. **Dónde agrupa la familia:** ingreso de mercadería, envíos entre locales, conteo, lista de pedidos y balance semanal. En ninguno interesa separar Asado de Asado x2kg. En la lista de pedidos va la familia arriba y sus variantes debajo.
4. **Fresco y congelado se anota solo en el conteo.** Nadie va a registrar cada vez que congela o descongela.
5. **Rendimiento de la media res: arrancar con una referencia publicada.** No se va a despostar una media res pesando corte por corte. Se toma un promedio publicado como punto de partida, se acepta que no es exacto y se mejora con el tiempo. Mejor algo imperfecto que nada.
6. **El objetivo es controlar todo, por partes.** El orden de arranque se propone en «Orden de trabajo».
7. **Bolsas para el cliente entran en el stock.** Los dueños quieren saber cuántas debería haber, para que salte si se dan sin cobrar (`docs/POST_1.0.md`, anotado 2026-12-01).
8. **La nube, lo mínimo posible.** La idea es un resumen al cerrar cada turno.
9. **Precio abierto (PLU 998/950): «Sin corte» es una salida de apuro.** Elegir el corte sigue siendo opcional para no trabar una venta, pero no tiene que volverse costumbre. El admin ve cuántas ventas quedaron sin corte, qué parte del total son y qué cajera las hizo.
10. **Los carniceros no usan la app.** Todo lo carga la cajera o el admin. La cajera no tiene que registrar transformaciones (picada, milanesas) ni andar pendiente del stock.
11. **Envíos entre locales:** el sistema actual quedó incompleto y hay que rehacerlo. No es la prioridad ahora, pero el stock no puede leerlo tal como está.
12. **El conteo guarda lo que había en ese momento.** Si mañana cambia el PLU o el nombre, el registro viejo no se rompe.
13. **La picada no lleva receta.** Se hace con recortes que no se venden y con restos que quedan en los huesos. No hay forma razonable de estimarla desde la venta. Milanesas y hamburguesas sí pueden llevar receta.
14. **Estadísticas por producto en el balance semanal:** más vendidos, los que más rentabilidad dejan y similares, agrupados por familia.
15. **Bola y cuadrada se separan en dos PLU**, aunque tengan el mismo precio. Hoy son un solo PLU («Bola/cuadrada pieza», 406). Es la pieza entera: Bola de lomo (17) y Cuadrada (18) ya están separadas.

## Decisiones del desarrollador (2026-12-10)

16. **Nada es exacto, ni siquiera lo que se vende por unidad.** Un maple con un huevo roto va al fondo y termina en las milanesas. Una bolsa se le regala a quien hizo una compra grande, se cae al piso o la usa la cajera. Nadie lo va a anotar, y no tiene sentido pedirlo. Todo el stock es aproximado: la app dice «debería haber unas X» y muestra la diferencia con el conteo. Se acepta una tolerancia; cuánta, se define después. Esto reemplaza la idea de «stock exacto» para bolsas y huevos.
17. **Familias: cajeras y jefes hacen lo mismo.** Crear una familia, sumar o sacar productos y agregar variantes. Cada cambio queda con quién lo hizo y cuándo.
18. **La herramienta arranca en el Mapa del catálogo.** En el panel de detalles de un producto, un botón para relacionarlo con otros. Las cajeras ya ven el Mapa.
19. **Las familias las propone Claude.** Las ofertas son casi las mismas en cualquier carnicería (Asado x2kg, Vacío pieza entera). Al llegar a ese paso, Claude lee el catálogo, propone qué productos van juntos y lista los que quedaron sueltos. El desarrollador lo revisa antes de cargarlo. Una variante que todavía no existe (Asado pieza entera) se puede crear desde la familia.
20. **Fresco y congelado: se posterga.** El primer conteo no los distingue.
21. **El delantero también lleva tabla de rendimiento**, como la media res.
22. **Kilos por envase del proveedor: aprobado.** Ver «Formas de compra del proveedor».
23. **Milanesas x3kg: se posterga.** Se sigue cobrando con el PLU 343.
24. **Recetas:** el desarrollador lo habla con los jefes. Todavía no hay números.
25. **Devoluciones de clientes: el motivo sale de una lista fija, sin texto libre.** Para empezar, dos: «se arrepintió» (vuelve al stock) y «estaba en mal estado» (va a descarte). El segundo es el más común. Ver «Devoluciones de clientes».
26. **Consumo interno es la comida del personal.** Ver «Comida del personal».
27. **Envíos entre locales:** cómo tienen que funcionar, en «Envíos entre locales».
28. **Alertas de stock bajo: solo para los jefes, nunca en la caja.** Los carniceros ven antes que nadie lo que se acaba. Alcanza con que, en la pantalla de stock, el jefe pueda ordenar por lo que menos hay estimado y verificarlo.
29. **«Otros» (999) y «Sin corte»: cuanto menos, mejor.** No es una prohibición ni hay un número fijo («una o dos por semana» era un decir). Cuanto menos se usen, más precisa la información. Los jefes van a pedir que se usen lo menos posible. No se diseña nada más para esto.
30. **Devolución al proveedor: casi no pasa.** La mercadería se controla al recibirla. Queda fuera del primer alcance.
31. **Venta anulada: casi siempre es un error de carga.** La cajera la anula y la vuelve a cargar bien. Para el stock, una venta anulada no existió.
32. **Las familias se trabajan como un proyecto aparte** (paso 1 del orden de trabajo).

### Segunda tanda (2026-12-10)

33. **Aprobado lo que el desarrollador no comentó** de las propuestas del mismo día. Si el local que recibe corrige un envío, vale lo corregido para los dos locales. La bola va en el 406 y la cuadrada en el 412. El congelado, cuando llegue, es un segundo número del conteo. El pollo es una sola familia por kilo. Al anular, la cajera elige el motivo de una lista fija.
34. **El PLU decide si es oferta o común, nunca los kilos.** Cuando el cliente pide «asado del medio» (la mejor parte), se cobra al precio común aunque pase de 2 kg: el carnicero lo pesa con el PLU común. Al cobrar un pedido de «Asado», la etiqueta dice qué se cobró. Si es «Asado x2kg», el renglón pasa a la oferta; si es «Asado», queda común. La app no adivina por el peso.
35. **Bolsa nueva desde la visita.** Al cargar bolsas, se elige de la lista de bolsas. Si no está, se crea ahí mismo, con un nombre que no repita otro, su precio de venta y el siguiente número libre de las bolsas. Cuántas trae el paquete lo dice el paquete o la boleta.
36. **Rentabilidad de la vaca y del pollo, por el total.** La vaca se paga por media res y el pollo entero, así que no se sabe cuánto costó cada corte o presa. Se muestra cuánto deja la vaca entera y cuánto deja el pollo entero. El cerdo, que viene por cortes con su precio, sí se muestra corte por corte.
37. **La comida del personal no es un vale.** Un vale se cobra; la comida, hasta el tope, no. Tiene que tener sentido también para otras carnicerías. No se implementa todavía: el desarrollador lo habla con los jefes, que fueron quienes lo propusieron.
38. **El descarte lo carga cualquiera:** en general la cajera, y también los jefes. Queda quién lo hizo. Va en una opción nueva del menú del POS; para los jefes, ver «Salida de mercadería».
39. **Tolerancia: no se fija al principio.** Depende del producto. Las primeras semanas solo se miran las diferencias entre lo estimado y lo contado, para conocer promedios y comportamientos. Después se decide producto por producto. (La tolerancia de plata, en cambio, el desarrollador la conoce por experiencia.)
40. **El conteo lo carga la cajera.** Lo pide la jefa. Hoy cuentan los carniceros, y el desarrollador preferiría que siguiera así, pero por ahora se acepta. Si la app demuestra que ahorra tiempo, más adelante los jefes podrían pasarles tareas a los carniceros. Mientras tanto, la pantalla de conteo tiene que ser rápida.

### Tercera tanda (2026-12-10)

41. **Recetas: se postergan.** Que la receta descontara solo los huevos quedaba corto: las milanesas llevan sobre todo carne, y son muchos kilos por semana. Pero el corte varía y armar recetas es complejo para esta etapa. Primera etapa: los elaborados se cuentan el domingo y no descuentan nada. Ver los datos en «Elaborados».
42. **No todas las bolsas son stock.** Las que se venden (900 a 902 y las que se agreguen) sí. Las de arranque, que envuelven los cortes y no se cobran, no: en la visita se cargan como «No se vende», que ya existe, y solo suman a la plata.
43. **El número de una bolsa nueva se sugiere, no se impone.** La app propone el siguiente libre desde el 903 y la cajera puede elegir otro. Solo avisa si el número ya está usado.
44. **Salida de mercadería:** una sola opción para todo lo que sale sin venderse. Los motivos se sugieren y no son obligatorios, y cubre también el consumo de los jefes. Ver «Salida de mercadería».
45. **La milanesa de pollo entra en la familia del pollo**, sin receta: cada kilo vendido descuenta un kilo de pollo. Descuenta un poco de más por el rebozado, y el conteo lo corrige. Es la única excepción a la decisión 41: las milanesas de carne y de cerdo siguen sin descontar nada.

### Cuarta tanda (2026-12-15)

Salió de pasar a la app el balance semanal de Camarones del 14/12.

46. **Tren de bife: PLU 413, por kilo, $17.000.** Son tres bifes juntos (ancho, angosto y mediano) en una sola pieza. Hoy lo lleva un solo cliente y se cobraba con «Precio especial» (998), así que la venta no descontaba de nada; en el balance había 60 kg. Que lo compre una sola persona no quita que sea mercadería: tiene PLU igual que el Mocho (34). No es un apodo (decisión 1): es una pieza física distinta. **Para el stock:** no es una variante de una familia, porque mezcla tres cortes. Se trata como la media res y el delantero: mientras está entera se cuenta como tren de bife; cuando la cortan, sus kilos pasan a cada bife. Cómo se registra ese paso se decide al llegar al stock.
47. **Marucha: PLU 30, $15.000.** Se cobraba con «Asado x2kg» porque valía lo mismo, y sus ventas se mezclaban con las del asado.
48. **Recorte = Carnaza común (28).** Lo que queda de los cortes y se raspa de los huesos. No lleva PLU propio.

### Quinta tanda (2026-12-24)

Respuestas del desarrollador con su papá, que es carnicero.

49. **Falda:** la de puchero y la parrillera se cuentan juntas. Una sola familia, «Falda» (6, 312 y 313).
50. **Mocho (34):** trae el «entero» (cuadrada, tortuguita y peceto), la nalga con su tapa, y el osobuco. La tortuguita va una sola vez. Una lámina de otra carnicería que mandó el desarrollador (26/12) suma **cuadril, colita de cuadril y bola de lomo**. **Falta confirmar** si el mocho que se vende acá también los trae.
51. **Centro de entraña:** no es la entraña común. Es achura y no tiene PLU propio. El desarrollador supone que hoy se cobra como Entraña (33). **Falta confirmarlo** (26/12); hasta entonces no se une con Entraña.
52. **Bifes angostos, bife de chorizo y bifes con lomo:** una sola pieza que se corta en el momento. Se cuentan juntos.
53. **Bifes anchos, ojo de bife y marucha:** se entendió lo mismo, una sola pieza con los tres. **Falta confirmar** la marucha. Asado (1) y asado americano (3) también van juntos (26/12): es la misma pieza, el costillar, cortada distinto.
54. **Rendimiento de la media res:** el papá del desarrollador dice que tendría que salir del balance. Sirve como control, pero no alcanza solo: ver «Aprender sin despostar».
55. **Pollo:** lo que se anota es el peso del pollo solo, sin cajón. No se descuenta nada. Si viene algo congelado, no se tiene en cuenta.
56. **Pollo de campo (101):** queda aparte, en duda. Hoy se usaría para cobrar otro precio en algún caso que no se recuerda. El 26/12 el desarrollador dijo que cree que es el mismo pollo, cobrado más caro. Falta preguntar. Si es el mismo, al pollo común le van a faltar esos kilos.
57. **Comida del personal: se quiere.** La app mira que no se pase de un tope de kilos; lo que se pasa se registra solo como vale, y se tiene que poder deshacer. Falta el tope, si es por persona y por día, y la confirmación de los jefes.
58. **«Sin corte» y «Otros»:** el objetivo es que no se usen. Hoy son frecuentes porque la app está en pruebas.
59. **Ventas mientras se cuenta:** si la app avisa, que no moleste pero que no pase desapercibido.
60. **Hora en el conteo:** al desarrollador no le interesa guardarla. **Queda por resolver:** el aviso de la decisión 59 y la comparación con las ventas del domingo la necesitan por dentro, aunque no se muestre. **Hecho el 27/12:** se guarda por renglón, sin mostrarla. Si se corrige el número otro día, la hora no cambia.
61. **Conteo:** tiene que aceptar «no queda nada» y poder consultarse desde cualquier dispositivo. **Hecho el 27/12** en las PCs (rama `claude/tercera-vuelta-rediseno`).
62. **Envases con kilos:** lo que importa son los kilos, como en el pollo por cajón. 3 bolsas de 5 kg entran como 15 kg.

---

## Filosofía del sistema

El sistema no aprende solo ni modifica reglas de negocio automáticamente. Tiene memoria, no autonomía.

Principios no negociables:

- **La aplicación registra, no supone.** Si un hecho ocurrió, queda registrado con fecha, origen y quién lo cargó. Si no se registró, el sistema lo ignora o lo estima explícitamente.
- **La aplicación proyecta, no afirma.** Cuando la información real no está disponible, el sistema calcula una disponibilidad estimada usando perfiles aprobados, y la comunica como estimación, nunca como certeza.
- **La aplicación conserva evidencia, no la descarta.** Ninguna corrección, conteo ni ajuste borra los eventos históricos. La historia es inmutable; el estado actual puede actualizarse, pero siempre dejando trazabilidad.
- **La aplicación sugiere, no decide.** Cuando el análisis histórico detecta que los datos observados divergen sistemáticamente de los perfiles vigentes, el sistema puede sugerir una recalibración. La decisión de aplicarla siempre queda en un administrador.

El objetivo del módulo no es reemplazar el criterio del carnicero. Es conservar años de información organizada y consultable para detectar tendencias que la memoria humana no puede mantener.

---

## Tres capas conceptuales

Toda información del sistema pertenece a exactamente una de estas tres capas. No mezclarlas es la decisión de diseño más importante del módulo.

### 1. Hechos observados

Son eventos que ocurrieron en el negocio y cuya existencia se constata o declara. Son la materia prima del sistema.

El sistema los almacena tal cual fueron registrados, con fecha y contexto. No los modifica retroactivamente.

Ejemplos: ingreso de una media res, una venta confirmada, el resultado de un conteo físico, el descarte de mercadería vencida.

### 2. Estimaciones operativas

Son cálculos derivados de hechos observados mediante reglas configuradas y aprobadas por un administrador.

La distinción clave: **el hecho es real; la estimación es la distribución probable de ese hecho**. Por ejemplo, una media res ingresó realmente. Lo que el sistema estima, usando el perfil de rendimiento vigente, es cuántos kilos de asado, vacío y otros cortes probablemente quedaron disponibles tras el desposte, cuando ese desposte no fue pesado corte por corte.

Las estimaciones se calculan en el momento en que se necesitan y usan siempre el perfil vigente en ese instante. El historial de qué perfil se usó en cada momento debe conservarse para poder auditar o recalcular.

### 3. Correcciones observadas

Son conteos físicos o ajustes deliberados que actualizan la disponibilidad actual.

Una corrección no borra las estimaciones anteriores ni convierte retroactivamente el pasado en certeza. Registra que en una fecha determinada se observó una disponibilidad real, y deja explícita la diferencia frente a lo que el sistema estimaba en ese momento. Esa diferencia es información valiosa: permite detectar si el perfil de rendimiento subestima o sobreestima sistemáticamente un corte.

---

## Mercadería, productos de venta y familias

**Decidido** (decisiones 1 a 3). Es la base del módulo: sin esto el stock no puede sumar ni restar.

- La **mercadería** es la unidad del stock. Se cuenta en kilos o en unidades.
- Cada **producto de venta** dice de qué mercadería sale y cuánto descuenta:
  - por kilo, los mismos kilos de la venta (Asado x2kg descuenta de Asado los kilos vendidos);
  - por unidad, con un factor (Huevos x12 = 12 huevos, Maple = 30, Maple x2 = 60; media docena = 6).
- Un producto sin familia es una familia de un solo producto.
- **El PLU decide** si una venta es oferta o común, nunca los kilos (decisión 34).
- Los nombres no tienen que parecerse: Maple, Huevos media docena y Huevos x12 son la misma familia.
- La familia tiene su propio nombre, que es el título de la tarjeta («Vacío»). El producto común («Vacío» con PLU) es una variante más. Así la familia no se rompe si no hay producto común (Falda puchero x2kg) o si un día se desactiva. Hoy la «cabeza» de cada familia es el corte suelto con PLU: eso cambia.
- **Nombres del proveedor:** no son apodos de clientes. Cuando un proveedor escribe otro nombre en la boleta (bolsa chica, mediana, grande), la visita recuerda qué producto del catálogo es para ese proveedor. La memoria de compra por proveedor ya recuerda el nombre con que se anotó la última vez; se reusa eso.

Ejemplo:

| Familia | Variantes | Descuenta |
|---|---|---|
| Asado | Asado, Asado x2kg | los kilos vendidos |
| Vacío | Vacío, Vacío x2kg, Vacío pieza entera | los kilos vendidos |
| Huevo (unidades) | Huevos media docena, Huevos x12, Maple, Maple x2 | 6 / 12 / 30 / 60 |
| Bolsa blanca | Bolsa blanca | 1 por unidad vendida |

Caso que hoy no encaja: «Milanesas x3kg» (mezcla con precio que depende de qué milanesas lleva). Ver «Decisiones pendientes».

### La herramienta de familias

**Decidido** (descripción del desarrollador, 2026-12-03). La usan **cajeras y admins**.

- **Dónde:** dentro de la pantalla de catálogo que ya existe, no en una pantalla nueva. La cajera ya entra a esa pantalla, crea y edita fichas, pone precios y carga la balanza de su local. Arranca en el **Mapa**: el panel de detalles del producto tiene un botón para relacionarlo con otros (decisión 18).
- **Quién:** cajeras y jefes hacen lo mismo (decisión 17). Desactivar un producto sigue como hoy, solo los jefes: eso es del catálogo, no de la familia.
- **Lista:** una tarjeta por familia, con el nombre de la familia. Las ofertas no aparecen sueltas en la lista.
- **Al tocar una familia** la tarjeta se abre y muestra todas sus variantes, incluido el común: Vacío, Vacío x2kg, Vacío pieza entera.
- **«Agregar oferta»**, al final de la tarjeta abierta: abre el alta de un producto que queda en esa familia. No pregunta a qué familia pertenece, porque ya se sabe.
- **Alta desde otro lugar** (el catálogo, una visita): pregunta si el producto pertenece a una familia existente. Si no, queda como familia propia.
- **Sumar un producto que ya existe** a una familia, sin crearlo de nuevo.
- Cada cambio queda con quién lo hizo y cuándo (el catálogo ya guarda esa historia).

**Propuesta** sobre los detalles:

- En un producto por unidad, el alta pregunta cuánto descuenta: «¿Cuántos huevos trae?» → 6. En uno por kilo no pregunta nada.
- Un PLU nuevo hay que cargarlo en la balanza con lo que ya existe en el catálogo.
- **Los vínculos de hoy están vacíos** (ver «Lo que ya existe»): no hay nada que pasar. Las familias se cargan con la propuesta de Claude (decisión 19). La lista de 35 vínculos de octubre sirve de punto de partida para esa propuesta. Lo que quede afuera (Falda puchero x2kg) es familia propia hasta que alguien lo ubique.
- Las familias son las mismas en todos los locales.

---

## Formas de compra del proveedor

**Decidido** (2026-12-10, decisión 22). El problema real: la boleta dice «1 unidad» a un precio por unidad, pero esa unidad es una bolsa con 5 kg de patitas de pollo congeladas, y en el local las patitas se venden por kilo. En la memoria del proveedor Guido, Patitas de pollo quedó como «por unidad» (respaldo de la nube del 2026-12-02): es este caso.

- En la visita, un producto que se vende por kilo puede cargarse **por envase, con los kilos que trae cada envase** (dato de la boleta o de la etiqueta). La app calcula los kilos: 3 bolsas × 5 kg = 15 kg. El precio queda por envase, como en la boleta.
- Esos kilos por envase se recuerdan **por proveedor y producto**. Otro proveedor puede traer bolsas de 3 kg. Si cambia, la visita ya pregunta si recordar el cambio (eso existe).
- Si quieren precisión, pesan el total y tipean el peso real. Ese modo («peso total») ya existe para el cajón de pollo.
- El nombre del envase (bolsa, caja, cajón) también se recuerda por proveedor (hecho el 2026-12-27).
- Las unidades por envase ya existen para lo que se vende por unidad (Maple: cajón de 12). Sirven igual para las bolsas para el cliente (paquete de N bolsas).
- **Bolsas para el cliente, hoy** (revisado 2026-12-10): ya son productos del catálogo con PLU (900 ecológica, 901 blanca, 902 negra), y la visita del proveedor ya deja cargarlas en unidades. Ninguna de las tres tiene cargado cuántas bolsas trae el paquete. Eso falta para cargarlas por paquete («3 paquetes de 100»).
- **Bolsa nueva desde la visita** (decisiones 35 y 43): si la bolsa del proveedor no está en la lista, se crea ahí mismo con nombre, precio de venta y número.
  - Hoy «Agregar» crea el producto sin PLU. Para una bolsa de venta tiene que pedir número y precio; sin precio, el botón de bolsas (F7) no la muestra.
  - La app sugiere el siguiente número libre desde el 903 y la cajera puede elegir otro. Solo avisa si ya está usado. El rango de las bolsas termina antes del 950: el 950 es «Asado especial», el 998 «Precio especial» y el 999 «Otros».
  - Si los carniceros agregan bolsas desde la balanza, la nueva hay que cargarla en las balanzas, como cualquier PLU nuevo.
- **Bolsas de arranque** (decisión 42): las que envuelven los cortes no se cobran y no son stock. En la visita se cargan como «No se vende», que ya existe: suman a la plata, no crean producto y el proveedor las recuerda con su último precio.
- En el catálogo, las bolsas de venta se llaman «Bolsa ecológica», «Bolsa blanca» y «Bolsa negra». Si el proveedor las escribe «chica, mediana, grande», la visita recuerda cuál es cuál.

**Distinto:** el «gancho de chorizo» no es una forma de compra. Es una forma de pedir; al vender se pesa y la venta lleva los kilos. No necesita nada.

---

## Disponibilidad: una existencia total, clasificada por condición

El negocio no necesita dos inventarios independientes para fresco y congelado. Necesita una misma existencia del producto, clasificada por la condición en que se encuentra.

El **total de disponibilidad** de un producto es la suma de sus condiciones.

- **Disponible para venta inmediata:** mostrador y cámara refrigerada.
- **Congelado:** parte del total, pero el negocio lo lee distinto: si hay mucho, se compra menos o se vende primero.

**Decidido (2026-12-03):** la condición se anota **solo en el conteo** («cuánto hay fresco, cuánto congelado»). No hay eventos de congelar o descongelar. Otros estados (reservado, bloqueado) solo si crean una decisión operativa real.

**Postergado (2026-12-10, decisión 20):** el primer conteo no distingue fresco y congelado. **Decidido** para cuando se agregue (decisión 33): un segundo número en el renglón del conteo («de esos, cuántos congelados»), no una casilla en el producto, porque un mismo producto puede tener una parte congelada y otra no. Lo que se compra congelado (patitas, filet de merluza) no necesita nada: siempre está congelado.

Mover mercadería entre cámara y mostrador no es un evento.

---

## Mapa de eventos

### Entradas y salidas

| Evento | Quién | ¿Existe en la app? |
|---|---|---|
| Ingreso de mercadería | Cajera o admin, en Gastos (PC y celu) | Sí: visitas de proveedor. Ver «Lo que ya existe». |
| Venta confirmada | Automático desde la caja | Sí. Incluye las ventas del celu, que la PC del local importa. |
| Venta anulada | Cajera o admin | Sí. Casi siempre es un error de carga (decisión 31): para el stock, la venta no existió. Hoy también se anula para devolver una venta del mismo turno: ver «Devoluciones de clientes». |
| Devolución de cliente | Cajera o admin | A medias: en el mismo turno se anula la venta; de otro turno, un gasto «Otros» con texto libre. Ninguno dice qué producto volvió. |
| Comida del personal | Cajera o admin | No: hoy es una foto del ticket a los jefes. Ver «Salida de mercadería». |
| Corrección de un turno cerrado | Cajera o admin (semana en curso y la anterior) | Sí: anular o agregar una venta, con motivo, quién y cuándo. El stock lee la venta corregida. |
| Vale de empleado con mercadería | Cajera o admin | Sí: el vale guarda producto y cantidad. Es salida sin venta. |
| Bolsas para el cliente | Caja | Sí: se cobran por unidad desde el panel de bolsas. |
| Cebo (grasa que sale) | Cajera o admin | Sí: se anotan los kilos. Es salida de subproducto. |
| Conteo físico | Cajera o admin | Sí: conteo semanal con historial. Hay que arreglarlo (ver «Arreglos»). |
| Envío entre locales | La cajera del local que envía | Existe, pero guarda solo el nombre escrito y cualquiera puede confirmarlo. Se mejora: ver «Envíos entre locales». |
| Descarte, consumo de los jefes y otras salidas sin venta | Cualquiera, en general la cajera | No existe. Ver «Salida de mercadería». |
| Devolución al proveedor | — | No existe. Casi no pasa: fuera del primer alcance (decisión 30). |

### Venta confirmada con precio abierto

Los PLU 998 (prueba) y 950 (confirmación) quedan a precio 0. Sirven para cortes de precio especial. El código de barras del ticket no trae el peso: trae el PLU y el importe. El kilo que se guarda en la línea es el importe del ticket dividido por el precio entero tipeado en esa venta. Ese precio no se escribe en el catálogo. El kilo se descuenta del corte que eligió la cajera. Si no eligió corte, la venta no descuenta de ninguna mercadería y queda contada como «sin corte» (decisión 9).

### Pedidos

La carne apartada para un pedido armado sigue en la cámara pero ya no está para vender. Mostrar «apartado» es opcional; solo si da una decisión real.

### Eventos que pueden estimarse

| Evento | Regla | Condición |
|---|---|---|
| Desposte de la media res | Perfil de rendimiento | Siempre, porque no se pesa corte por corte. |
| Subproductos (hueso, grasa, recorte) | Perfil de rendimiento | Proporción fija. |
| Milanesas y hamburguesas | Receta: postergada (decisión 41) | Primera etapa: se cuentan y no descuentan nada, salvo la milanesa de pollo, que descuenta del pollo (decisión 45). |
| Conversión entre presentaciones | Factor de la familia | Huevos x12, maples. |

La picada no se estima (decisión 13): se controla con el conteo.

### Eventos que el conteo semanal absorbe

Merma menor de manipulación, reubicación dentro de la misma condición y errores menores de identificación. Si se repiten, se registran.

También los huevos rotos que van a las milanesas y las bolsas regaladas, caídas o usadas en el local (decisión 16). Nadie los anota.

### Devoluciones de clientes

**Decidido** (decisión 25): el motivo sale de una lista fija, sin texto libre. «Se arrepintió» → vuelve al stock. «Estaba en mal estado» → descarte. El segundo es el más común.

**Cómo se hace hoy:** si es del mismo turno, la cajera anula la venta. Si es de otro turno, carga un gasto «Otros» con texto libre («devolución a un cliente»). Ninguno de los dos dice qué producto volvió ni por qué.

**Decidido** (decisión 33): al anular una venta, la cajera elige por qué: «me equivoqué al cargar» (la venta no existió), «el cliente devolvió: se arrepintió» o «el cliente devolvió: mal estado». Una devolución de otro turno pide el producto y el mismo motivo. Así lo que vuelve en mal estado no entra al stock como si fuera un error de carga.

### Comida del personal

**Decidido** (decisión 26). Los carniceros que se quedan en el local pueden comer hasta una cantidad de kilos; el tope lo dicen los jefes. Sacan un ticket en la balanza y hoy le mandan una foto a los jefes.

- Para el stock es una salida que no es venta.
- La idea: escanear ese ticket, con el carnicero y la fecha, para ver que no pase el tope. Si lo que pasa del tope se cobra desde la app, está por verse con los jefes.
- **No es un vale** (decisión 37): un vale se cobra, y la comida hasta el tope no. Queda postergado hasta que los jefes confirmen que lo quieren.
- **Decidido** (decisión 44): es un motivo de «Salida de mercadería», y pide quién comió.
- **Propuesta**, para que sirva en cualquier carnicería: el tope de kilos es una opción de cada carnicería, apagada de fábrica. Si un día se cobra lo que pasa del tope, solo ese excedente se convierte en vale. De los vales se reusa solo la lectura del ticket de la balanza.

### Salida de mercadería (descarte y consumo)

**Decidido** (decisiones 38 y 44): una sola opción para toda la mercadería que sale del local sin venderse. Va en el menú del POS y, para los jefes, dentro de «Stock» del panel, junto al conteo y su historial.

- **Quién:** cualquiera. En general la cajera, también por encargo de los jefes, y los jefes mismos. Queda quién lo cargó y cuándo.
- **Qué:** producto y cantidad, escaneando el ticket de la balanza o eligiendo del catálogo.
- **Por qué:** el motivo se sugiere de una lista y no es obligatorio. Sin motivo cuenta como «Otros». Nadie tiene que justificar: si algo les parece raro, los jefes ven quién y cuándo, y preguntan.
- **Motivos:**
  - «Mal estado», que incluye lo vencido y lo que se pierde por un corte de luz.
  - «Consumo de los jefes»: los jefes y su familia retiran mercadería propia. Si no lo cargan, el conteo lo muestra como diferencia.
  - «Comida del personal», solo si los jefes la aprueban (decisión 37). Pide quién comió.
  - «Otros». Sirve también para descontar mercadería sin explicación, por orden de los jefes.
- Lo que un cliente devuelve en mal estado entra solo, como «Mal estado».
- El stock separa cada motivo: el descarte, el consumo y las ventas no se mezclan.

---

## Elaborados

Los carniceros no usan la app y la cajera no tiene que registrar transformaciones (decisión 10).

### Milanesas y hamburguesas

**Propuesta.** La transformación **no se registra: se estima desde la venta.**

- Cada elaborado tiene una receta aproximada que carga el admin. Ejemplo: 1 kg de milanesa de carne vendida ≈ 0,8 kg de carne para milanesa y tantos huevos. Los números son del carnicero, aproximados.
- Al vender el elaborado, la receta descuenta de las mercaderías de origen. Nadie hace nada extra.
- El conteo del domingo corrige, y la diferencia muestra si la receta se queda corta o se pasa.
- Esto cubre también los maples que se usan para milanesas.

Primera etapa: los elaborados se cuentan el domingo y no tienen receta. La receta entra después.

**Lo que complica** (desarrollador, 2026-12-10):

- Hay dos panes rallados: el que se vende y el que se compra para las milanesas. No son el mismo producto ni la misma familia. El de las milanesas es un insumo («no se vende»).
- La carne de las milanesas no sale siempre del mismo corte.

**Postergado** (decisión 41). Que la receta descontara solo los huevos quedaba corto: las milanesas llevan sobre todo carne, y son muchos kilos por semana. Primera etapa: los elaborados se cuentan el domingo y no descuentan nada. La carne que se usa aparece como diferencia en el conteo de los cortes (por ejemplo, a la cuadrada le van a faltar kilos), y eso ya es una pista.

**Datos para cuando se retome:**

- Milanesa de pollo: siempre sale de la pechuga.
- Milanesa de carne: el corte varía (a veces cuadrada).
- Milanesa de cerdo: no se sabe de qué corte sale.
- El pan rallado de las milanesas queda afuera del stock.

**Decidido** (decisión 45): la milanesa de pollo entra en la familia del pollo, sin receta. Como el pollo es una sola familia por kilo, cada kilo de milanesa de pollo vendida descuenta un kilo de pollo. Descuenta un poco de más por el rebozado, y el conteo lo corrige.

### Picada

**Decidido:** sin receta (decisión 13). Se controla solo con el conteo del domingo.

**Propuesta:** el perfil de la media res puede tener un renglón «recorte» (la tabla publicada suele traer recortes y grasa). Daría una idea de cuánta picada puede salir por semana, sin descontar nada de la venta. Es solo referencia.

---

## Perfiles de rendimiento

Un perfil es una **tabla de rendimiento**: de cada 100 kg de media res, cuántos kilos salen de asado, de vacío, de hueso, de grasa, y así con cada corte. Convierte el ingreso (hecho) en disponibilidad estimada por corte.

**Decidido (2026-12-03):** el primer perfil sale de una **tabla de referencia publicada** (por ejemplo, buscar si el IPCVA o el INTA publican rendimientos por corte de media res). Se carga como punto de partida. No se espera el desposte pesado.

**Decidido (2026-12-10, decisión 21):** el delantero lleva su propia tabla.

Propiedades:

- Configurables y versionados. Se guarda qué versión se usó en cada estimación.
- Solo un administrador crea y activa una versión nueva.
- Pueden usar rangos («entre 8 y 10 kg») y usar el punto medio.
- Guardan de dónde salió cada número (la tabla publicada, un ajuste del admin).

### Aprender sin despostar

El deseo original era que la app aprenda con las semanas. Se puede sin despostar, con el conteo del domingo: si en una semana entraron 440 kg de media res, se vendieron 30 kg de asado y el conteo de asado pasó de 5 a 8 kg, esa semana las medias «dieron» unos 33 kg de asado (7,5 %). Con muchas semanas sale un promedio real del local.

Límites: los cortes que se van a elaborados o a la picada ensucian el número, y solo sirve para los cortes que se cuentan. Por eso la app **muestra** el promedio observado al lado del perfil y el admin decide si lo cambia. Sin sugerencias automáticas ni umbrales al principio.

**Propuesta:** antes de tener la tabla ya se puede mostrar un rendimiento grueso por semana: kilos de media res y delantero que entraron contra kilos de cortes vacunos vendidos. No dice nada de cada corte, pero muestra si el número se mueve.

### Pollo

**Dato** (desarrollador, 2026-12-10): de los pollos que entran, una parte se corta en presas (pata y muslo, pechuga, alitas, menudos) y otra se vende entera. Los carniceros lo deciden a ojo, según lo que piden los clientes. No hay un número fijo y nadie lo va a anotar.

**Decidido** (decisión 33): el pollo es una sola familia por kilo. El pollo entero y cada presa son variantes, y cualquier venta descuenta sus kilos del mismo «Pollo». Así no hace falta saber cuántos se cortaron. El conteo cuenta todo el pollo junto, entero y en presas. Lo que se pierde al cortar aparece como una diferencia parecida cada semana; con el tiempo la app puede mostrar ese porcentaje. Lo que no se puede saber es cuánta pechuga queda: solo cuánto pollo.

La rentabilidad también va por el total: cuánto deja el pollo entero, sumando todas sus variantes contra lo que costó el pollo (decisión 36).

La milanesa de pollo también es una variante de esta familia (decisión 45). Por eso, en el conteo, la milanesa de pollo ya preparada se cuenta junto con el pollo.

### Cerdo

**Dato** (2026-12-10): el proveedor lo trae por cortes y pesado. Es el caso ideal: se sabe cuánto entra de cada corte, cuánto se vende y cuánto debería quedar.

---

## Estadísticas por producto (balance semanal)

**Decidido** que se quieren (decisión 14). Hoy el Resumen no muestra ventas por producto.

- **Qué mostrar:** más vendidos por kilos, por unidades y por plata; los que más rentabilidad dejan. Siempre por familia (Asado junta Asado y Asado x2kg), con la opción de abrir la familia y ver cada variante.
- **No necesita el stock:** alcanza con las familias y las ventas. Por eso puede salir antes.

**Propuesta** sobre cómo se arma sin gastar lecturas:

- Al cerrar el turno, la PC del local agrega a la ficha del turno un resumen chico: por familia, kilos, unidades y plata vendida. El Resumen ya baja esas fichas, así que no suma lecturas. Antes de programarlo, revisar que las reglas de la ficha sellada lo permitan.
- **Rentabilidad:** para lo que entra igual que se vende (cerdo, embutidos, congelados, bolsas, carbón) se usa el costo de compra que ya guardan las visitas. La vaca y el pollo van por el total (decisión 36): cuánto deja la vaca entera (cortes vacunos vendidos contra lo que costaron las medias y los delanteros) y cuánto deja el pollo entero. Corte por corte, los vacunos y las presas muestran solo lo vendido. Nunca mostrar «vendido menos gastos» como si fuera ganancia (`docs/POST_1.0.md`, «Ganancia de verdad»; `PLAN.md`, «Caja y ganancia»).

---

## Dónde se calcula y qué sube a la nube

**Propuesta**, pensada para el plan gratis de Firestore (decisión 8).

- **Cada local hace su cuenta en su PC.** La PC del local ya tiene sus ventas (también las del celu, que importa), sus vales, sus visitas (trae de la nube las de la semana para el Resumen) y sus conteos. No hace falta subir un movimiento por cada venta: los hechos ya están en la nube como ventas y visitas.
- **Al cerrar el turno**, esa PC sube **un solo documento por local** con la foto del estimado: por mercadería, cuánto hay estimado, el último conteo y su fecha, y lo que entró, se vendió y se descartó desde ese conteo. Se pisa el mismo documento: 1 escritura por turno.
- **Al confirmar el conteo del domingo**, sube **un documento por local y semana** con estimado contra contado. Es la historia para comparar: 1 escritura por semana.
- **El celu del admin** lee ese único documento por local cuando abre la pantalla de stock: 1 lectura por local. Sin traer historia.
- Las familias, los factores y las recetas viajan dentro del catálogo, que ya se baja de una vez: no suman lecturas.
- Las ventas por familia viajan en la ficha del turno (ver «Estadísticas»).

Cuenta: unas pocas escrituras por día y por local, y una o dos lecturas por consulta. Los límites diarios del plan gratis son decenas de miles.

---

## Lo que ya existe en la app

Para reusar y no duplicar. «Dónde vive» es para quien programe.

### Catálogo y familias

| Pieza | Qué hace hoy | Para el stock | Dónde vive |
|---|---|---|---|
| Pantalla de catálogo | Admin: todos los locales, balanza, versiones del catálogo y retiro global. Cajera: su local; crea y edita fichas, pone precios, visibilidad y carga la balanza. Desactivar y volver a una versión vieja, solo admin. | La herramienta de familias va acá. | `AdminScreen.tsx`, `catalogAdmin.handler.ts` |
| Historia de cambios del catálogo | Quién creó o cambió cada producto y cuándo. | Las altas y cambios de familia quedan anotados acá. | `catalog_audit_events` |
| Vínculo oferta → corte suelto | Cada oferta apunta a un corte suelto. Se usa en tres lugares: al cobrar un pedido, una etiqueta de Asado x2kg reemplaza la línea «Asado»; la visita y los envíos esconden las ofertas; viaja con el catálogo. | Es el embrión de la familia: agrandarlo, no hacer otro. Limitaciones: un solo nivel, sin factor, **sin pantalla** (se cargó una vez con una lista fija por PLU). Una oferta nueva queda suelta. **Revisado 2026-12-10: está vacío.** En el respaldo de la nube del 2026-12-02 (los tres locales) y en las dos bases de la PC de casa no hay ningún vínculo. Lo más probable: la lista de octubre solo enlaza productos que ya están en la PC al actualizarla; una PC instalada de cero no los tiene, y si esa PC publica el catálogo, la sincronización borra los vínculos de las demás. Efecto hoy: al cobrar un pedido, una etiqueta de Asado x2kg no reemplaza el renglón «Asado», entra como renglón aparte y la cajera tiene que destildar el del pedido; la visita muestra las ofertas. | `products.base_product_id`, migración `0055`; `orderTicketMatch.ts`; `productsForCatalogIntake` en `catalogSearch.ts`; `catalogPublish.ts` / `catalogSync.ts` |
| Parches de huevos y maples | En la visita, escribir «huevo», «huevos» o «maple» muestra solo Maple, y «Maple x2» no aparece. | Existen porque el vínculo no tiene factor. Con la familia (Maple x2 = 60 huevos) se borran. | `matchVisitMerchProducts` en `catalogSearch.ts` |
| Pack de compra del producto | Etiqueta y unidades por envase (Maple: cajón de 12). Lo carga el admin. | Base de «formas de compra» para lo que se vende por unidad. | `products.purchase_pack_label` / `purchase_pack_contents` |
| Peso de referencia por pieza | Kilos por pieza de un producto (vacío entero). El pedido estima kilos desde «2 piezas». | Sirve para estimar piezas en pedidos; no es stock. | `product_piece_weights`, `pieceWeight.ts` |
| Catálogo en la nube | Un documento por local con todos los productos. | Las familias y factores van ahí sin lecturas extra. | `licenses/{key}/catalog/{storeId}` |

### Ingresos (visitas de proveedor)

| Pieza | Qué hace hoy | Para el stock | Dónde vive |
|---|---|---|---|
| Visita en Gastos | PC y celu. Tipos: Productos, Media res, Delantero, Pollo, Insumos. Renglones con producto, kilos netos, unidades, envases, pesos por pieza y costo. Borrador por turno. | Es el evento «ingreso». No hay que recapturar: el stock lee estas visitas. | `merchandise_intakes` + `merchandise_intake_lines`; `merchVisit.ts`; `ExpenseModal`, `ProviderVisitMerchBlock` |
| Media res, delantero, pollo entero | Entran por nombre fijo, sin producto del catálogo. | Tienen que apuntar a su mercadería (media res al perfil; pollo a Pollo). | `MEDIA_RES_VISIT_NAME`, `DELANTERO_VISIT_NAME`, `CHICKEN_VISIT_NAME` |
| Corregir o anular una visita | Con quién, motivo y cómo estaba antes. | El stock usa la versión corregida. | migración `0068` |
| Memoria de compra por proveedor | Último costo, unidad (kilo, unidad, cajón), unidades por cajón, modo de pesar (cada cajón o total), nombre y «no se vende». Pregunta si recordar un cambio. | Base de «formas de compra» y del costo para la rentabilidad. Desde el 2026-12-27 también el nombre del envase y los kilos de cada uno. | `provider_purchase_prices`, `purchaseRecallChanges` |
| «Agregar» un nombre nuevo | Crea un producto del catálogo **sin PLU** al confirmar la visita. | Un nombre mal escrito crea una ficha nueva. Con familias, el alta pregunta a qué familia pertenece. | `attachVisitProducts` en `merchIntake.handler.ts` |
| «No se vende» | Insumos que suman a la plata pero no son mercadería de venta. | Fuera del stock, salvo que se decida controlarlos. | `not_for_sale` |
| Lista vieja de rubros | Media res, Pollo entero, Bondiola, Costilla de cerdo, Chinchulín, Chorizo, Morcilla, Carbón, Leña, Limpieza, Maple, Cerdo, Delantero. Sigue en la nube (13 documentos). | Es una segunda lista de mercaderías con otros nombres. No usarla como catálogo paralelo: retirarla o mapearla. | `merchandise_intake_rubros` |
| Tabla preliminar de ingreso | Nunca se usó. | Decidir si se borra o se reusa. No crear una tercera. | `stock_entries` |

### Ventas y salidas

| Pieza | Qué hace hoy | Para el stock | Dónde vive |
|---|---|---|---|
| Línea de venta | Producto, cantidad (kilos o unidades), precio. | La salida principal. Descuenta de la mercadería de su familia. | `sale_items` |
| Venta anulada | Estado «anulada». | Devuelve la mercadería. | `sales.status = 'cancelled'` |
| Ventas del celu | La PC del local las importa. | La PC del local tiene todas sus ventas para la cuenta. | `mobileSyncImport.ts` |
| Precio abierto | Corte opcional. | Sin corte, no descuenta. Ver «Arreglos». | `linkSaleCut` en `barcodeItem.ts` |
| «Otros» (999) | La cajera escribe el total. | No sabe qué producto salió: no descuenta. Se tolera solo en las semanas de prueba (decisión 29). | PLU 999 del catálogo |
| Bolsas para el cliente | Productos del catálogo con PLU (900 ecológica, 901 blanca, 902 negra). Se cobran por unidad desde el panel de bolsas (F7) o escaneadas en un ticket. | Stock aproximado (decisión 16). Las de F7 también saben qué producto son. La visita ya deja cargarlas; falta cuántas trae cada paquete. | `lib/bags.ts`, `BagsPanel` |
| Vales de empleados | Producto y cantidad por renglón. | Salida sin venta. | `employee_vales.items` |
| Cebo | Kilos de grasa que salen. | Salida de subproducto. | `cebo_entries` |
| Correcciones de turno cerrado | Anular o agregar venta o gasto, corregir el cierre, corregir visita. | El stock sigue a la venta corregida. | `shift_revisions` |

### Conteo, envíos y Resumen

| Pieza | Qué hace hoy | Para el stock | Dónde vive |
|---|---|---|---|
| Conteo semanal | Nuevo conteo e historial (admin). Borrador, correcciones con el original guardado. Kilos y unidades. | Es la «corrección observada». Hay que arreglarlo (ver abajo). | `stock_counts` + `stock_count_items`; `StockCountModal` |
| Envíos entre locales | Un producto por envío: nombre escrito, cantidad, unidad, estado, cantidad recibida y diferencia. Cualquier cajera puede confirmarlo, también la que lo envió. Los pendientes salen en el Resumen de los jefes. Datos reales. | No sirve tal como está: no sabe qué producto es. Se mejora (ver «Envíos entre locales»). | `store_transfers`; `storeTransfer.handler.ts`; `StoreTransfersScreen`; `SummaryMerchandisePanel` |
| Resumen semanal | Medias (cantidad, kilos, promedio, costo), pollo (cajones, kilos brutos), piezas y envíos. Lee las fichas de turno de la nube y las guarda por semana. No muestra ventas por producto. | Las ventas por familia viajan en la ficha del turno. Las visitas de la semana ya bajan de la nube. | `SummaryMerchandisePanel`, `summary_shift_cache`, `merch_week_pulls`, `loadAdminSummary.ts` |

---

## Arreglos que el stock necesita antes

1. **El conteo guarda el PLU como si fuera el producto.** (**Hecho el 27/12:** ya guarda el número interno. Falta contar por familia.) Si cambia el PLU, la historia queda apuntando a otro producto. Además lista todos los productos de venta, ofertas incluidas: no tiene sentido contar «Asado x2kg». Arreglo: guardar el número interno del producto (no cambia nunca) junto con la copia del nombre y del PLU de ese momento, y contar por familia. Fresco y congelado, más adelante (decisión 20). Ejemplo: si el 406 pasa a ser solo «Bola de lomo pieza entera», un conteo viejo de «406» parecería de bola, aunque era de bola y cuadrada juntas.
2. **Envíos entre locales:** mejorarlos como dice «Envíos entre locales» (decisiones 11 y 27).
3. **Precio abierto sin corte** (decisión 9). **Propuesta** de pantalla: la lista de cortes abre primero y «Sin corte» es un botón aparte. **Decidido** que el admin lo vea: en el historial del turno y en el Resumen semanal, cuántas ventas de precio abierto quedaron sin corte, qué porcentaje son y de qué cajera.
4. **Media res, delantero y pollo entero** de la visita, atados a su familia.
5. **Alta desde la visita:** el producto nuevo pregunta a qué familia pertenece.
6. **Bola y cuadrada pieza entera en dos PLU** (decisión 15). Para la plata da igual, porque valen lo mismo, pero para el stock son mercaderías distintas. **Decidido** (decisión 33): el 406 queda para «Bola de lomo pieza entera» y «Cuadrada pieza entera» va al 412, el primer número libre después de las piezas enteras (401 a 411). No se corre ningún otro número: correr del 407 al 411 obligaría a los carniceros a reaprender cinco PLU. Si en las primeras semanas alguien pesa una cuadrada con el 406, la plata no cambia (mismo precio): solo se anota en la familia de la bola, y el conteo lo corrige.

---

## Envíos entre locales

**Decidido** (desarrollador, 2026-12-10, decisión 27):

- La cajera del local que envía registra el envío: cada producto con su cantidad, en kilos o en unidades. Un envío puede llevar varios productos (hoy es uno por envío).
- Los productos se eligen del catálogo, agrupados por familia (decisión 3). Nada de nombre escrito a mano.
- Alguien del local que recibe **puede**, si quiere, confirmar que llegó tal cual o corregirlo: cambiar una cantidad o agregar un producto que se olvidaron de anotar. No es obligatorio: si nadie confirma, vale lo registrado.
- Quien registró el envío no puede confirmarlo. Hoy sí puede.
- El Resumen de los jefes no muestra los envíos sin confirmar: es un dato que ensucia.
- Todo queda con quién lo hizo y cuándo.
- El diseño de la pantalla también se revisa.

**Decidido** (decisión 33): si el local que recibe corrige, lo corregido reemplaza lo registrado en las cuentas de los dos locales, y la historia guarda las dos versiones y quién cambió qué.

**Cuándo:** después de las familias y antes del stock por kilo, porque el stock no puede leer envíos que no dicen qué producto llevan.

---

## Distinciones funcionales críticas

**Ingreso ≠ transformación**
Recibir una media res confirma que la mercadería existe en el local. El desposte estima cómo se distribuye entre cortes. Son dos eventos separados: el primero es un hecho, el segundo es una estimación.

**Disponibilidad estimada ≠ existencia física**
La interfaz nunca debe mostrar la disponibilidad estimada como si fuera un hecho medido. El sistema debe comunicar visualmente cuándo un número proviene de una estimación y cuándo proviene de un conteo físico reciente.

**Conteo físico ≠ ajuste silencioso**
El conteo informa una observación real en una fecha concreta. La diferencia entre el conteo y la disponibilidad estimada previa es información, no un error a borrar. El sistema conserva esa diferencia.

**Descarte ≠ venta**
Ambos reducen disponibilidad, pero tienen significado distinto para la gestión del negocio. Mezclarlos oculta las pérdidas y distorsiona tanto el análisis de ventas como el de merma.

**Condición de disponibilidad ≠ ubicación física**
Cámara y mostrador pueden representar la misma condición operativa. El congelador representa una condición distinta. El modelo se organiza por condición, no por ubicación.

**Mercadería ≠ producto de venta**
El stock cuenta mercadería. Las ofertas son formas de vender la misma mercadería.

---

## Riesgos y límites conocidos

**Calidad de los registros de entrada**
Si los ingresos se registran tarde, de forma incompleta o con pesos aproximados, todas las estimaciones heredan ese error. Por eso la carga de la visita tiene que ser fácil: familias y formas de compra no son detalles, deciden si el stock funciona.

**Error acumulado intrasemanal**
Cada venta acumula el error del perfil. La interfaz muestra cuántos días pasaron desde el último conteo para que el usuario calibre su confianza en el número.

**Falsa causalidad en las diferencias**
Una diferencia repetida entre estimación y conteo puede venir de un perfil desajustado, un animal atípico, ventas no registradas, ventas sin corte, descarte no declarado, una receta mal calibrada o un error del conteo. El sistema señala la diferencia, no la causa.

**Cambios de contexto en el tiempo**
Un perfil armado con un proveedor puede no valer para otro. Los cambios de proveedor, temporada o forma de despostar se anotan para no comparar períodos incomparables.

**Cobertura parcial del catálogo**
La tabla de rendimiento aplica a la media res y al delantero. Cerdo, embutidos, congelados, huevos y bolsas entran igual que se venden y no necesitan tabla. El pollo entra entero y sale entero o en presas: se maneja como una sola familia por kilo (ver «Pollo»). La picada no tiene ni tabla ni receta: solo conteo.

---

## Orden de trabajo

**Propuesta**, de lo que más rinde a lo más difícil:

1. **Familias y formas de compra.** Se trabaja como proyecto aparte (decisión 32) y arranca con la propuesta de familias de Claude. La herramienta de familias en el catálogo (cajeras y jefes); agrupar en pedidos, visita, envíos y conteo; kilos por envase del proveedor; borrar los parches. Ya mejora la carga de hoy, aunque el stock todavía no exista.
2. **Ventas por familia en el Resumen:** más vendidos, y rentabilidad de lo que entra igual que se vende. Solo necesita el paso 1.
3. **Arreglos** de «Arreglos que el stock necesita antes», salvo los envíos.
4. **Stock por unidad, aproximado:** bolsas para el cliente (lo piden los dueños), y después carbón, leña, aceite y huevos. Prueba toda la cadena (entra, se vende, se cuenta) sin tablas de rendimiento, con tolerancia (decisión 16).
5. **Envíos entre locales** mejorados (ver «Envíos entre locales»).
6. **Stock por kilo de lo que entra igual que se vende:** cortes de cerdo, embutidos, congelados, y el pollo como una sola familia.
7. **Media res y delantero** con la tabla publicada.
8. **Milanesas y hamburguesas con receta** (postergado, decisión 41), y el promedio observado al lado de la tabla.

**Se adelantan** (2026-12-10), porque no dependen de las familias: las formas de compra del paso 1, la «Salida de mercadería» (decisiones 38 y 44), que no estaba en esta lista, y el «Sin corte» para los jefes (arreglo 3).

Cada etapa de stock sube su resumen a la nube como dice «Dónde se calcula».

---

## El libro de ingresos (puente de la 1.0)

Antes de la Fase 8, el producto tiene un **libro de ingresos** (`PLAN.md` **FEAT-MERCH-INTAKE-01**): las visitas de proveedor en Gastos. Es un hecho observado y ya guarda kilos, unidades, envases y costos. No es disponibilidad estimada ni usa perfiles. El stock lo lee; no lo reemplaza.

---

## Decisiones pendientes

Bloquean solo la parte que nombran.

Cerradas el 2026-12-10: qué puede hacer la cajera con las familias (decisión 17), devoluciones de clientes (25 y 33), consumo interno (26 y 37), envíos (27 y 33), alertas (28), costo de la vaca y el pollo (36), quién carga el descarte (38), tolerancia (39), salida de mercadería en una sola opción (44) y milanesa de pollo en la familia del pollo (45).

1. **Milanesas x3kg (PLU 343):** postergado (decisión 23). Mezcla de milanesas, con precio que depende de cuánto lleva de cada una. Mientras siga, la venta no sabe de qué milanesa descontar.
   - **Aprobado el 2026-12-15, falta el precio:** un PLU por tipo, no uno por combinación (serían 10). **316 «Milanesa de carne x3kg», 317 «Milanesa de cerdo x3kg», 318 «Milanesa de pollo x3kg»**, en el mismo orden que la x2kg (309, 310, 311) y pegados a los otros x3kg (314, 315). Cada uno con su precio por kilo dentro de la oferta. Si el cliente lleva dos tipos, el carnicero pesa cada uno con su PLU: son dos tickets.
   - **Falta preguntar a los jefes:** a cuánto queda el kilo de cada milanesa en la oferta de 3 kg. El de pollo ya se sabe: $8.000. Si en cambio cobran un total redondo por combinación, esta idea no sirve y se repiensa.
   - **Al cargarlo:** confirmar en el campo PLU que 316 a 318 siguen libres, crear los tres y que un jefe dé de baja el 343. No reusar el 343 para otra cosa: las ventas viejas lo tienen.
2. **Recetas de milanesas y hamburguesas:** postergadas (decisión 41). Los datos que ya se saben están en «Elaborados».
3. **Comida del personal:** se quiere, y lo que pasa del tope va a vale (decisión 57). Falta cuál es el tope, si es por persona y por día, y que lo confirmen los jefes.
4. **Precio abierto (PLU 998/950):** regla cerrada, no reabrir. Lista en 0, el código no trae el peso, y el kilo a descontar del corte elegido es el importe del ticket dividido por el precio tipeado en esa venta.
