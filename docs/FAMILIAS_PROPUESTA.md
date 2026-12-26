# Propuesta de familias

**Propuesta de Claude, 10 de diciembre de 2026.** Nada de esto está cargado. El desarrollador la revisa antes de cargarla (decisión 19). Las reglas y las decisiones que se citan están en `docs/STOCK_DOMINIO_FUNCIONAL.md`.

## De dónde salió

- **Catálogo:** la base de la PC de casa, con 155 productos activos: 154 con PLU y uno sin PLU («Delantero»). Son los mismos productos que tiene Camarones en la nube.
- **Respaldo de la nube del 2/12:** el catálogo de cada local y, para aclarar dudas, sus ventas y visitas. Las cifras de ventas son de Camarones; las de San Martín son de prueba.
- **Punto de partida:** la lista de octubre, con 35 ofertas unidas a su corte. Quedó igual, salvo el pollo: sus presas ya no son familias separadas, van todas a «Pollo» (decisiones 33 y 45).
- **Lo que se agregó a esa lista:** Alitas x5kg (se creó después), la bola y la cuadrada separadas (arreglo 6) y los huevos (la lista de octubre no tenía factor).

## Cómo leer las tablas

- Cada familia tiene su propio nombre, que es el título de la tarjeta. Debajo van todas sus variantes, incluido el producto común.
- **Por kilo:** cada venta descuenta de la familia los mismos kilos que se vendieron.
- **Por unidad:** cada venta descuenta lo que dice la columna «Descuenta».
- Que algo sea oferta o común lo decide el PLU, nunca los kilos (decisión 34).
- Un producto sin familia es una familia de un solo producto: son los «sueltos».

## En números

| | Cantidad |
|---|---|
| Familias en total | 105 |
| Familias con variantes | 26 (72 productos de hoy y el 412 nuevo) |
| Productos sueltos (familia de uno) | 79 |
| Fuera de las familias | 5: 998, 999, 950 (en duda), Media res y Delantero |
| Dudas | 9 |

---

## 1. Familias con variantes

### Vaca

#### Asado · por kilo

| PLU | Variante |
|---|---|
| 1 | Asado |
| 301 | Asado x2kg |

Ver dudas 1 (Asado especial) y 9 (Asado americano). Sugerencia: «Asado pieza entera» (sección 6).

#### Tapa de asado · por kilo

| PLU | Variante |
|---|---|
| 2 | Tapa de asado |
| 302 | Tapa de asado x2kg |

#### Vacío · por kilo

| PLU | Variante |
|---|---|
| 4 | Vacío |
| 303 | Vacío x2kg |
| 401 | Vacío pieza entera |

#### Matambre · por kilo

| PLU | Variante |
|---|---|
| 5 | Matambre |
| 407 | 2 matambres enteros |
| 408 | 3 matambres enteros |

#### Falda parrillera · por kilo

| PLU | Variante |
|---|---|
| 6 | Falda parrillera |
| 312 | Falda parrillera x2kg |

Ver duda 2 (Falda puchero).

#### Paleta · por kilo

| PLU | Variante |
|---|---|
| 7 | Paleta |
| 307 | Paleta x2kg |
| 402 | Paleta pieza entera |

#### Roast beef · por kilo

| PLU | Variante |
|---|---|
| 8 | Roast beef |
| 306 | Roast beef x2kg |
| 403 | Roast beef pieza entera |

#### Bifes anchos · por kilo

| PLU | Variante |
|---|---|
| 11 | Bifes anchos |
| 304 | Bifes anchos x2kg |

Ver duda 9.

#### Bifes angostos · por kilo

| PLU | Variante |
|---|---|
| 12 | Bifes angostos |
| 305 | Bifes angostos x2kg |

Ver duda 9.

#### Bife de chorizo · por kilo

| PLU | Variante |
|---|---|
| 14 | Bife de chorizo |
| 308 | Bife de chorizo x2kg |

Ver duda 9.

#### Bola de lomo · por kilo

| PLU | Variante |
|---|---|
| 17 | Bola de lomo |
| 406 | Bola de lomo pieza entera |

El 406 hoy se llama «Bola/cuadrada pieza». Ya está decidido que pase a ser solo de la bola (arreglo 6).

#### Cuadrada · por kilo

