# Antes de la 1.0

Lo que falta hacer antes de la 1.0. Lo de después está en `docs/POST_1.0.md`. **Lo que se termina se borra de esta lista:** al desarrollador no le interesa repasar lo hecho, salvo que lo pida.

Orden acordado el 2026-12-12 (a la noche): **primero el 4 (deudas de proveedores), máxima prioridad**, y después el 2, el tamaño de pantalla y Stock. El caso de Oso mostró que, con internet inestable, la caja puede mostrar una deuda equivocada en millones sin avisar.

## 2. Historial compacto (mejor experiencia para los jefes)

- **Lo primero que se ve de un turno:** si la caja dio bien o mal y, si dio mal, por cuánto.
  - «Dio bien» no es «caja exacta»: es que la diferencia quede dentro del margen. Mal es que falte o sobre **más de $1.000**. Una caja exacta prácticamente no existe: en dos años, lo más cerca fue un faltante de $8, en una prueba.
  - **Decidido el 2026-12-10: monto fijo, el mismo para faltante y sobrante y para todos los locales.** Lo que importa es que no sobre ni falte, sin importar cuánta plata maneje el local. Arranca en $1.000 y lo cambian solo los jefes, en «Gestión de locales», arriba de la lista: «Margen de la caja (todos los locales): $1.000 · Cambiar».
  - Más adelante, quizás, que se ajuste solo. Si nadie lo sube, con la inflación todas las cajas empiezan a dar «mal» cuando ya no debería preocupar. El porcentaje que lo resolvería está en `docs/POST_1.0.md`.
  - El margen se guarda en cada turno al cerrar, para que cambiarlo no cambie los turnos viejos.
  - **El estado tiene que contar las correcciones** (ventas olvidadas, ventas o gastos anulados, cierre corregido). Si no, cargar la venta olvidada nunca le saca el «Sobró» al turno. La ficha sellada no se toca: se calcula con las correcciones encima.
  - La plata «Sin saber el medio» no entra en el efectivo esperado, pero se muestra al lado de la diferencia (ver `docs/CONTROL_DE_TALONES.md`, parte 3).
  - Los tres estados («Dio bien», «Faltó», «Sobró», con el número al lado) y la revisión pendiente también están en `docs/POST_1.0.md`. Antes de mostrar colores, comprobar que la cuenta da igual que la pantalla de cierre en los 5 turnos con diferencias grandes.
- **Más compacto.** Lo que muestra hoy el detalle está bien. Va un resumen corto, y lo de hoy se despliega con «ver detalle» o en una ventana.
- **Hecho en código el 2026-12-13, falta probar en la app y armar instalador.** Migración local `0082` (margen en `stores` y en `shifts`). Sin cambiar reglas: el margen viaja en la ficha del local y en la del turno (ninguno está entre las claves de plata). Lo que falta mirar al probar:
  - Que el estado coincida con lo que vio la cajera al cerrar, en los turnos con diferencias grandes de Camarones.
  - La lista suma solo las correcciones que la PC ya tiene (no lee de la nube para eso). Una corrección hecha en otra PC se ve en el detalle, pero en la lista recién cuando esta PC la baja (por ejemplo, al mirar el Resumen de esa semana).
- **Decidido el 2026-12-12:**
  - Arriba del detalle: fecha, turno, cajera, horario, total vendido y el estado de la caja con el número. «Cómo se cobró» y las cuentas de la caja van en «Ver detalle», desplegable en el mismo lugar. Las pestañas siguen igual.
  - Las cajeras también ven el estado (ya ven los números de la caja).
  - La cuenta es la de la pantalla de cierre (apertura + efectivo + señas + cobros de fiado + ingresos − gastos). Revisado en el código: la ficha sellada da lo mismo, así que el estado coincide con lo que vio la cajera. La cuenta del Resumen de la nota de `POST_1.0.md` era otra.
  - El margen de los jefes se guarda en la ficha de cada local (`stores`), igual en todos: se lee con los locales, sin lecturas nuevas y sin cambiar reglas. El turno guarda el suyo al cerrar; los turnos viejos usan el de hoy.
- **«Quedó en la caja» aparece dos veces:** arreglado en `2caf49b`. Si se puede corregir el cierre, aparece solo al lado de «Corregir cierre»; si no, en las cuentas de la caja.

## Resumen de los jefes: Gastos, Mercadería, Fiados y Ventas (diseño, anotado 2026-12-14)

No es urgente. Es diseño y experiencia: arrancar **proponiendo varios diseños** antes de programar (Resumen en `src/routes/SummaryScreen.tsx` y `src/routes/summary/`). Revisar en claro y en oscuro.

