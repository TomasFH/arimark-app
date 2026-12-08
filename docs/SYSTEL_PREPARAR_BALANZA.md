# Preparar una Systel Cuora Max nueva (una sola vez por balanza)

Paso a paso para que una Systel imprima etiquetas que la caja sepa cobrar. Se hizo por primera vez el **8/12/2026** con la balanza del local y funcionó.

Lo hace el desarrollador, no los jefes ni las cajeras. Se hace **una sola vez por balanza**: la configuración queda guardada en la balanza aunque se apague. Hay que repetirlo solo si la balanza es nueva, si la resetean de fábrica o si alguien la toca con Qendra.

## Por qué hace falta

De fábrica, la Systel imprime las etiquetas de productos por peso empezando con **20**. La Kretz también empieza con 20, pero ordena los números distinto. Si la caja ve un 20, cree que es una Kretz y cobra mal. Ejemplo real del 8/12: la etiqueta Systel `2009990310500` ($31.050) se leería como «producto 99 a $90.310,50».

Por eso a la Systel se le cambia el comienzo a **23** para los productos por peso. Los productos por unidad ya vienen con **21** de fábrica y no se tocan.

| Comienzo de la etiqueta | Qué balanza | Qué hace la caja |
|---|---|---|
| **20** | Kretz | La cobra como Kretz |
| **23** | Systel, por peso | La cobra como Systel |
| **21** | Systel, por unidad | La cobra como Systel |
| **22** | Systel, suma del ticket (el código de abajo de todo) | No la cobra |

## Qué hace falta

- La balanza enchufada por USB a la PC, **sola** (no puede haber otra balanza enchufada).
- El programa **«Prueba Protocolo Balanza Cuora - Systel»**. Viene en el ZIP «Protocolo Cuora 2 y Cuora MAX» de la página de soporte de Systel, sección Instructivos → Qendra – Cuora. Es el mismo que se usó el 28/11 y el 8/12.
- **Cerrados**: Qendra, la app (instalada o en modo dev) y cualquier otro programa que use la balanza. El puerto lo puede usar uno solo a la vez.

## Paso a paso

### 1. Ver en qué puerto quedó la balanza

En Windows: Administrador de dispositivos → «Puertos (COM y LPT)». Aparece como **«USB Serial Port (COMx)»**. En el local fue **COM12**. Si no aparece, falta el driver: está en la misma página de soporte, guía «CUORA Instalación manual drivers».

### 2. Abrir el programa y conectarse

1. Abrí «Prueba Protocolo Balanza Cuora - Systel».
2. **Puerto Com**: elegí el de la balanza (por ejemplo COM12).
3. **Nº IP Balanza**: **20**. Es la dirección que traen de fábrica.
4. Tocá **«Abrir Puerto»**.
5. Para ver si contesta, tocá **«Estado (Ping)»**. Si no contesta, probá con **0** en «Nº IP Balanza». Si tampoco, revisá el puerto y que no haya otro programa abierto.

### 3. Guardar cómo estaba (respaldo)

1. En **Funcion** escribí **39**. **Parametros** vacío.
2. Tocá **«Enviar Datos»**.
3. En «Recibidos» aparece la configuración. **Sacale una foto.** Fijate en estas partes:
   - `E_P=20PPPPIIIIII`: productos por peso. Esto es lo que se cambia.
   - `E_U=21PPPPIIIIII`: productos por unidad. Tiene que decir 21.
   - `E_S=22AAIIIIIIII`: suma del ticket. No se toca.
   - `CAdm=`: la clave de administrador de la balanza. **No la anotes en el repositorio ni la compartas.**

### 4. Cambiar el comienzo de los productos por peso a 23

1. En **Funcion** escribí **8**.
2. En **Parametros** escribí exactamente, todo en mayúsculas y sin espacios:
   ```
   P23PPPPIIIIII
   ```
   La primera `P` quiere decir «productos por peso». Lo demás es el formato: `23`, el número de producto en 4 cifras (`PPPP`) y el importe en 6 (`IIIIII`). Son 13 caracteres en total.
3. Tocá **«Enviar Datos»**.
4. En «Recibidos» tiene que aparecer **ACK** (puede tener algún símbolo raro alrededor, es normal). Si aparece:
   - **E5**: sobran o faltan letras. Revisá que sean 13 caracteres.
   - **E8**: la balanza no aceptó el contenido. Revisá mayúsculas y que no haya espacios.

**Solo si en el paso 3 `E_U` no decía 21**: repetí este paso con `U21PPPPIIIIII` en Parametros (la `U` es «productos por unidad»).

### 5. Comprobar

1. **Funcion** 39, Parametros vacío, «Enviar Datos».
2. Tiene que decir **`E_P=23PPPPIIIIII`** y **`E_U=21PPPPIIIIII`**.

### 6. Imprimir una etiqueta de prueba

1. Tocá **«Cerrar Puerto»** y cerrá el programa.
2. En la balanza, pesá algo con cualquier producto que tenga cargado e imprimí.
3. Mirá los números debajo del código de barras: tienen que **empezar con 23**. Ejemplo real del 8/12: `2309990016502` = 23, producto 0999, $1.650 (`001650`) y un número de control al final.

Si sale 23, la balanza está lista para que la app le cargue el catálogo.

## Para volver atrás

Igual que el paso 4, con `P20PPPPIIIIII` en Parametros. Ojo: con 20, la caja vuelve a confundir esas etiquetas con las de la Kretz.

## No tocar

- **Función 4**: carga mal los precios (tomó $15.000 como $150).
- Los botones **«Apagar Balanza»** y **«Borrar PLU de la Balanza»** del programa, salvo que sea a propósito.
- En Qendra, el **botón verde** de la pantalla «Equipos»: borra todo.
- Las funciones **9**, **26**, **32** y **35**: borran sectores con sus productos, apagan la balanza, ponen en cero las ventas o la dejan bloqueada al encender.

## Si la dirección no es 20

La dirección se ve y se cambia en el menú de la balanza: **Menú → Administrador → 11 Configurar equipo → 3 Conectividad → 1 Identificación**. Para entrar a «Administrador» pide la clave, que es el número `CAdm` del paso 3. Conviene dejar todas las Systel en **20**, así la app no tiene que adivinarla.