| PLU | Variante |
|---|---|
| 18 | Cuadrada |
| 412 | Cuadrada pieza entera (**nuevo**) |

El 412 hay que crearlo, con el mismo precio que el 406, y cargarlo en las balanzas (arreglo 6).

#### Tapa de nalga · por kilo

| PLU | Variante |
|---|---|
| 20 | Tapa de nalga |
| 409 | Tapa de Nalga 2U |

#### Peceto · por kilo

| PLU | Variante |
|---|---|
| 21 | Peceto |
| 404 | Peceto entero |

#### Cuadril · por kilo

| PLU | Variante |
|---|---|
| 22 | Cuadril |
| 405 | Cuadril entero |

#### Espinazo · por kilo

| PLU | Variante |
|---|---|
| 27 | Espinazo |
| 315 | Espinazo x3kg |

### Elaborados

No descuentan de ningún corte: se controlan con el conteo (decisiones 13 y 41).

#### Picada · por kilo

| PLU | Variante |
|---|---|
| 29 | Picada común |
| 314 | Picada x3kg |

#### Milanesa de carne · por kilo

| PLU | Variante |
|---|---|
| 31 | Milanesa de carne |
| 309 | Milanesa de carne x2kg |

#### Milanesa de cerdo · por kilo

| PLU | Variante |
|---|---|
| 152 | Milanesa de cerdo |
| 310 | Milanesa de cerdo x2kg |

### Pollo

#### Pollo · por kilo

Una sola familia: el pollo entero, todas sus presas y la milanesa de pollo (decisiones 33 y 45). Cualquier venta descuenta sus kilos del mismo «Pollo».

| PLU | Variante |
|---|---|
| 100 | Pollo |
| 102 | Supremas |
| 330 | Supremas x2kg |
| 331 | Supremas x5kg |
| 103 | Pata y muslo |
| 332 | Pata y muslo x3kg |
| 333 | Pata y muslo x5kg |
| 105 | Alitas |
| 335 | Alitas x3kg |
| 344 | Alitas x5kg |
| 106 | Menudos |
| 336 | Menudo x5kg |
| 104 | Milanesa de pollo |
| 311 | Milanesa de pollo x2kg |

El pollo que entra en la visita (pollo entero o cajón de pollo) también va a esta familia (arreglo 4). Quedan afuera, porque se compran aparte o son elaborados: Pollo de campo (duda 4), Patitas de pollo, Hamburguesas pollo, Medallón de pollo y Chicken finger.

### Cerdo

Cada corte es su propia mercadería: el proveedor los trae por separado y pesados.

#### Pechito · por kilo

| PLU | Variante |
|---|---|
| 150 | Pechito |
| 320 | Pechito x2kg |
| 410 | Pechito pieza entera |

#### Costillitas · por kilo

| PLU | Variante |
|---|---|
| 151 | Costillitas |
| 321 | Costillita x2kg |
| 411 | Costillita pieza entera |

Pechito y costillitas tienen los mismos precios, pero entran por separado en las visitas: por eso son dos familias.

#### Bondiola · por kilo

| PLU | Variante |
|---|---|
| 154 | Bondiola |
| 342 | Bondiola x2kg |
| 341 | Bondiola c/3 u. $/kg |

### Pescado

#### Filet de merluza · por kilo

| PLU | Variante |
|---|---|
| 257 | Filet de merluza |
| 340 | Filet de merluza x2kg |

### Huevos

Se cuentan en huevos.

#### Huevo · por unidad

| PLU | Variante | Descuenta |
|---|---|---|
| 258 | Huevos media docena | 6 |
| 259 | Huevos x12 | 12 |
| 260 | Maple | 30 |
| 261 | Maple x2 | 60 |

Huevos x12 también entra por su lado en algunas visitas. Suma igual a esta familia: 12 huevos cada uno.

#### Huevo N° 1 · por unidad

| PLU | Variante | Descuenta |
|---|---|---|
| 262 | Maple N1 | 30 |
| 263 | Maple N1 x2 | 60 |

Solo en Camarones. Ver duda 5.

---

## 2. Productos sueltos

Cada uno es una familia de un solo producto, con su mismo nombre. Si algún día se crea una oferta, se suma a su tarjeta. Los que van por unidad descuentan 1 por venta.

