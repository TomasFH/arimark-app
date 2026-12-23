# Tamaño de pantalla (sin abusar del zoom)

**Estado:** propuesta aprobada. Entra en la 1.0: terminarlo la primera semana de enero de 2027. **Es lo próximo** (decidido el 2026-12-22), en un chat nuevo con Opus y en una rama propia que sale de `pre-1.0`. El plan está abajo. Bocetos en `docs/privado/tamano-propuestas.html` (solo en la PC del desarrollador).

## El problema

Las cajeras usan la app con zoom cerca del 190 % (pantalla algo lejos, lentes). El zoom agranda todo por igual, también márgenes y espacios, y las pantallas se rompen: aparecen barras para desplazarse y, en «Cobrar venta», las formas de pago quedan cortadas. Pasa en la caja, en Pedidos y seguramente en muchas otras pantallas: es casi un rediseño completo del POS.

## Lo decidido (2026-12-11)

- **Tres pasos, en este orden:**
  1. rearmar las pantallas para que entren en poco alto;
  2. un «Tamaño» propio de la app, guardado por usuaria en cada PC (como el zoom desde diciembre de 2026);
  3. una red de seguridad que acomode las pantallas si igual suben el zoom.
- **No es solo la caja:** van todas las pantallas y menús (Pedidos incluido).
- **El encabezado de la caja** (nombre del local, turno y plata en caja) mantiene el espacio que tiene hoy. No apretarlo.
- **Formas de pago con color**, como en el boceto.
- **La nota de la venta** aparece cerrada y se abre al tocarla. Para marcar que hace falta una nota se usan los tonos rojizos que ya usa la app, no amarillo.
- **Tamaño base:** el desarrollador usa la app entre 140 % y 150 % de zoom en su monitor de 1920 × 1080, y prefiere 140 %. El «Normal» nuevo tiene que leerse como hoy al 140 %, pero con los márgenes y espacios de un diseño pensado para ese tamaño. Las cajeras usan cerca de 190 %: eso es «Grande» o «Muy grande».
- **«Muy grande» en un monitor chico:** baja solo a «Grande». No se averigua el monitor del local: se va viendo cómo queda.

## Aclarado por el desarrollador (2026-12-22)

- Las cajeras usan entre 180 % y 200 %; él, 140 %. Nadie usa el 100 %: todo se ve chico.
- La idea es tener pocos tamaños para elegir y agrandar **la letra**, no todo por igual.
- Afecta a casi toda la app: hay que mirar cada pantalla y ventana, y que quede igual o mejor.
- Ejemplo de lo que busca: lo que se hizo en el Resumen de los jefes, donde había letra muy chica al lado de otra grande.

## Plan (2026-12-22)

### Cómo está hoy

- El tamaño es solo el zoom de la ventana, de 60 % a 200 %, uno por usuaria en cada PC (`electron/ipc/uiSettings.handler.ts`). La pantalla de ingreso usa 120 % fijo.
- La letra de la app es casi toda chica: unos 1.750 de los 1.990 usos de tamaños de letra son de 14 px o menos, y unos 260 están escritos en píxeles fijos (168 son de 10 px).
- En un monitor de 1920 × 1080, al 190 % la pantalla queda como una de 1010 × 568, menos los bordes de la ventana. Al 140 % queda como una de 1371 × 771.

### La idea

Cada tamaño junta dos cosas: un zoom moderado y una letra más grande. Así la letra crece y los márgenes casi no.

| Tamaño | Letra como hoy al | Zoom real | Letra aparte | Lugar en la pantalla |
|---|---|---|---|---|
| Chico | 120 % | 105 % | × 1,14 | 1829 × 1029 |
| Normal (por defecto) | 140 % | 120 % | × 1,17 | 1600 × 900 |
| Grande | 165 % | 130 % | × 1,27 | 1477 × 831 |
| Muy grande | 190 % | 140 % | × 1,36 | 1371 × 771 |

Con «Muy grande», las cajeras leerían como hoy al 190 % y tendrían el lugar que hoy tiene el desarrollador al 140 %. Son números de partida: se ajustan mirando el paso 1.

### Pasos (cada uno con su commit y sus pruebas)

1. **Prueba en dos pantallas:** la caja y «Cobrar venta», en los cuatro tamaños, en claro y en oscuro. El desarrollador la aprueba antes de seguir. Si la idea no convence, se cambia acá, no después de tocar todo.
   - **Estado (2026-12-22):** hecho y unido a `pre-1.0`, **idea aprobada por el desarrollador el mismo día**. No se cambió ningún número de la tabla. La letra propia crece solo en la caja y en Cobrar venta (clase `letter-scale`); el resto de la app usa solo el zoom del tamaño. Quien no eligió tamaño sigue con su porcentaje: pasarlo solo a un tamaño, y Normal por defecto, quedan para el paso 3.
