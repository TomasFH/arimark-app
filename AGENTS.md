# AGENTS.md — Reglas innegociables del proyecto

Este archivo es la fuente de verdad para el agente. Se lee al inicio de cada sesión y antes de cerrar cualquier To-Do. Ninguna regla de este archivo puede ser ignorada, omitida ni relajada sin aprobación explícita del desarrollador.

---

## Gestor de paquetes

- **Usar pnpm exclusivamente.** Nunca npm ni yarn.
- Todos los comandos de instalación son `pnpm add`, `pnpm install`, `pnpm run`. Nunca `npm install` ni `npm run`.
- El archivo de lock es `pnpm-lock.yaml`. Si aparece un `package-lock.json` o `yarn.lock` en el repo, es un error y debe eliminarse.
- Configurar `.npmrc` en la raíz con `shamefully-hoist=false` y `strict-peer-dependencies=false` para compatibilidad con electron-builder.

## Selección de dependencias

Antes de agregar cualquier paquete nuevo, verificar que sea confiable. Los criterios no son rígidos sino una guía para el juicio:

- Preferir paquetes con historia probada sobre paquetes nuevos sin track record.
- Desconfiar de paquetes con menos de 1.000 descargas semanales totales salvo que sean de un autor reconocido o estén recomendados explícitamente en la documentación oficial de una herramienta del stack.
- Si el último commit tiene años pero el paquete tiene muchas descargas e issues cerrados, es una señal positiva, no negativa. Significa que está terminado, no abandonado.
- Si el paquete tiene vulnerabilidades abiertas de severidad alta o crítica reportadas en npm, buscar alternativa o justificar explícitamente antes de usarlo.
- Ante la duda entre dos opciones equivalentes, elegir la que tenga más descargas semanales.

Si el agente propone una dependencia que genera duda, debe mencionarlo antes de instalarla y esperar confirmación del desarrollador.

---

## Calidad de código y deuda técnica

El agente aplica buenas prácticas en todo código que escribe o modifica. No existe "solución rápida que ya arreglaremos después": si algo se hace mal ahora, se convierte en un problema más costoso en fases futuras.

Reglas concretas:

- **Sin atajos que generen deuda técnica.** Si la solución correcta requiere más trabajo, se hace correctamente. Si hay una restricción de tiempo o contexto que impide hacerlo bien, el agente lo indica explícitamente y espera decisión del desarrollador antes de proceder con una solución degradada.
- **Funciones y módulos con una sola responsabilidad.** Un archivo no mezcla lógica de negocio, acceso a datos y presentación.
- **Sin duplicación de lógica.** Si el mismo comportamiento se necesita en dos lugares, se extrae a una función o módulo compartido antes de copiar código.
- **Nombres descriptivos.** Variables, funciones y archivos se nombran por lo que hacen, no por lo que son (`confirmarVenta`, no `handler2`).
- **Errores siempre explícitos.** No se silencian errores con `catch` vacíos ni `console.log` sin acción. Todo error se registra con `electron-log` y se propaga o maneja de forma deliberada.
- **Si el agente detecta deuda técnica existente** mientras trabaja en un área, la señala al desarrollador aunque no sea parte del To-Do activo. No la corrige silenciosamente sin avisar (podría romper otras cosas), pero tampoco la ignora.

## UI — campos numéricos

Todo campo de entrada que espere un número entero (montos en pesos, cantidades enteras, etc.) debe seguir este patrón. **Nunca usar `type="number"`.**

- **Componente obligatorio:** `src/components/NumericInput.tsx` (utilidades en `src/lib/numericInput.ts`). No crear `<input>` numéricos ad hoc.
- **Solo dígitos:** filtrar cualquier carácter que no sea `0-9` al escribir o pegar (lo hace el componente).
- **Autoformateo:** separador de miles con punto al estilo es-AR (`1000` → `1.000`; se ajusta solo según la longitud).
- **Atributos permitidos del input:** `type="text"` e `inputMode="numeric"`. Con eso se evita el incremento/decremento con scroll y flechas de `type="number"`, y en móvil sigue apareciendo el teclado numérico.
- **Prohibido `pattern` nativo (HTML5):** no agregar `pattern="[0-9]*"` ni ningún otro `pattern` en campos con autoformateo. El navegador valida el **texto visible** del input; un valor como `1.250.000` no coincide con `[0-9]*` y bloquea el submit con *"Haz coincidir el formato solicitado."* aunque el dato sea correcto. Esta regla no tiene excepciones.
- **Validación en código, no en HTML:** la restricción a dígitos ocurre al escribir/pegar (`formatNumericInputValue`). Al enviar formulario o llamar IPC, usar `parseNumericInput()` para obtener el número entero. Mensajes de error (campo vacío, monto inválido, etc.) se muestran con lógica React/JS, no con validación nativa del browser salvo `required` si aplica.
- **Parseo al enviar:** siempre `parseNumericInput()` de `src/lib/numericInput.ts` antes de IPC o reglas de negocio. Nunca `parseFloat()` sobre el string formateado (los puntos rompen el parseo).

