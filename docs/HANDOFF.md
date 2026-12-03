# Handoff — 2026-11-29

Para seguir en Claude Code. No publica reglas ni arma instalador.

## Estado al 2026-12-01 (manda sobre lo de abajo)

- Versión **0.7.2** (entrega parcial durante el turno; nombre del negocio desde `business_name` de `config/business.json`). Instalador: `apps/desktop/release/Arimark App Setup 0.7.2.exe`. No se llama 1.0 todavía, por decisión del desarrollador.
- Reglas: el deploy del 2026-12-01 dijo que la nube ya tenía las de `firebase/firestore.rules` (incluye `shiftRevisions` y `providerAccountTotal`). `firebase/firestore.rules.backup-2026-12-01` son las de la 0.6.20, por si hay que volver a esa versión.
- Para correr `pnpm test:rules` en esta PC, Java necesita `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=<una carpeta temporal corta>`; sin eso el emulador se cae al arrancar.
- `main` sigue sin moverse hasta que el desarrollador confirme la 0.7 instalada y probada.

## Ramas

- Rama de trabajo: `rediseno-informacion`. Remoto: `origin` → `https://github.com/TomasFH/arimark-app.git`.
- `origin/rediseno-informacion` está en `1a1f86e`. Todo lo posterior es local hasta el push de este archivo. En orden, desde `1a1f86e`:
  - `237799c` fix(fiado): leer el vencimiento como día de argentina
  - `2e0c245` fix(fiado): la fecha del cliente sale de lo que sigue impago
  - `a076cb8` fix(historial): el hasta llega hasta las 23:59 de argentina
  - `0456f70` docs(agents): las fechas se leen en hora de argentina
  - `437f4a1` chore(test): dejar la suite verde en node 26
  - `12bd81c` fix(fiado): devolver la deuda al anular un fiado sin pagos
  - `53d1ba1` fix(fiado): explicar a quién vuelve la deuda al anular
  - `7b817cc` fix(fiado): anular la seña del ticket y devolver solo lo pendiente
  - `766732b` fix(fiado): avisar el cobro posterior antes de confirmar
  - `e96a05f` docs(post): el celu copia dueDate y lo manda en null
  - `81ff9ca` feat(caja): el sobre aparte no entra en el cajón
  - `fe010ff` fix(caja): el cálculo del sobre declara el total
  - `46bd0dc` fix(caja): el cierre guarda lo que quedó en la caja
  - `45f06a7` fix(reglas): nadie pisa la plata de una ficha sellada
  - `d4b7db3` docs(plan): anotar la tanda b3 y postergar el caché del historial
  - `3d62002` chore(reglas): guardar las reglas de la 0.6.19
  - `22768e3` docs(plan): el quedó en la caja se muestra dos veces
  - más el commit de este archivo
- `main` y `origin/main` están en `1a1f86e`. `apps/desktop/package.json` dice `0.6.19`. No adelantar `main`: se mueve cuando el desarrollador confirma que esa versión quedó instalada y probada.
- Camarones tiene instalada la **0.6.19**. La versión instalada en San Martín no está anotada en el repo.
- PowerShell: no usar `&&`. Git en esta carpeta: `git -c safe.directory=E:/Users/Tomas/Desktop/Proyectos/Arimark/carniceria-app`. Nunca `git config`. Nunca `--force`.

## B1

Hecho y probado en `pnpm.cmd dev:prod`. Falta publicar reglas y, después de eso, la 0.6.20.

Incluye: fechas de Argentina, anulación de fiado (la seña del mismo ticket no bloquea; un cobro posterior sí, y el aviso sale antes de confirmar), sobre aparte (no entra en el cajón; migración `0065_sobre_aparte`), el cierre propio guarda `cashLeft` y `deliveredAmount`, y la ficha sellada no se pisa (ni el admin; `sobreAparteTotal` entra en `fichaMoneyKeys`). `cashLeft` y `deliveredAmount` quedan fuera de esa lista.