2. **La base:** los tamaños de letra de `tailwind.config.ts` pasan a depender del Tamaño elegido, y los 260 en píxeles fijos pasan a esa escala. Nada de menos de 12 px.
   - **Estado (2026-12-23):** hecho, probado por el desarrollador y unido a `pre-1.0`. La letra crece en toda la app (`--letter`). También crecen los anchos que encierran texto (ventanas, columnas, campos); los márgenes y los íconos no. Un ancho nuevo escrito a mano va `w-[calc(9rem*var(--letter))]`. Los cortes `sm`/`md`/`lg`/`xl` son más altos que los de Tailwind, para que las dos columnas aparezcan solo cuando entran.
3. **El selector:** Chico / Normal / Grande / Muy grande en Ajustes de la caja y en la tuerca de los jefes, por usuaria. Ctrl + y Ctrl − cambian de tamaño; Ctrl 0 vuelve a Normal. Quien ya tenía zoom arranca en el tamaño más parecido (menos de 130 %, Chico; de 130 % a 150 %, Normal; 160 % y 170 %, Grande; 180 % o más, Muy grande). Quien nunca lo cambió arranca en Normal. El desarrollador también acepta que se reinicien.
   - **Estado (2026-12-23):** hecho y unido también. El porcentaje ya no existe. Quien tenía guardado justo 100 % pasa a Normal, no a Chico: se guardaba solo al cambiar el tema, sin haber tocado el zoom. La pantalla de ingreso sigue en 120 % fijo.
4. **Pantalla por pantalla,** por grupos, corrigiendo lo que se corte y emparejando letra chica con letra grande:
   - a. Caja, carga manual, Cobrar venta, Fiado.
   - b. Abrir turno, Cerrar caja, Caja cerrada, Consultar turno.
   - c. Pedidos y Registrar pedido.
   - d. Gastos, Ingresos, Vales, Pagar sueldos, Sebo.
   - e. Mercadería recibida, Mercadería entre locales, Proveedores y sus cuentas.
   - f. Control de talones, Descuentos y recargos, Contador de billetes, Fiados.
   - g. Jefes: Resumen, Historial, Empleados, Gestión de locales, Catálogo.
   - h. Conteo de stock e Historial de conteos: solo que no se corten; el resto va con Stock.
   - **Estado (2026-12-23):** todos los grupos hechos en la rama `claude/tamano-de-pantalla-d14ee2`, sin unir. Probados y aprobados por el desarrollador el 23/12. Se midieron 487 vistas en Normal, Grande y Muy grande, en 1920 × 1080 y 1366 × 768, también con importes de millones. Quedan con puntos suspensivos a propósito las notas largas, el detalle de un gasto en el Historial y algún nombre muy largo: se leen al abrirlos o al pasar el mouse. También se cambiaron los colores fijos de avisos y saldos por los del tema.
5. **Red de seguridad:** en un monitor chico, si «Muy grande» no entra, baja solo a «Grande».
   - **Estado (2026-12-23):** hecho en la misma rama. Es monitor chico si mide menos de 1500 de ancho, con la escala de Windows ya contada. Lo elegido no se pierde: en un monitor más grande vuelve «Muy grande». Por eso, en 1366 × 768 alcanza con revisar hasta «Grande».

De los bocetos ya aprobados salen también, en 4a: formas de pago arriba y con color, nota cerrada, y carga manual en una fila.

**Anotado al medir 475 vistas en los cuatro tamaños (2026-12-23), para el paso 4.** En 1920 × 1080 no se corta ningún importe; quedan con puntos suspensivos textos del Resumen en «Muy grande» (tarjeta Medias reses, referencias del círculo de Efectivo y tarjeta). En 1366 × 768, en «Grande» y «Muy grande»: Historial (detalle de la caja), Abrir turno (contador), Catálogo (nombres), Mercadería recibida, Fiados y Empleados. En Proveedores, el texto «Ajuste» casi no se lee en claro: es de antes.

**Cómo se revisa cada pantalla:** los cuatro tamaños, en claro y en oscuro, simulando 1920 × 1080 y 1366 × 768, con listas largas y nombres largos. No se toca ninguna cuenta ni nada que guarde plata.

### Respondido por el desarrollador (2026-12-22)

1. **Tamaños:** 140 / 165 / 190 para empezar. No hay forma de saberlo hasta verlo: se confirma con la prueba del paso 1.
2. **El zoom en porcentaje se va.** Quedan los tamaños, más uno **«Chico»** por si alguien usa una pantalla muy grande. **Por defecto, Normal** (lo que hoy es 140 %).
3. **0.9.0:** la idea es tenerlo listo para el 26/12 e incluirlo. Si no se llegó a probar del todo, la 0.9.0 sale sin esto. Por eso queda en su rama, sin unir a `pre-1.0`, hasta que él lo apruebe. *(23/12: aprobó y se unieron los pasos 1 a 3; el paso 4 va en una rama nueva.)*