## UI — texto largo y truncate

Todo texto **variable de usuario** (nombres, notas, categorías, etiquetas dinámicas) que se muestre en filas flex, tarjetas, modales o listas debe contemplar overflow desde el diseño. **No confiar en que el contenido será corto.**

- **Truncate (elipsis `…`):** cuando el texto no entra en el espacio disponible, se corta con puntos suspensivos al final. En Tailwind: clase `truncate` (`overflow-hidden text-ellipsis whitespace-nowrap`). Es el comportamiento estándar del proyecto para texto en línea.
- **Tooltip con texto completo:** si el texto puede truncarse, agregar `title={textoCompleto}` en el elemento truncado para que el usuario vea el valor entero al pasar el mouse.
- **Filas flex con texto + botón/acción:** patrón obligatorio:
  - Contenedor: `flex items-center gap-2 min-w-0`
  - Texto: `min-w-0 flex-1 truncate` (+ `title` si aplica)
  - Botón/acción: `shrink-0` para que nunca se empuje fuera del layout
- **Contenedores flex anidados:** cualquier hijo que deba encogerse necesita `min-w-0` en la cadena de padres flex; sin eso, `truncate` no surte efecto.
- **Inputs de texto libre:** limitar con `maxLength` alineado al schema zod/IPC del backend (ej. nombres de cliente: 100). No depender solo del truncate visual — el input no debe aceptar más de lo que el backend guarda.
- **Utilidad programática:** `truncate()` en `src/lib/format.ts` solo cuando haga falta acortar texto antes de renderizar (ej. logs, previews fijos). Para UI en pantalla, preferir siempre `truncate` CSS + `title`.

Casos típicos donde aplica sin excepción: nombres de clientes en modales de fiado, resultados de búsqueda, filas de listas con acciones a la derecha, subtítulos en headers de tarjetas, labels en tablas estrechas.

## Pantallas de consulta — una pregunta cada una

Cada pantalla responde una sola pregunta. Lo que no responde esa pregunta vive en otra.

- **Mercadería recibida:** ¿qué entró y cuánto costó? Pagado es solo lo pagado de la mercadería de esa visita. Pagado + quedó debiendo = mercadería recibida. Un pago de deuda anterior no se muestra acá: va en Proveedores y en el Historial de turnos.
- **Proveedores:** ¿cuánto le debemos a un proveedor y por qué? La cuenta corriente lista todos los movimientos en orden, con el saldo.
- **Historial de turnos:** ¿qué entró y salió de la caja en un turno?
- **Resumen:** totales de la semana, con links a esas pantallas.

Cuando la cajera abre una pantalla de consulta desde el POS, el filtro de local arranca en el local de su turno. Puede cambiar a otro local o a Todos. El admin, desde el Admin Hub, abre en Todos.

Fiados y Pedidos de la cajera no tienen ese selector: el proceso principal ya los limita al local de la sesión. Entre locales lista la semana entera (cada movimiento une dos locales) y el alta arranca con el local de la sesión como origen. Resumen es solo del hub y abre en Todos.

## Fechas

Las fechas que elige una persona (vencimiento, filtro desde/hasta, día de un movimiento) se interpretan en hora de Argentina (`America/Argentina/Buenos_Aires`), nunca por UTC. Un día termina a las 23:59 de Argentina. Medianoche UTC no es el cambio de día. Lo ya guardado como `YYYY-MM-DDT00:00:00.000Z` se lee por la fecha de adelante: era el día elegido, no un instante.

## UI — ancho en escritorio

