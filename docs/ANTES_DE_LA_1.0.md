# Antes de la 1.0

Lo que falta hacer antes de la 1.0. Lo de después está en `docs/POST_1.0.md`. **Lo que se termina se borra de esta lista:** al desarrollador no le interesa repasar lo hecho, salvo que lo pida.

Orden acordado el 2026-12-11: primero el 3 (contador de billetes), después el 1, el 2, el tamaño de pantalla y Stock.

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
