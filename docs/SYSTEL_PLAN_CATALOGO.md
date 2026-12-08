# Plan — Systel en la app real: carga masiva del catálogo (8/12/2026)

**Estado: plan, sin empezar.** No se codea hasta que el desarrollador lo apruebe y conteste las preguntas de la sección 2.

Qué se quiere: que la Systel se cargue **igual que la Kretz**, con un botón que manda todo el catálogo del local de una vez, y que la caja real cobre sus etiquetas. Todo con un instalador nuevo.

Leer antes: [SYSTEL_ESTADO.md](./SYSTEL_ESTADO.md) (qué está probado en campo) y `AGENTS.md`.

---

## 1. Lo que ya está decidido

- **Un solo catálogo y una sola numeración de PLU para todas las balanzas.** El asado tiene el mismo número en la Kretz y en la Systel. El número de PLU del catálogo es el número de PLU en la balanza **y** el código que va a la etiqueta (`pluNumber = pluCode`). Hoy el catálogo va del 1 al 999 (`PLU_MAX`), y entra en las dos marcas.
- **Precio por local**, como la Kretz: se manda el precio vigente del local elegido.
- **Se pisa, no se borra.** Igual que la Kretz: alta o modificación de cada PLU del catálogo. Los PLUs de la balanza que no están en el catálogo quedan como están.
- **La app no cambia la configuración de la balanza.** El prefijo 23/21 se deja puesto a mano con el programa oficial (función 8), como se hizo el 8/12.
- **Siempre se relee cada PLU** (F62) después de mandarlo y se compara campo por campo. El 8/12 se vio que la balanza acepta un PLU mal armado sin avisar: la relectura es el único control.
- **Nada nuevo va a Firestore.** La configuración de la balanza vive en la PC.
- **La Kretz no cambia de comportamiento.**

## 2. Preguntas para el desarrollador (antes de codear)

Cada una trae la recomendación. La respuesta cambia el plan.

1. **¿Cuántas balanzas hay en cada local y a qué PC van?** En particular: ¿alguna PC tiene una Kretz **y** una Systel enchufadas al mismo tiempo, o se pasa el cable de una a otra? Hoy la app, en producción, **sondea todos los COM buscando una Kretz** al arrancar y cada vez que se enchufa algo. Si la Systel está enchufada, ese sondeo le manda mensajes de Kretz. Recomendación: cada PC dice en su configuración qué marca y qué puerto tiene, y el sondeo de Kretz no toca el puerto de la Systel.
2. **Productos con precio $0** (precio abierto, se tipea en la caja). La Kretz los manda en 0 para que se escriba el importe a mano. ¿En la Systel igual? La balanza tiene permitido el precio manual (`PeP=3`), pero no está probado. Recomendación: mandarlos en 0 y probar uno en la etapa 5.
3. **Los PLU de prueba 997 «PRUEBA UNIDAD» y 999 «PRUEBA 999»** siguen en la Systel. Si el catálogo usa esos números, la carga los pisa. Si no, quedan y alguien podría venderlos. Recomendación: borrarlos a mano con el programa oficial (función 5, «Borrar PLU de la Balanza») antes de la primera carga real.
4. **Pedidos y celu.** Hoy solo leen etiquetas Kretz (20). Si en el local con Systel se arman pedidos escaneando etiquetas, no van a andar. ¿Hace falta ya? Recomendación: sumar **Pedidos de la PC** a este plan (es chico: usa el mismo lector que la caja) y dejar el **celu** para después de la 1.0, como el resto del celu.
5. **Quién pone la configuración de la balanza en cada PC.** Recomendación: el desarrollador, una sola vez por PC, desde la pantalla de hardware (solo admin), no con un archivo a mano. Ver etapa B.

## 3. Etapas

Cada etapa cierra con `pnpm -C apps/desktop build:main` y `pnpm test` en verde, y su commit. Se puede parar entre etapas. Modelo: **Opus** para A, B, C y E; **Sonnet** alcanza para D y F.

### A. Traer lo de Systel a la versión actual

`systel-prueba` sale de la 0.7.1; `rediseno-informacion` ya va por la 0.7.7 (53 commits más).

- Rama nueva desde `rediseno-informacion` (por ejemplo `systel-catalogo`) y merge de `systel-prueba`, sin `--force`.
- Archivos que tocaron las dos y pueden chocar: `channels.ts`, `ipc/index.ts`, `preload.ts`, `DevToolsPanel.tsx`, `CashierScreen.tsx`, `hw-api.ts`, `packages/shared/src/index.ts` y el test de `HistoryScreen.expenses`.
- Revisar que la caja siga leyendo Kretz (20) y Systel (23/21) igual que en la prueba del 8/12.
- **Listo cuando:** compila, tests verdes, y la pestaña Systel del modo dev funciona igual.

### B. La PC sabe qué balanza tiene

Reemplaza la etapa 3 vieja (`scale.json`). Depende de las preguntas 1 y 5.