En una ventana de **1280 px o más** no hay scroll horizontal. El contenido usa el ancho disponible hasta unos **1600 px** (`max-w-[1600px]`, centrado). No recortar una tabla con un `max-w` angosto ni forzarla con `min-w-max` y `overflow-x-auto`: los nombres se truncan (`truncate` + `title`) y las columnas de dinero tienen el ancho de su título. El historial de turnos ya ocupa la ventana (lista a la izquierda, detalle a la derecha) y no lleva ese tope.

---

## Arquitectura — estructura del monorepo (desde jul 2026)

El repo es un **monorepo pnpm** (`pnpm-workspace.yaml`):
- `apps/desktop` — app Electron (proceso main + renderer React). Nunca se ejecuta código de red ni Firebase en el renderer.
- `apps/mobile` — app React empaquetada como **nativa instalable con Capacitor** (`.apk` en Android; proyecto iOS preparado). Los assets web se empaquetan dentro del instalador (`webDir: 'dist'`), por lo que la app siempre abre offline, incluso recién instalada. El proyecto nativo Android vive en `apps/mobile/android/`. **Excepción legítima:** esta app accede a Firebase/Firestore directamente desde su WebView porque es un cliente web, no un proceso Electron. No rompe la regla "Firebase solo en main" porque esa regla aplica al desktop Electron. El acceso offline se resuelve con **sesión persistente de Firebase Auth** (login una sola vez con internet), no con PIN.
- **Deploy PWA para testeo en celu:** el checklist y el admin en el teléfono usan Firebase Hosting (`pnpm mobile:deploy`). Si el agente cambia `apps/mobile` (o algo que el celu deba re-probar), **hace el deploy él**, no espera a que el desarrollador lo recuerde. El **APK** no se actualiza con ese deploy: lleva el `dist` del instalador; hace falta un APK nuevo.
- `packages/shared` — código TypeScript puro sin dependencias de runtime: `kretzBarcode.ts`, `homeRoster.ts`, `catalogSearch.ts`. Vite (desktop renderer y mobile) consume el **source TS**. El proceso **main de Electron es CommonJS** (`tsc` → `dist-electron/`): no puede `require()` un archivo con `export`. Por eso `build:main` de desktop primero emite CJS en `packages/shared/dist-cjs/` (`tsconfig.cjs.json`) y el `exports.require` de shared apunta ahí. Nunca importar `@carniceria/shared` en `electron/` sin ese build CJS.

Los scripts raíz (`pnpm dev`, `pnpm test`, etc.) delegan a los paquetes mediante `pnpm --filter`.

## Arquitectura — separación de capas (desktop)

- Todo acceso a hardware soportado por la app (balanza KRETZ) y a servicios externos (Firebase) ocurre **exclusivamente en el proceso main** de Electron. Nunca en el renderer.
- La app **no interactúa con la caja registradora** bajo ningún aspecto. Las cajeras la operan manualmente por fuera del sistema.
- El renderer (React) **nunca** abre sockets, hace fetch, ni accede a Firebase directamente.
- La comunicación entre main y renderer ocurre **únicamente mediante IPC tipado** a través del preload (`window.hw`).
- El relay de escaneo móvil llega al renderer a través del canal `RELAY_SCAN` (IPC push main → renderer), usando el mismo `handleGlobalScan` que el lector USB.
- Si el agente se encuentra escribiendo código de red o hardware en el renderer desktop, debe detenerse, reorganizar la arquitectura y avisar al desarrollador antes de continuar.

## Autenticación

