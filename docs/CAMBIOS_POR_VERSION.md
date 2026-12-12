# Cambios por versión

Qué trae cada instalador, en una línea por cosa. Lo nuevo va arriba. El detalle («antes / ahora») está en `docs/NOVEDADES.md`.

Empezó con la 0.7.12. Para versiones anteriores, ver Novedades.

---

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
