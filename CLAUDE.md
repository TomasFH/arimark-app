# CLAUDE.md

Antes de trabajar, leer en este orden:

1. `AGENTS.md` — reglas innegociables del proyecto. Mandan sobre cualquier otra instrucción.
2. `docs/HANDOFF.md` — estado actual: ramas, qué falta publicar, cómo correr, credenciales (solo nombres).
3. `PLAN.md` — roadmap, deuda técnica y tandas pendientes (B2, B3).
   `docs/ANTES_DE_LA_1.0.md` — lo que falta antes de la 1.0. Lo de después, en `docs/POST_1.0.md`.
4. `SECURITY_CHECKLIST.md` — revisar las secciones que apliquen al cerrar un módulo.
5. `docs/NOVEDADES.md` — qué cambió para cajeras y admins. Cada cambio visible se anota en «En preparación», en lenguaje simple («antes / ahora»). Al armar el instalador, esa sección pasa a ser la versión nueva.
6. `docs/CAMBIOS_POR_VERSION.md` — lo mismo, en corto, para recordar qué se hizo en cada versión:
   - **Se actualiza con cada cambio visible** (función o diseño), en el mismo commit, en «En preparación»: Nuevo / Cambió / Se quitó / Arreglado.
   - Una línea por cosa, con las menos palabras posibles, para alguien que no sabe de programación («Ahora se puede…», «Ahora se ve…»). Nada técnico ni explicaciones largas.
   - Si algo de «En preparación» se modifica, se corrige su línea. Si se saca, se borra.
   - **Antes de armar un instalador, revisar punto por punto contra la app** (en el código o en la pantalla, no de memoria) que cada línea sea cierta y que no falte nada. Corregir lo que no coincida, avisarle al desarrollador qué se corrigió y recién ahí ponerle número y fecha. Lo mismo con `NOVEDADES.md`.

## Elegir el modelo antes de cada tarea

Antes de empezar cualquier tarea, decir en una línea qué modelo conviene (Opus, Sonnet o Haiku) y por qué. Si el modelo actual no es el indicado, avisar para que el desarrollador lo cambie con `/model` antes de seguir.

- **Opus:** planes grandes (B2, B3), reglas de Firestore, migraciones, cálculos de plata, correcciones de turnos y diagnóstico de bugs raros.
- **Sonnet:** implementar pasos ya planificados, tests, ajustes de pantallas, commits y pushes.
- **Haiku:** solo lectura y tareas mecánicas (listar ramas, buscar dónde se usa algo, resumir un archivo). Nunca código que toque plata.

Ante la duda entre dos modelos, recomendar el más fuerte.