- **Gastos.** El detalle tiene que verse de entrada, sin tocar «Ver detalle de gastos». El diseño está bien, pero se siente muy simple. Se busca algo con más vida, sin sumar colores. Traer propuestas.
- **Mercadería.** Lo mismo que en Gastos: propuestas de rediseño.
- **Fiados: los números tienen que estar de entrada.** Hoy al abrir se ven «Fiado nuevo» y «Cobros del período» armados con los turnos cerrados que ya tiene la PC. «Ver fiado del período» los vuelve a pedir a la nube, con todos los movimientos del período (incluidos los cobros sin turno). Por eso los números cambian al tocarlo y puede desaparecer la línea «Hay cobros sin turno…». El botón existe para ahorrar lecturas de la nube, pero confunde. Buscar cómo mostrar un solo número de entrada, sin gastar muchas lecturas (ver la memoria «Firestore Spark óptimo»). Caso visto: Camarones, semana del 7 al 13/12.
- **Fiados: aclarar «Deuda de ahora».** Es lo que deben hoy los clientes por fiados (todo lo acumulado, no solo el período). Se confunde con lo que el local le debe a los proveedores. Buscar un nombre que no deje dudas (por ejemplo «Los clientes deben hoy»).
- **Fiados: «Los que más deben» se queda.** Gusta así. Revisar que esté al día.
- **Fiados: volver de «Ver todos en Fiados» no tiene que reiniciar el Resumen.** Hoy, al volver, el Resumen arranca de cero (local, período y pestaña). Tiene que quedar como estaba.
- **Ventas: «Ventas por hora» muestra una barra de desplazamiento abajo que casi no se mueve.** Las barras se pasan apenas del ancho. No tiene que aparecer: que las 24 horas entren en el ancho, o que el desplazamiento solo aparezca si de verdad hace falta.

## Tamaño de pantalla (primera semana de enero)

- Que las cajeras lean grande sin usar el zoom y sin que se rompan las pantallas. Todo lo decidido está en `docs/TAMANO_DE_PANTALLA.md`.

## Una de las últimas: rediseño del resumen «Caja cerrada» (sin prioridad)

Anotado el 2026-12-13. Es solo diseño: si no llega, pasa a `docs/POST_1.0.md`.

- **Qué molesta:** son unas 25 líneas iguales, una abajo de la otra, en una columna angosta centrada (parece hecha para celular). Todo pesa lo mismo, así que no se ve qué importa.
- **Qué se queda:** toda la información está bien; no se saca nada. Que la cajera no lea cada número es aceptable: lo que importa es si la caja dio bien. Si algo no cuadra, ahí se mira el detalle.
- **Qué se busca:** que se note lo importante (el estado de la caja y los números del cierre) y lo demás quede de apoyo, aprovechando el ancho de la pantalla de la PC.
- **Cómo arrancar:** el agente **propone varios diseños** al desarrollador antes de codear (recap en `src/lib/closeShiftRecap.ts`, pantalla en `CloseShiftScreen`). Revisar en claro y en oscuro.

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
- Ideas que salen del caso (decidir si van): buscador en Proveedores; avisar cuando un gasto «Otros» lleva el nombre de un proveedor («¿Es un pago a Oso? Usá Saldar»).
- Esto sube la prioridad del punto 3 de la tarea técnica de abajo: el saldo sin internet no es «algo menor», puede estar corrido en millones y llevar a pagar mal o a ajustar mal.
- Sueltos, para la cajera: la mercadería del 7/12 no está en la app, y el tercer cajón del 9/12 tampoco. Si ese cajón se cobró como venta común, en la caja de ese turno habrá una diferencia de $64.000. Esta PC no tiene las ventas de Camarones, así que no se pudo ver.
- No se sabe por qué la app tenía $869.830 al 4/12 y el cuaderno $0 al 7/12. Hace falta la página del cuaderno del 4 al 6/12. Puede ser un pago a Oso hecho fuera de la app. Ya no cambia el saldo.

**Tarea técnica (no causó lo de Oso, pero puede dar el mismo síntoma).** El saldo compartido es «saldo acumulado» (los movimientos de hace más de 5 días) más lo nuevo:
1. **(Hecho en código el 12/12, sin commit: la subida no toca lo que ya está en la nube y la pantalla cuenta por hora de llegada. Falta desplegar el celu junto con las PCs.)** **La pantalla y el acumulado no deciden igual qué es «nuevo».** La pantalla mira la fecha en que se hizo el movimiento. El acumulado mira la hora en que llegó a la nube. Una PC que sube algo varios días tarde lo deja escondido unos 5 días, y después aparece de golpe; si en ese tiempo un jefe ajusta, el saldo queda corrido. Un movimiento que se vuelve a subir cambia su hora de llegada: la pantalla lo esconde, pero el acumulado lo suma otra vez. Lo de «no recontar un cargo que ya está en el corte» (26/11) solo atrasa ese doble conteo. Pasa en proveedores y en fiados.
   - Propuesta: al subir un movimiento, si ya existe en la nube, no se toca (una lectura por movimiento subido). Después, la pantalla cuenta todo lo que llegó después del corte, sea de la fecha que sea, igual que el acumulado.
