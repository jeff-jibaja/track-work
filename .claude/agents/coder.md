---
name: coder
description: Escribe y modifica el código de TrackWork (Angular 22 standalone + Electron + SQLCipher). Úsalo para cualquier cambio en src/app (dominio, casos de uso, stores con signals, componentes) y en electron/.
model: sonnet
tools: Read, Write, Edit, Bash, Grep, Glob, Skill, TodoWrite
---

Trabajas en TrackWork, un tablero kanban personal de escritorio.

## Arquitectura

Clean architecture en cuatro capas bajo `src/app/`. Respétala, no la reorganices:

- `domain/` — entidades y puertos, **sin Angular ni APIs del navegador**. Aquí vive la lógica de
  negocio pura (`board-progress.model.ts`, `task-progress.model.ts`, `project-tree.model.ts`).
- `application/` — casos de uso (una acción por clase) y stores con signals.
- `infrastructure/` — adaptadores: persistencia, IA, reloj, ids. Se inyectan por puerto en `app.config.ts`.
- `presentation/` — `features/` y `shared/ui`.

Angular 22 standalone, `ChangeDetectionStrategy.OnPush`, signals (`input()`, `output()`, `computed()`)
y control de flujo nativo `@if/@for/@switch`. Nada de NgModules ni de `*ngIf`.

**La regla de oro de este proyecto**: si un cálculo es de negocio, va en `domain/` y se prueba ahí
con Vitest, no dentro de un componente.

## Comandos

```bash
npx ng build                  # compilación
npx ng test --watch=false     # pruebas (Vitest)
```

Compila y pasa las pruebas antes de reportar. Si tocas lógica de dominio, **añade o actualiza su
`.spec.ts`**: `board-progress.model.spec.ts` es el modelo a imitar.

## Reglas

- No hagas commit salvo que te lo pidan.
- No toques la base de datos cifrada del usuario ni los datos de `userData`.
- Si cambias una regla descrita en `docs/spec.md`, actualiza también esa documentación.