- **Cajeras y admins se autentican con Firebase Auth (email + contraseña).** No hay un sistema de login paralelo por rol: ambos flujos son simétricos (`signInWithRole` en `apps/desktop/electron/licensing/session.ts`).
- El rol (`cashier` | `admin`) y los locales autorizados (`authorizedStores`) de cada cuenta viven en Firestore, en `licenses/{licenseKey}/users/{uid}`. Nunca en SQLite.
- La tabla SQLite `users` es solo un **caché local de perfil** (nombre, local, activo) para que los FK de `shifts`, `sales`, `product_prices`, etc. resuelvan sin depender de internet. No contiene contraseñas ni username. `id` = `firebaseUid`.
- El perfil local se **upsertea automáticamente** en el primer login exitoso de una cajera en cualquier PC — esto es lo que permite que la misma cajera opere en distintos locales sin que el desarrollador tenga que precargar nada en cada PC.
- La app móvil usa **las mismas credenciales Firebase Auth** y lee el mismo perfil Firestore. El login es en `apps/mobile/src/lib/auth.ts`. La sesión queda persistida en el dispositivo (`initializeAuth` con `indexedDBLocalPersistence`), así que tras el primer login con internet la cajera opera offline sin volver a ingresar credenciales ni PIN. `restoreSession()` rehidrata al usuario al abrir la app.
- No hay control de concurrencia entre dispositivos: la misma cajera puede estar logueada en la PC y en su celular al mismo tiempo. Firebase Auth es la única fuente de identidad.
- Alta de cuentas nuevas: mientras no exista un panel de administración (Fase 4) o una Cloud Function dedicada, la creación de una cuenta de cajera/admin (Firebase Auth + documento de perfil en Firestore) es **manual, desde la consola de Firebase**. Deuda técnica señalada, no silenciada.
- Los datos operativos (turnos, ventas, stock) son 100% locales en SQLite y no dependen de Firebase — solo el acto de login lo requiere. En el **celular** el acceso offline se logra con la sesión persistente de Firebase Auth: la cajera debe haberse logueado al menos una vez con internet en ese dispositivo (configuración inicial), y de ahí en más la app abre y opera offline sin credenciales.
- **Login offline en PC — Opción E (hecho 2026-09-15):** `signInWithEmailAndPassword` requiere red; si la PC arranca sin internet, la cajera no puede iniciar sesión. Caché de credenciales hasheadas en `safeStorage`:
 - Al login exitoso con Firebase, el proceso main guarda por usuario: `{ userId, name, role, email, hash: scrypt(password), storedAt, expiresAt: +30 días }`.
 - En ausencia de internet, la pantalla de login es idéntica (sin bypass). El main intenta Firebase → falla por red → busca hash local para ese email → compara con `crypto.scrypt` (Node.js nativo, sin dependencias nuevas).
 - Si el hash coincide: sesión válida con banner "Sin conexión — sesión guardada localmente".
 - Si no coincide o no hay hash: "Credenciales incorrectas o sin conexión." — sin información extra.
 - Cuando vuelve internet: re-verificación silenciosa; si la cuenta fue deshabilitada en Firebase se cierra la sesión.
 - Limitación aceptada: primera vez en una PC nueva siempre requiere internet (no hay hash previo).
 - El hash en `safeStorage` expira a los 30 días para forzar re-auth periódica con internet.

**Excepción explícita al principio "datos operativos 100% locales" — Proveedores (Fase S1, jul 2026):**
Los **proveedores** y sus **eventos de deuda** son la primera categoría de datos operativos que se sincronizan con Firestore. Esto se debe a que:
  1. Los proveedores suelen visitar ambos locales; su identidad debe ser compartida para evitar duplicados.
  2. El admin necesita ver la deuda combinada cross-local desde cualquier dispositivo.
Mecanismo: **outbox pattern** con columna `syncedAt`. Las PCs escriben en SQLite con `syncedAt=null`, un worker en background pushea a `licenses/{key}/providers/{id}` y `licenses/{key}/providerDebtEvents/{id}` marcando `syncedAt` al confirmar. Un listener `onSnapshot` mantiene el cache local de proveedores actualizado (para autocomplete global).
**La tabla `providers` en SQLite es un cache local** sincronizable; Firestore es la fuente de verdad compartida. La deuda del propio local sigue calculándose 100% localmente (sin depender de conexión); solo la vista combinada admin requiere Firestore.
Esto no viola la regla "Firebase solo en main" — toda la sincronización ocurre en el proceso main de Electron.

