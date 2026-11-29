# Handoff — Systel Cuora Max (29/11/2026)

Leer antes de implementar. El plan por etapas está en [SYSTEL_IMPLEMENTACION_PLAN.md](./SYSTEL_IMPLEMENTACION_PLAN.md). La sección 0 de [SYSTEL_CUORA_MAX_PROTOCOLO.md](./SYSTEL_CUORA_MAX_PROTOCOLO.md) manda sobre el resto de ese archivo. Las secciones 5, 7 y 8 describen un diseño más grande que **no** es esta entrega.

## Rama

| Qué | Valor |
|---|---|
| Rama | `cursor/systel-cuora-max-ca23` |
| Base | `origin/rediseno-informacion` (`ec6bdc5`, desktop **0.6.19**) |
| No usar como base | `main` |

## Alcance

Mandar PLUs con F61 y cobrar el ticket en la caja. El prefijo lo deja puesto el operador en el programa oficial.

| Tema | Decisión |
|---|---|
| Config | `userData/scale.json`: `brand`, `port`, `address`, `sector`. Sin archivo, sigue Kretz. Sin tabla, sin migración, sin detección |
| F8, F4, F5, F9, F10, F26, F32, F33, F35, F64 | No se mandan |
| F61 | 155 bytes por offsets, tipo EAN `0`, formato `20PPPPIIIIII`, hasta ver la etiqueta con el 23 ya configurado. Detalle en el plan |
| F62 | Siempre después de cada F61, campo a campo. La respuesta trae un byte de gestión de más |
| Nombres | 18, mayúsculas, sin tildes, `ñ`→N. Repetidos: se muestran y el admin confirma |
| Precios | Enteros de 6 dígitos si F2 dice `D0`. Si no entra, no se envía y se avisa. Tope $999.999 |
| Tickets | Caja: `23` pesable y `21` unitario = Systel; `20` = Kretz. Sumas `22` no se cobran |
| Celu y pedidos | Fuera. Siguen en `parseKretzBarcode` |
| Kretz | Sin cambio de comportamiento y sin mudarlo de módulo |
| Datos | El JSON vive en la PC. Nada de esto va a Firestore |

## Prohibido

- Escribir configuración desde la app, incluso en la detección (no hay detección).
- Hardcodear COM, dirección, sector o marca.
- Mandar F61 si la firma no es `0060` o los decimales no son `D0`.
- Copiar el renglón de 153 caracteres de la sección 0. Faltan 2 ceros; se arma por offsets.
- `pnpm dev` en la PC del local si esa base es la de producción.

## Cómo seguir

Pedir la etapa por número, de la 1 en adelante. Cada una tiene su commit (`tipo(alcance): descripción` en minúsculas) con `pnpm test` verde. La prueba de puerto la hace una persona en el local, con Qendra e iTegra cerrados.