Publicar, solo cuando el desarrollador avise (entre turnos, con el login de Firebase renovado):

```powershell
pnpm exec firebase deploy --only firestore:rules
```

Desde la raíz. Publica `firebase/firestore.rules`. No usa `pnpm mobile:deploy` (ese también publica el celu).

Respaldo de las reglas que están en producción: `firebase/firestore.rules.backup-2026-11-29`, copiado de `1a1f86e`. El archivo `firebase/firestore.rules.backup-2026-11-19` es un juego viejo: no sirve para volver atrás. Para volver: copiar el respaldo del 29 sobre `firebase/firestore.rules` y correr el mismo deploy.

Después de publicar: subir `apps/desktop/package.json` a `0.6.20`, pushear `rediseno-informacion` (sin `--force`) y generar el instalador con `pnpm build:prod`. Respecto de la 0.6.19, la migración nueva es `apps/desktop/drizzle/0065_sobre_aparte.sql` (journal idx 65). La `0064` ya está en `main`.

## B2, B3, Systel, pendientes

No están codeados. Están escritos en `PLAN.md`:

- B2: fiados de los dos locales, motivo al cancelar una deuda, PC de cada alta/cobro/cancelación, corregir o anular una visita solo con el turno abierto, «No se vende» recuerda nombre, precio y forma por proveedor. El celu queda afuera. Una sola publicación de reglas al final de B2, no ahora.
- B3 (anotado 2026-11-29): corregir un turno cerrado (venta, gasto, cierre) con motivo, quién y cuándo, colección `shiftRevisions`, sin reescribir la plata sellada; «a cuenta de proveedor»; índice `employeeVales` por `storeId` + `createdAt`.
- Pulir después, sin hacerlo en la publicación: en el historial de un turno cerrado, «Quedó en la caja» sale dos veces (línea de Caja y junto a «Corregir cierre»).
- El caché de la lista del historial queda fuera de las tandas B.
- **Deuda (anotada 2026-12-03): anular o corregir el importe de un ingreso.** Caso real: una clienta iba a dejar ~$570.000 por «Efectivo por digital», solo se le pudo transferir $100.000 y la cajera ya lo había confirmado por el total. No hay cómo corregirlo. Con el turno cerrado tampoco se puede cambiar el importe: solo anularlo entero, y no se puede volver a cargar un ingreso en un turno cerrado («Agregar gasto olvidado» crea solo gastos, `kind: 'expense'`). Hace falta **corregir el importe** (con motivo, quién y cuándo; queda lo de antes tachado), con el turno abierto y también en un turno cerrado. Lo de abajo sigue valiendo:
- **Anular un ingreso con el turno abierto.** Hoy no se puede anular un ingreso de efectivo, ni el «Efectivo por digital» (sobre aparte), mientras el turno sigue abierto. La lista de Gastos del turno no muestra ingresos (`GET_SHIFT_EXPENSES` filtra `kind !== 'inject'`) y no hay otro botón. Solo se puede con el turno cerrado: Historial → turno → pestaña «Ingresos» o «Efectivo por digital» → «Anular ingreso» (con motivo; esta semana y la anterior). Falta:
  - una lista de ingresos del turno abierto (o sumarlos a la de Gastos), con «Anular» y motivo, igual que la entrega parcial;
  - que, al anular, baje la caja o el sobre en vivo y se re-suba el turno;
  - verificar que anular un `sobre_aparte` en un turno cerrado actualice `sobreAparteTotal` sellado. No se probó.

`docs/POST_1.0.md` es lo de después del corte. Ahí está que el celu copia `dueDate` y lo manda en `null`, y que un motivo de ingreso desconocido (incluido `sobre_aparte`) lo trata como aporte.

Systel no es esta rama. Está en `cursor/systel-cuora-max-ca23` (`4acd622`, ya en origin): `docs(systel): achicar el alcance a plu y tickets`.

## Cómo correr

Desde la raíz, con pnpm. En PowerShell, `pnpm.cmd`.