**Firestore — lecturas (Spark, acordado 2026-08-24):**
- Una **lectura** = un **documento** que vuelve. No es “abrir una colección = 1”. `getDocs` de N docs = N lecturas.
- Colecciones **chicas y estables** (locales, empleados, clientes especiales, fichas de proveedores, catálogo): `getDocs` al entrar o `onSnapshot` en PC está bien. El **catálogo** es 1 documento por local (`catalog/{storeId}` con el array `products` adentro), no 1 doc por producto.
- Colecciones que **crecen todos los días** (`sales`, `providerDebtEvents`, `customerDebtEvents`, `expenses`, `shifts` a largo plazo): **prohibido** bajar la colección entera (`getDocs` sin `where`/`limit`, o `onSnapshot` de toda la colección) en código nuevo. Pedir por turno, fecha, estado activo o página. Detalle: `PLAN.md` DT-07/DT-08 y **`docs/FIRESTORE_DT07_DT08.md`** (código 2026-09-04). Saldos de deuda: checkpoint + cola (`createdAtServer` > `checkpointAt`), no el ledger entero. El celu **no** corre `advanceDebtCheckpoint`.
- Los usuarios de la app **no** reciben cupos ni “no uses esto más de X veces”. Si una pantalla puede agotar las 50.000 lecturas/día de Spark con uso normal, el bug es de la consulta, no de la persona. Objetivo de DT-08: que **un humano** (admin, cajera, carnicero, o todos a la vez) no pueda agotar el cupo a propósito a base de clics; un script automático no es el threat model y Spark no nos deja rate-limitar el servidor.

## IPC y validación

- Todo handler IPC en el proceso main **valida el payload recibido con zod** antes de procesarlo.
- Si el payload no coincide con el schema esperado, el handler lanza un error controlado y lo registra con `electron-log`.
- No hay `any` en TypeScript en ningún módulo. Si se necesita un tipo temporal, usar `unknown` y comentar el motivo.
- Todo handler IPC nuevo nace con su archivo de tests en `electron/ipc/__tests__/<handler>.test.ts` que cubre: payload válido, payload malformado (zod debe rechazar), y al menos un caso de error de negocio.

## Base de datos

- SQLite es la única fuente de verdad local. Drizzle ORM para todas las operaciones.
- Toda escritura que afecta más de una tabla va dentro de una **transacción atómica** de `better-sqlite3`. Si una transacción falla, no queda nada escrito a medias.
- Las deudas se gestionan con el **modelo de ledger** (`debt_events`). Cada cambio de estado es un evento nuevo. Nunca se sobreescribe un saldo.
- Toda tabla nueva requiere su migración generada con Drizzle Kit en la carpeta `drizzle/` antes de ser usada.
- **Timestamp del journal obligatorio:** al agregar una entrada nueva en `drizzle/meta/_journal.json`, el campo `when` debe ser **mayor** que el `when` de la migración anterior. Usar siempre `Date.now()` en el momento de escribir. Si el `when` queda menor que el de la migración previa, Drizzle no la aplica y la app falla en runtime con "no such column".
- Los tests de DB usan siempre la instancia `:memory:` de `electron/db/__tests__/helpers/inMemoryDb.ts`.

## Entornos de ejecución

Solo existen dos entornos. No hay un tercer modo intermedio.

- **`APP_ENV=dev`** (modo de pruebas):
  - Base de datos separada (`userData/dev/app.sqlite`).
  - Hardware: driver real si `KRETZ_PORT` está definido o si `KRETZ_AUTOPROBE=1`; mock en caso contrario.
  - Firebase desactivado. Sin verificación de licencia. Sin activación.
  - Banner amarillo visible en la UI: "MODO PRUEBAS".
  - Botón "Saltar login" disponible en la pantalla de login.
  - Script: `pnpm dev` (mock) o `pnpm dev:hw` (hardware real: puerto guardado, o detección del COM que responde).
- **`APP_ENV=production`** (modo real):
  - Base de datos en `userData/app.sqlite`.
  - Hardware real (driver serie KRETZ desde `safeStorage`).
  - Firebase activo, licencia verificada, login de cajeras y admins contra Firebase Auth (ver sección "Autenticación").
  - Sin banner. Sin botón de bypass.
  - Script: `pnpm build:prod`.

Los datos de dev **nunca se mezclan** con los de producción bajo ninguna circunstancia.
El `afterPack` de electron-builder verifica que ningún artefacto de dev ni token de Cloudflare Tunnel quede incluido en el build de producción. Si encuentra alguno, el build falla.

## Seguridad

- **Cero secretos en texto plano.** Tokens y credenciales sensibles van en `safeStorage` (Electron). Nunca en archivos de texto ni en el repo.
- Ningún secret, API key ni credencial se hardcodea en el código fuente. Todo va en variables de entorno inyectadas en tiempo de build.
- Las variables de entorno de producción nunca se incluyen en el repositorio (`.env*` está en `.gitignore`).
- El build de producción no contiene tokens de Cloudflare Tunnel. El Cloudflare Tunnel es exclusivamente una herramienta de desarrollo del desarrollador, no una feature de la app.