### Vaca (por kilo)

| PLU | Producto | Nota |
|---|---|---|
| 3 | Asado americano | Duda 9 |
| 9 | Palomita | |
| 10 | Tortuguita | |
| 13 | Bifes c/lomo | Duda 9 |
| 15 | Ojo de bife | Duda 9 |
| 16 | Lomo | |
| 19 | Nalga | |
| 23 | Colita de cuadril | |
| 24 | Riñonada | |
| 25 | Pastrón | |
| 26 | Osobuco | |
| 28 | Carnaza común | |
| 33 | Entraña | Duda 7 (centro de entraña) |
| 34 | Mocho | Duda 3 |
| 313 | Falda puchero x2kg | No tiene producto común: la familia se llamaría «Falda puchero». Duda 2 |

### Elaborados (por kilo)

| PLU | Producto | Nota |
|---|---|---|
| 32 | Hamburguesas carne | No descuenta de ningún corte (decisión 41) |
| 107 | Hamburguesas pollo | Tampoco: la decisión 45 suma al pollo solo la milanesa |
| 343 | Milanesas x3kg | Postergada (decisión 23) |

### Pollo (por kilo)

| PLU | Producto | Nota |
|---|---|---|
| 101 | Pollo de campo | Duda 4 |

### Cerdo (por kilo)

| PLU | Producto |
|---|---|
| 153 | Paleta de cerdo |
| 155 | Matambrito |
| 156 | Solomillos |
| 157 | Patas cerdo |
| 158 | Jamón |

### Embutidos

| PLU | Producto | Se cuenta en | Nota |
|---|---|---|---|
| 200 | Chorizo de cerdo | kilos | |
| 201 | Chorizo de carne | kilos | |
| 202 | Chorizo parrillero | kilos | |
| 203 | Chorizo colorado | unidades | |
| 204 | Morcilla | kilos | |
| 205 | Salchichas parrilleras | kilos | |
| 206 | Salchichas viena | kilos | |
| 207 | Panceta salada | kilos | |
| 208 | Morcilla Vasca | kilos | |
| 209 | Chorizo bombón | kilos | |
| 210 | Morcilla bombón | kilos | |
| 519 | Salame | unidades | Duda 8 |
| 520 | Longaniza | unidades | Duda 8 |

### Achuras y otros

| PLU | Producto | Se cuenta en |
|---|---|---|
| 211 | Sesos | unidades |
| 212 | Corazón | kilos |
| 213 | Cuerito | unidades |
| 250 | Hígado | kilos |
| 251 | Mondongo | kilos |
| 252 | Lengua | kilos |
| 253 | Riñón | kilos |
| 254 | Chinchulín | kilos |
| 255 | Mollejas | kilos |
| 256 | Rabo | kilos |

### Congelados (por kilo)

Entran por caja o bolsa y se venden por kilo: es el caso de los «kilos por envase» (decisión 22). Eso no cambia la familia.

| PLU | Producto | Nota |
|---|---|---|
| 500 | Patitas de pollo | Se compran aparte: no salen del pollo entero |
| 501 | Medallón de pollo | |
| 502 | Medallón Jamón y Queso | |
| 503 | Papa noisset | |
| 504 | Papa carita | |
| 505 | Papa tradicional | |
| 506 | Bastón espinaca | |
| 507 | Nugget Brocoli | |
| 508 | Nugget crocante | |
| 509 | Medallón de merluza | |
| 510 | Calabaza | |
| 511 | Pochoclo | |
| 512 | Filet rebozado | |
| 513 | Merluza marinada | |
| 514 | Bastón mozzarella | |
| 515 | Chicken finger | |
| 516 | Bastón de merluza | |
| 517 | Brocoli | |
| 518 | Crispy | |

### Almacén, carbón y varios

| PLU | Producto | Se cuenta en | Nota |
|---|---|---|---|
| 521 | Queso Pategras | unidades | |
| 550 | Provoleta | unidades | |
| 551 | Carbón chico | unidades | |
| 552 | Carbón grande | unidades | |
| 553 | Maderitas | unidades | |
| 554 | Leña | unidades | |
| 555 | Aceite | unidades | |
| 556 | Carbón especial | unidades | |
| 557 | Pan rallado | unidades | El que se vende. El de las milanesas es insumo y no va en familias |
| 558 | Grasa | kilos | |

