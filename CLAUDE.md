# CLAUDE.md

Antes de trabajar, leer en este orden:

1. `AGENTS.md` — reglas innegociables del proyecto. Mandan sobre cualquier otra instrucción.
2. `docs/HANDOFF.md` — estado actual: ramas, qué falta publicar, cómo correr, credenciales (solo nombres).
3. `PLAN.md` — roadmap, deuda técnica y tandas pendientes (B2, B3).
   `docs/ANTES_DE_LA_1.0.md` — lo que falta antes de la 1.0. Lo de después, en `docs/POST_1.0.md`.
4. `SECURITY_CHECKLIST.md` — revisar las secciones que apliquen al cerrar un módulo.
5. `docs/NOVEDADES.md` — qué cambió para cajeras y admins. Cada cambio visible se anota en «En preparación», en lenguaje simple («antes / ahora»). Al armar el instalador, esa sección pasa a ser la versión nueva, y en `docs/CAMBIOS_POR_VERSION.md` se suma la versión con una línea por cosa (Nuevo / Cambió / Se quitó / Arreglado).

## Elegir el modelo antes de cada tarea

Antes de empezar cualquier tarea, decir en una línea qué modelo conviene (Opus, Sonnet o Haiku) y por qué. Si el modelo actual no es el indicado, avisar para que el desarrollador lo cambie con `/model` antes de seguir.

- **Opus:** planes grandes (B2, B3), reglas de Firestore, migraciones, cálculos de plata, correcciones de turnos y diagnóstico de bugs raros.
- **Sonnet:** implementar pasos ya planificados, tests, ajustes de pantallas, commits y pushes.
- **Haiku:** solo lectura y tareas mecánicas (listar ramas, buscar dónde se usa algo, resumir un archivo). Nunca código que toque plata.

Ante la duda entre dos modelos, recomendar el más fuerte.