## Agnóstico al cliente

- Ningún nombre de cliente (`Arimark` u otro), logo, color de marca ni configuración visual se hardcodea en el código fuente.
- Todo valor específico del cliente viene de `config/business.json` (cargado y validado con zod al iniciar la app).
- Si el agente necesita un nombre de negocio para un ejemplo o un placeholder, usa `"Nombre del negocio"` o similar. Nunca `"Arimark"` dentro del código.

## Testing — regla de cierre de To-Do

**Ningún To-Do pasa a `completed` sin cumplir los siguientes pasos en orden:**

1. Ejecutar `pnpm run test` y esperar que la suite reporte **100% verde**.
2. Si algún test falla, corregirlo antes de continuar. No se cierra el To-Do con tests rotos.
3. Verificar cobertura mínima del 80% en líneas para los módulos de IPC, DB y reglas de negocio (`pnpm run test:coverage`).
4. Hacer commit con el formato acordado (ver sección Commits).

Esta regla no tiene excepciones. Si el agente propone cerrar un To-Do sin ejecutar los tests, el desarrollador debe rechazarlo.

## Commits

**Formato obligatorio:**
```
tipo(alcance): descripción corta en minúsculas
```

Tipos válidos:
- `feat` — funcionalidad nueva
- `fix` — corrección de bug
- `test` — agregar o corregir tests
- `chore` — configuración, infraestructura, dependencias
- `refactor` — restructuración sin cambio de comportamiento
- `docs` — documentación

Ejemplos correctos:
```
feat(fase0): implementar verificación de licencia en Firebase
fix(ipc): corregir validación zod en handler de ventas
test(db): agregar tests de transacciones de deuda
chore(bootstrap): configurar pnpm y electron-builder
```

**Reglas de commit:**
- Hacer commit **antes de cerrar cada To-Do**, después de que los tests estén en verde.
- Hacer commit **antes de cualquier migración de DB** (preservar el estado anterior).
- Al cerrar cada fase completa, crear un tag de git:
  ```
  git tag -a faseN-completa -m "Fase N cerrada: descripción breve"
  ```
- Nunca hacer un commit con tests rotos.
- Nunca hacer un commit que incluya archivos `.env`, `*.sqlite` de producción, o credenciales.

**Instalador de producción:**
- Cada instalador implica subir la rama a GitHub en el mismo paso (`git push origin`, sin `--force`). No se entrega un `.exe` cuyo commit no esté en origin.
- Cuando una versión queda instalada y probada en el local, se avanza `main` hasta ese commit. El agente no lo hace por su cuenta: espera que el desarrollador confirme que esa versión quedó instalada y probada.

**Push a GitHub al cierre de fase:**
Al cerrar cada fase (commit + tag listos), el agente **no hace push automáticamente**. El desarrollador realizará un testeo manual para comprobar que todas las funcionalidades nuevas agregadas funcionen según lo esperado. Si todo sale bien, el desarrollador dará el permiso explícito para que el agente ejecute `git push origin` y `git push origin --tags` (siempre que exista remoto configurado).

**Checkpoint — guardado y push bajo demanda:**
Si el desarrollador escribe la palabra **checkpoint** en cualquier forma (por ejemplo: "haz un checkpoint", "checkpoint", "Checkpoint"), el agente interpreta que se está pidiendo: hacer commit de todo lo pendiente (si hay cambios), y pushear a GitHub el estado actual (`git push origin` + `git push origin --tags`).
Si el contexto del mensaje es ambiguo y no queda claro si "checkpoint" se refiere a guardar/subir a GitHub o a otra cosa, el agente **debe consultar** antes de actuar.

## Hardware — mocks