### Bolsas para el cliente (por unidad)

| PLU | Producto |
|---|---|
| 900 | Bolsa ecológica |
| 901 | Bolsa blanca |
| 902 | Bolsa negra |

Una bolsa nueva que se cree desde la visita (decisión 35) también es una familia propia.

---

## 3. Fuera de las familias

| PLU | Producto | Por qué |
|---|---|---|
| 998 | Precio especial | Precio abierto: descuenta del corte que elige la cajera al cobrar. |
| 999 | Otros | No dice qué producto salió. No está en esta PC ni en el respaldo de la nube. |
| 950 | Asado especial | Precio abierto, como el 998. Ver duda 1. |
| 35 | Media res | No se vende: entra en las visitas y se reparte en cortes con la tabla de rendimiento (arreglo 4). |
| — | Delantero (sin PLU) | Ficha creada desde una visita el 4/12, solo en esta PC. El delantero va a su propia tabla de rendimiento (decisión 21). |

---

## 4. Dudas

**Respuestas del 23 y el 24/12/2026 (mandan sobre lo de abajo y sobre las tablas; el detalle, en las decisiones 49 a 56 de `docs/STOCK_DOMINIO_FUNCIONAL.md`):**

- **1:** afuera de las familias.
- **2:** una sola familia, «Falda».
- **3:** conjunto de cortes: cuadrada, tortuguita, peceto, nalga, tapa de nalga y osobuco. Falta confirmar si trae también cuadril, colita de cuadril y bola de lomo.
- **4:** aparte por ahora, en duda: puede ser el mismo pollo cobrado más caro.
- **5:** separados.
- **6:** es Costillita (151), mal anotada. No lleva PLU nuevo.
- **7:** no es la entraña común: es achura, sin PLU propio. Falta confirmar si se cobra como Entraña (33).
- **8:** por unidad.
- **9:** angostos, bife de chorizo y bifes con lomo, juntos. Anchos, ojo de bife y marucha, juntos (falta confirmar la marucha). Asado y asado americano, juntos.

**1. Asado especial (950). ¿Lo dejamos fuera de las familias, como el 998?**
Es de precio abierto: al cobrar, la cajera elige de qué corte salió, y esa regla ya está cerrada. *Mi opinión:* afuera. Si además va en «Asado», la misma venta tendría dos reglas. En Camarones no se usó hasta el 2/12; en San Martín hay dos ventas de prueba.

**2. Falda puchero x2kg (313). ¿Sale de la misma falda que la Falda parrillera?**
Si es así, conviene una sola familia, «Falda», con Falda parrillera, Falda parrillera x2kg y Falda puchero x2kg. Si no, queda sola, como familia «Falda puchero» sin producto común.

**3. Mocho (34). ¿Es una pieza grande que trae varios cortes adentro?**
En Camarones se vendió dos veces, y las dos fue una pieza entera: 28 kg el 21/10 y 25,35 kg el 24/11. Si es así, venderlo es como vender un pedazo de media res: para el stock saca varios cortes de una vez, y eso no lo resuelve una familia. Por ahora queda suelto. En San Martín tiene precio $0.

**4. Pollo de campo (101). ¿Es otro pollo, que se compra aparte?**
Se vende mucho (unos 250 kg en Camarones entre septiembre y el 2/12), pero nunca entró en una visita. Lo dejé fuera de «Pollo», como familia propia. Si llega con el pollo común y se cuenta junto, va en «Pollo».

**5. Maple N1 y Maple N1 x2 (262 y 263). ¿Es un huevo más grande, que se compra aparte?**
Los puse en su propia familia, «Huevo N° 1», para que el conteo diga cuánto queda de cada huevo. Si se cuentan junto con los otros, van en «Huevo» (30 y 60 huevos). Solo están en Camarones.

**6. Carré de cerdo. ¿Con qué PLU se cobra?**
Entró en tres visitas de Camarones (unos 100 kg entre el 27/11 y el 1/12) con una ficha sin PLU, «carre». En el catálogo no hay ningún carré. Si hoy se cobra con otro PLU o con «Otros», conviene crearle el suyo (sección 6).