2. **(Hecho en código el 12/12, sin commit.)** **Editar o borrar un gasto de proveedor sin internet.** El borrado del movimiento viejo en la nube se intenta una sola vez y no se reintenta. Si falla, quedan el viejo y el nuevo, y la deuda sale más alta. Propuesta: anotarlo en la PC y reintentarlo hasta que salga, como el resto de lo que se sube.
3. **(Hecho en código el 12/12, sin commit: ahora usa el último saldo confirmado y avisa.)** Menor: mientras la caja no recibió el saldo de la nube (al abrir o sin internet), muestra la suma de lo que tiene esta PC, que puede estar incompleta. Se corrige sola al conectarse.

No hace falta cambiar reglas de la nube.

## Reportes de errores a la nube (de las últimas tareas, con Opus)

Idea del 2026-12-12. Que la app avise sola qué falló y qué se estaba haciendo, sin depender de que las cajeras lo cuenten. Los reportes los ve solo el desarrollador; ni las cajeras ni los jefes los ven.

**Qué hay hoy.** Si una pantalla se rompe, aparece «Esta pantalla no se pudo mostrar» con Volver y Reintentar, pero abajo muestra el error técnico (en inglés). El error queda solo en el registro de esa PC. No cubre los errores al guardar, los del proceso principal ni la ventana entera que se cae.

**Lo que ve la cajera.**
- Un mensaje simple («Algo salió mal. Reintentá») y un código corto para dictar por teléfono. Sin texto técnico. Solo si la causa se puede explicar sin jerga, se dice cuál es.
- El código tiene dos partes, por ejemplo `CAJA-12 · K7P3`: el **tipo** de error (el desarrollador le anota en el código una «posible causa», y esa lista crece con cada error real) y el **suceso** puntual (para buscarlo en la nube). Sin letras que se confundan (O/0, I/1).
- Si se cae la ventana entera, se vuelve a cargar sola.

**Qué se guarda de cada error.** Versión de la app, PC, local, usuaria, pantalla, el rastro de las últimas acciones (pantallas abiertas, botones tocados, sin contraseñas ni datos de clientes), y el horario: primera y última vez, y las horas de cada vez, con un tope.

**Graves y leves (decidido el 2026-12-12).**
- **Grave:** la cajera vio el cartel de error o la ventana se recargó. Se sube al instante; sin internet, apenas vuelve. Prioridad máxima.
- **Leve:** falló algo por detrás y la cajera no se enteró. Queda en la PC y se sube todo junto al cerrar el turno. Si no hubo cierre (PC de casa, corte de luz, app cerrada a la fuerza), al abrir la app la próxima vez.
- La clasificación es automática; nadie la decide a mano.
- **Errores que se repiten:** no cambian de categoría solos, porque puede ser algo serio o un aviso que quedó informando a cada rato. Se destacan con una marca y el contador, para que se vean de un vistazo al consultar, y el desarrollador decide qué es.
- **El mismo error en varias PCs o locales** también se destaca, aunque pase pocas veces en cada una: suele indicar una falla de la app y no de una PC puntual.

**Cuidar la cuota gratis.** El mismo error en la misma PC se junta en un solo reporte con contador («pasó 37 veces»), con tope por día. Los leves suben en un solo envío. Las PCs solo pueden escribir reportes, nunca leerlos. Las lecturas son solo las del desarrollador al consultar.

**No son errores:** quedarse sin internet o sin balanza. Ya tienen su aviso y no van a los reportes.

**Para que se entienda dónde falló.** En el instalador el código va comprimido y el «dónde» llega ilegible. En cada versión hay que guardar aparte (nunca en el instalador ni en GitHub público) el archivo que lo traduce.

**Hecho por nosotros, sobre Firestore.** No se usa un servicio de afuera tipo Sentry: ya tenemos la nube, la subida que espera internet y las reglas, y así se controla qué se guarda.

**Consultarlos:** solo el desarrollador. Falta decidir cómo (pantalla oculta de desarrollador o un comando).

**Antes, de paso: limpiar los avisos de balanza.** Las balanzas ya andan bien. Sacar los avisos y registros que miran a cada momento si hay una balanza conectada, y dejar solo los que hagan falta de verdad.