- Configuración por PC: marca (`kretz` | `systel`), puerto, dirección y sector. Guardada en la PC (`safeStorage`, como el puerto Kretz de hoy), nunca en el código ni en Firestore. Sin configuración = Kretz, como hoy.
- Se carga desde una sección de hardware **solo para admin**, con un botón «Probar» que lee la firma (F2) y el formato de etiqueta (F39) y muestra si el pesable está en **23** y el unitario en **21**. Si no, avisa y **no deja cargar el catálogo**: con 20, la caja confunde la etiqueta con una Kretz y cobra mal.
- El sondeo automático de la Kretz (al arrancar y al enchufar) **saltea el puerto de la Systel**.
- **Listo cuando:** en una PC con Systel configurada, la app arranca sin mandarle nada de Kretz a ese puerto, y «Probar» muestra 0060, 0 decimales, 23 y 21.

### C. Carga masiva del catálogo a la Systel

Lo mismo que `kretzSync.handler.ts`, para la Systel. Archivo nuevo `systelSync.handler.ts` con su test.

- Mismo permiso que la Kretz: la cajera solo su local, el admin cualquiera.
- Lee el catálogo del local con la **misma consulta** que la Kretz: sacarla a un módulo compartido en vez de copiarla.
- Antes de mandar nada: firma 0060 y 0 decimales, y formato 23/21. Si no, no manda nada.
- Por cada producto: nombre a 18 (mayúsculas, sin tildes, ñ→N), precio en pesos enteros, P o U según se venda por kilo o por unidad, sector de la configuración. F61 y después F62.
- **Abre el puerto una vez para toda la carga**, no una vez por producto.
- Resultado por producto: bien / no quedó igual (con qué campo) / falló (con el error de la balanza) / omitido (sin precio, o precio arriba de $999.999).
- Progreso en vivo, como la Kretz.
- **Listo cuando:** con el simulador, una carga de 300 productos da el resumen correcto, y los tests cubren: payload válido, payload malformado, sin balanza, firma distinta, formato en 20, precio fuera de rango, un PLU que no relee igual.

### D. La pantalla

- Se usa el **mismo botón y el mismo modal** que hoy cargan la Kretz (`KretzSyncModal`, en la lista de productos y en el panel de admin). El modal dice qué balanza va a cargar según la configuración de la PC. No se hace una pantalla nueva.
- Antes de empezar, en Systel: **lista de productos que quedan con el mismo nombre** al cortar a 18 letras (por ejemplo «Matambre de cerdo especial» y «Matambre de cerdo común»), y cómo se va a ver cada nombre. Los jefes confirman o vuelven a cambiar nombres.
- Al final, el resumen: cuántos quedaron bien, cuáles fallaron y por qué, cuáles se omitieron.
- Textos con «los jefes», nunca «admin». Revisar en claro y en oscuro.

### E. Pedidos (si se contesta que sí a la pregunta 4)

- La pantalla de pedidos de la PC pasa a usar el mismo lector de etiquetas que la caja (Kretz 20, Systel 23/21, suma 22 no).
- Celu: no se toca.

### F. Instalador

- `docs/NOVEDADES.md` con el «antes / ahora».
- Subir la versión, `pnpm build:prod`, push de la rama en el mismo paso.
- La pestaña de prueba Systel sigue **solo en modo dev**.

## 4. Prueba en el local (con el instalador nuevo)

1. Admin: configurar la Systel en esa PC (marca, COM12, dirección 20, sector 2) y «Probar»: 0060, 0 decimales, 23 y 21.
2. Comprobar que la Kretz de esa PC (si hay) sigue andando y cargando como siempre.
3. Borrar a mano los PLU de prueba si se decidió así (pregunta 3).
4. Cargar el catálogo en la Systel. Leer el resumen: cero fallidos, y revisar los omitidos.
5. En la balanza: buscar 3 o 4 productos y ver nombre y precio.
6. Imprimir y cobrar en la caja real: uno por kilo, uno por unidad y uno a precio $0 (si se mandan).
7. Escanear un código de suma (22): no tiene que cobrarse.

## 5. Riesgos

- **Etiqueta con 20 en una balanza nueva o reseteada:** la caja la cobra como Kretz y mal. Por eso la etapa B no deja cargar si el formato no es 23/21.
- **Nombres cortados a 18 que quedan iguales:** la cajera no distingue en la balanza. Por eso la lista de la etapa D.
- **Dos programas con el mismo COM** (Qendra, el programa de prueba, la app): la carga falla. El mensaje de error tiene que decir que se cierren.
- **Precio de la balanza distinto del catálogo** si alguien lo cambia a mano en la Systel: la caja igual cobra el importe de la etiqueta y marca la diferencia, como con la Kretz.

## 6. Fuera de este plan

- Borrar desde la app los PLUs que sobran en la balanza.
- Respaldo de lo que tiene la balanza antes de cargar.
- Detección automática de la marca.
- Cambiar el prefijo desde la app (función 8).
- Celu.