**7. Centro de entraña. ¿Se cobra como Entraña (33)?**
Entró una vez en Camarones (17,6 kg el 27/11), también con una ficha sin PLU. Si se cobra como Entraña, en la visita hay que elegir Entraña: la visita ya recuerda qué nombre usa cada proveedor.

**8. Salame (519) y Longaniza (520). ¿Se cuentan por unidad o por kilo?**
Se cobran por unidad, pero la visita los carga por kilo. Para el stock hace falta saber cuántas unidades entran. *Mi opinión:* por unidad, porque así se venden; la visita tendría que pedir cuántas trae, además de los kilos de la boleta.

**9. Cortes que quizás salen de la misma pieza. ¿En la cámara se cuentan juntos?**
Hoy van separados, como en la lista de octubre:
- Bifes angostos (12), Bife de chorizo (14) y Bifes c/lomo (13).
- Bifes anchos (11) y Ojo de bife (15).
- Asado (1) y Asado americano (3).

*Mi opinión:* si en la cámara hay una sola pieza y se corta en el momento, van en una familia. Si se guardan ya cortados, quedan separados. Lo saben los carniceros.

---

## 5. Diferencias entre locales

### Camarones y San Martín

En la nube, los dos locales tienen los mismos productos, con el mismo nombre y la misma forma de venta, salvo esto:

| Producto | Camarones | San Martín | ¿Cambia las familias? |
|---|---|---|---|
| Maple N1 (262) y Maple N1 x2 (263) | Los tiene | No los tiene | No. La familia es la misma para todos; San Martín no los vende. |
| Mocho (34) | $12.500 | $0 | No. |
| Roast beef pieza entera (403) | $14.400 | $14.000 | No. |

El local de prueba archivado no se tuvo en cuenta.

### Esta PC y la nube

- **Media res (35):** en la nube va por kilo; en esta PC, por unidad. No cambia las familias: no va en ninguna.
- **Delantero (sin PLU):** está solo en esta PC. Lo creó una visita el 4/12.

### La PC de Camarones tiene fichas que la nube no ve

Es lo más importante para el stock. Entre el 24/11 y el 2/12, varias visitas de Camarones cargaron mercadería en fichas que no están en el catálogo de la nube, ni en esta PC. Las ventas de esos mismos productos sí van a la ficha con PLU. Para el stock, lo que entra y lo que se vende quedarían en fichas distintas y nunca se encontrarían.

- **Fichas repetidas** (hay otra con el mismo nombre y con PLU): Patitas de pollo, Medallón de pollo, Medallón Jamón y Queso, Medallón de merluza, Bastón espinaca, Calabaza, Papa tradicional, Papa carita, Carbón chico, Carbón grande, Carbón especial, Leña, Salame, Longaniza, Morcilla Vasca y Sesos.
- **Fichas sin PLU creadas desde la visita:** «carre» (duda 6), «centro de entraña» (duda 7) y «delanteros» (va a la tabla del delantero).
- **Pan rallado (2/12):** entró a $29.000 la unidad, contra $1.400 el que se vende. Parece el de las milanesas, que es insumo: en la visita va como «No se vende».

Antes de cargar las familias hay que resolver esto: averiguar por qué la visita usa esas fichas y dejar una sola por producto. Es una tarea aparte. Desde esta PC no se ve el catálogo de Camarones: todo esto sale de las visitas del respaldo.

---

## 6. Variantes que convendría crear

Solo sugerencias. Antes de crear un PLU, confirmar que se vende así.

| Familia | Variante nueva | Por qué |
|---|---|---|
| Asado | Asado pieza entera (el costillar) | Es el ejemplo del diseño (decisión 19). Hay pieza entera de vacío, paleta, roast beef y otros, pero no de asado. El siguiente número libre de las piezas enteras es el 413. |
| Carré de cerdo (nueva) | Carré de cerdo | Solo si hoy no tiene PLU (duda 6). Entra seguido y el catálogo no lo tiene. |

Las demás ofertas de siempre (x2kg y piezas enteras) ya existen.

---

## Antes de cargarla

1. Responder las 9 dudas.
2. Resolver las fichas repetidas de Camarones (sección 5).
3. Renombrar el 406, crear el 412 y cargarlos en las balanzas (ya decidido, arreglo 6).
