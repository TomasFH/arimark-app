# Antes de la 1.0

Lo que falta hacer antes de la 1.0. Lo de después está en `docs/POST_1.0.md`. **Lo que se termina se borra de esta lista:** al desarrollador no le interesa repasar lo hecho, salvo que lo pida.

Orden acordado el 2026-12-12: primero el 3 (contador de billetes), después el 1, el 2, el tamaño de pantalla, el 4 (deudas de proveedores) y Stock. Lo de proveedores no es urgente: viene de hace tiempo y lo de Oso parece un error humano.

## 1. Control de tickets

- **«Sin saber el medio» en el Resumen**, como línea aparte (ver `docs/CONTROL_DE_TALONES.md`, parte 3, «Quedó pendiente»).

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
- **«Quedó en la caja» aparece dos veces** en el detalle de un turno cerrado: dejar una.

## 3. Herramientas de la cajera

- **Contador de billetes durante el turno**, para que no usen la calculadora para multiplicar billetes por su valor. Es llevar al menú de la caja el contador que ya existe en el cierre (`BillCountGrid`, usado en `CloseShiftScreen`). Diseño en `docs/POST_1.0.md`, «Caja y celu».

## Tamaño de pantalla (primera semana de enero)

- Que las cajeras lean grande sin usar el zoom y sin que se rompan las pantallas. Todo lo decidido está en `docs/TAMANO_DE_PANTALLA.md`.

## 4. Deudas de proveedores: el caso de Oso y dos fallas del saldo (con Opus)

**Qué pasó.** La cajera de la mañana dijo que la deuda con Oso no daba. Unos días antes, el 9/12 a las 12:06, el desarrollador había hecho un ajuste de jefe en el local. Esa mañana el local estuvo un rato sin internet y Oso llevó mercadería. Se revisaron todos los movimientos de Oso en Camarones del 24/11 al 11/12, solo leyendo una copia de la base de la PC de casa.

**Qué se encontró (2026-12-11).**
- La app registró todo bien, también sin internet: cada mercadería tiene su deuda, cada pago y cada venta a cuenta está una sola vez, y no quedó vivo ningún movimiento que debía borrarse. El saldo de la app al 11/12 es **$3.403.162**.
- La diferencia sale del ajuste del 9/12: dejó la deuda en $2.220.206 cuando la app tenía $3.154.036 (−$933.830). Ese número es la mercadería del 9/12 ($2.412.206) menos $192.000. O sea que el ajuste borró los $869.830 que se debían desde el 4/12 (en la app no hay ningún pago a Oso entre el 4 y el 9/12) y descontó $64.000 más que las ventas a cuenta registradas ese día ($128.000).
- Ya había habido un ajuste igual el 25/11: −$255.977 para dejarla en $0.

**Pendiente del caso.** El 2026-12-12 la cajera manda fotos del cuaderno. Con eso, comparar contra la tabla de movimientos y ver si a Oso se le pagó fuera de la app, o si hubo una venta a Oso cobrada como venta común. Después, que un jefe deje el saldo bien con un solo ajuste.

**Tarea técnica (no causó lo de Oso, pero puede dar el mismo síntoma).** El saldo compartido es «saldo acumulado» (los movimientos de hace más de 5 días) más lo nuevo:
1. **La pantalla y el acumulado no deciden igual qué es «nuevo».** La pantalla mira la fecha en que se hizo el movimiento. El acumulado mira la hora en que llegó a la nube. Una PC que sube algo varios días tarde lo deja escondido unos 5 días, y después aparece de golpe; si en ese tiempo un jefe ajusta, el saldo queda corrido. Un movimiento que se vuelve a subir cambia su hora de llegada: la pantalla lo esconde, pero el acumulado lo suma otra vez. Lo de «no recontar un cargo que ya está en el corte» (26/11) solo atrasa ese doble conteo. Pasa en proveedores y en fiados.
   - Propuesta: al subir un movimiento, si ya existe en la nube, no se toca (una lectura por movimiento subido). Después, la pantalla cuenta todo lo que llegó después del corte, sea de la fecha que sea, igual que el acumulado.
2. **Editar o borrar un gasto de proveedor sin internet.** El borrado del movimiento viejo en la nube se intenta una sola vez y no se reintenta. Si falla, quedan el viejo y el nuevo, y la deuda sale más alta. Propuesta: anotarlo en la PC y reintentarlo hasta que salga, como el resto de lo que se sube.
3. Menor: mientras la caja no recibió el saldo de la nube (al abrir o sin internet), muestra la suma de lo que tiene esta PC, que puede estar incompleta. Se corrige sola al conectarse.

No hace falta cambiar reglas de la nube.