- Los mocks de hardware (`__mocks__/kretzDriver.ts`) **nunca se incluyen en el bundle de producción**. El `afterPack` lo verifica.
- En `APP_ENV=dev` sin `KRETZ_PORT` y sin `KRETZ_AUTOPROBE`, la app usa automáticamente el mock KRETZ.
- **Detección automática de puerto:** DevTools → Hardware → "Detectar balanza automáticamente" sondea todos los COM con R30 (`0002`), conecta en caliente y persiste el puerto en `safeStorage`. Si el COM configurado (`KRETZ_PORT` o el secreto) no abre o no responde al enlace, el arranque hace ese sondeo solo, guarda el COM que contesta y no se queda clavado en un COM muerto (por ejemplo COM8 después de un disco nuevo). `pnpm dev:hw` activa `KRETZ_AUTOPROBE=1` y no hardcodea COM8: si la balanza está en COM8 y responde, la encuentra igual. `pnpm dev` sin puerto sigue en mock.
- En tests, los mocks se importan directamente.
- Los modos de fallo inyectables (`timeout`, `garbage`, `disconnect`, `malformed_response`) deben estar implementados y testeados antes de cerrar la Fase 1.

## Tareas bloqueantes — no implementar hasta tener datos

- **Modo de emergencia con escaneo de tickets de balanza:** no implementar hasta haber inspeccionado empíricamente qué datos contiene el código de barras/QR del ticket de la KRETZ RPF US30P2CAR con la configuración de código por producto activa. Esta tarea está documentada en la Fase 1 como bloqueante. Si el agente llega a ese punto sin que el desarrollador haya provisto los datos, debe detenerse y solicitar la información.
- **Fase 8 (Stock; antes se llamaba «Fase 6»):** la charla con el carnicero titular sobre el ingreso de mercadería ya se hizo (el desarrollador lo confirmó el 2026-12-03). El diseño está en `docs/STOCK_DOMINIO_FUNCIONAL.md`. No codificar lo que ese documento marca como «Decisiones pendientes» ni lo marcado «Propuesta» sin que el desarrollador lo apruebe. Antes de crear tablas o pantallas, leer su sección «Lo que ya existe en la app».

---

## Cursor Cloud specific instructions

El modo de desarrollo de escritorio no necesita secretos ni `business.json`.

- Instalar con `pnpm install --frozen-lockfile` en la raíz. El `postinstall` de desktop recompila `better-sqlite3` y `serialport` contra Electron (ABI 133), no contra el Node del PATH (ABI 127). Hace falta toolchain nativo (python3, build-essential), ya presente en la imagen. Los tests de DB usan sql.js y no cargan ese binario. Para usar `better-sqlite3` fuera de la ventana: `ELECTRON_RUN_AS_NODE=1 pnpm exec electron` desde `apps/desktop`.
- Verificación principal: `pnpm test` (shared, mobile y desktop). No usa Firebase.
- App de escritorio: `pnpm dev` desde la raíz (`APP_ENV=dev`, balanza mock, banner "MODO PRUEBAS", botón "Saltar login"). Abre una ventana Electron en el escritorio del agente. `DISPLAY` del escritorio ya está definido.
- Catálogo de prueba: `pnpm seed:dev`. En Linux, ese script escribe en `~/AppData/Roaming/@carniceria/desktop/dev/app.sqlite`, pero Electron lee `~/.config/@carniceria/desktop/dev/app.sqlite`. Para ver los productos sembrados en la ventana, copiar el sqlite a la ruta de Electron antes de abrir la app (con la app cerrada).
- La app móvil (`pnpm mobile:dev`) inicializa Firebase al cargar y necesita `apps/mobile/.env` (gitignored, ver `apps/mobile/.env.example`). El flujo de caja de escritorio en modo pruebas no lo usa.
- `pnpm typecheck` y `pnpm lint` fallan hoy por deuda del repo, no por el entorno: `CustomerPricesModal.tsx` llama métodos que no están en `HwApi`, y `apps/desktop/eslint.config.js` importa `@eslint/js` sin declararlo como dependencia (pnpm no lo eleva).

## Checklist de cierre de fase

Al terminar cada fase, antes de crear el tag de git, verificar:

- [ ] `pnpm run test` reporta suite 100% verde.
- [ ] Cobertura ≥ 80% en módulos de IPC, DB y reglas de negocio.
- [ ] Todas las migraciones de DB de la fase están en `drizzle/` y probadas con `migrations.test.ts`.
- [ ] El checklist de seguridad del prompt fue revisado ítem por ítem.
- [ ] El build de producción fue compilado y el `afterPack` no reportó errores.
- [ ] No hay `any` introducido en esta fase sin justificación documentada.
- [ ] No hay secrets en el código ni en archivos trackeados por git.
- [ ] Commit de cierre realizado con el formato acordado.
- [ ] Tag de fase creado: `git tag -a faseN-completa -m "..."`.