- Suite: `pnpm test`. En esta PC el shell es Node v26.13.1 y la suite quedó verde ahí (`437f4a1`). Los tests de DB usan sql.js en memoria. `better-sqlite3` está compilado para Electron (Node 22). No recompilarlo para el Node del shell.
- Reglas, solo emulador, no publica: `pnpm test:rules`. Pide Java 21. En esta PC hay OpenJDK 21.0.13.
- Probar contra la base real: `pnpm.cmd dev:prod`. `APP_ENV=production`. La base es `%APPDATA%\@carniceria\desktop\app.sqlite`. La de pruebas es `%APPDATA%\@carniceria\desktop\dev\app.sqlite`. No escribir la base real desde un script.

## Credenciales

Solo nombres y rutas. Los valores no van en este archivo ni en git.

Ignorados por `.gitignore` (`.env`, `.env.*` salvo `!.env.example`, y `apps/desktop/config/business.json`):

- `.env.production` en la raíz.
- `apps/desktop/.env.production`. Es el que empaqueta el instalador (`extraResources` de `apps/desktop/electron-builder.config.cjs`). Lo lee el proceso main en producción (`apps/desktop/electron/bootEnv.ts`).
- `apps/mobile/.env`.
- `apps/desktop/config/business.json`.

Esos `.env.production` y el `.env` del celu llevan: `APP_ENV`, `VITE_APP_ENV`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`. El celu además: `VITE_LICENSE_KEY`.

Plantillas versionadas, sin secretos: `.env.example`, `apps/desktop/.env.example`, `apps/mobile/.env.example`. También nombran, comentadas, `KRETZ_MOCK_MODE`, `KRETZ_MOCK_INTERVAL_MS`, `KRETZ_MOCK_DISCONNECT_AFTER`, `FISCAL_MOCK_MODE`.

Otras variables de entorno, no son secretos: `KRETZ_PORT`, `KRETZ_AUTOPROBE`, `NODE_ENV`, `CSC_IDENTITY_AUTO_DISCOVERY`.

`.firebaserc` y `firebase.json` sí están en git. No copian claves.

Secretos de la app instalada, cifrados con safeStorage, en `%APPDATA%\@carniceria\desktop\.secrets\`. Claves: `last-license-verified-at`, `firebase-anon-uid`, `admin-session-token`, `offline-credentials`, `kretz-port`. No están en el repo.

## Qué hay que iniciar, sin anotar las claves

En esta misma PC no hay que reescribir los `.env` ni `business.json`: ya están en el disco y git no los trae. Firestore no pide una contraseña propia. El emulador de reglas, pnpm, Java y Node tampoco. No hay certificado de firma (`CSC_IDENTITY_AUTO_DISCOVERY=false`).

Sí puede pedir una sesión:

- **Google del proyecto Firebase**, en el navegador. Hace falta para publicar reglas: `pnpm exec firebase login` y después `pnpm exec firebase deploy --only firestore:rules`. Es el mismo aviso de renovar el login, entre turnos. No hace falta para `pnpm test`, `pnpm test:rules` ni `pnpm.cmd dev:prod`.
- **GitHub del repo** `TomasFH/arimark-app`, si un push o un pull pregunta. En esta PC el último push ya pasó con la sesión guardada de Windows. Una PC nueva, o `gh auth login`, vuelve a pedirla.
- **Email y contraseña de la cajera o del admin** en la pantalla de la app, al probar con `pnpm.cmd dev:prod`. Son las cuentas de Firebase Auth del local, las de siempre. No están en el repo.
- **Usuario de Windows de esta PC.** Los secretos de safeStorage se abren solos con esa sesión. No hay una segunda clave. Otra cuenta de Windows no los descifra.

## Skills en esta PC

- Impeccable: `C:\Users\TheGamerShop-PC\.cursor\plugins\cache\cursor-public\impeccable\9dad388a41944a0d2b8d1fb547c8556d2ecb49e7\skills\impeccable`
- grill-me: no está en `.cursor`, `.claude` ni `%LOCALAPPDATA%\Claude`.
