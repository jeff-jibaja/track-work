# TrackWork — Especificación del producto

> **Estado:** borrador vivo. Este documento describe qué estamos construyendo, qué está ya implementado y qué queda por decidir. Última actualización: 2026-11-18.
>
> **Salud del código:** `npx ng build` ✅ · `npx ng test --watch=false` ✅ 310 tests · `npm run electron:dist` ✅ (dmg/zip macOS en `release/`, app renderizada y verificada headless con `TRACKWORK_PROBE=1`). **Roadmap §6 completo: las 16 HUs (1–16) implementadas y empaquetadas.** Deuda conocida: icono de app por defecto, target Windows bloqueado por sqlcipher (solo darwin/linux), sin auto-update, sin firma de código.

---

## 1. Visión

TrackWork es un **tablero de trabajo personal (kanban) para organizar el día a día por proyectos**, donde el progreso se mide en **puntos de esfuerzo** en lugar de número de tareas, y donde cada proyecto conserva sus **notos/adjuntos** y un **historial completo de cambios**. Las subtareas se pueden desglosar a mano o **delegar en un modelo de IA** (Ollama local, OpenCode, ChatGPT o Anthropic).

**Usuarios objetivo:** un único usuario (developer / delivery) que trabaja en su navegador, sin backend. Todo el dato vive localmente en el dispositivo.

**Principios:**

1. **Local-first.** Sin cuentas, sin servidor: `localStorage` + IndexedDB. Borrar el perfil del navegador borra los datos.
2. **Progreso ponderado.** El avance diario se calcula en puntos (`done pts / total pts`), no en cantidad de tareas.
3. **Historial honesto.** Cada cambio de proyecto, tarea, subtarea o nota queda registrado en una línea de tiempo *append-only*.
4. **La IA propone, el usuario dispone.** Las sugerencias de subtareas nunca se aplican solas: se revisan y se seleccionan antes de añadirse.
5. **Inversión de dependencias.** El dominio no conoce Angular ni el navegador; la infraestructura se inyecta por *ports*.

---

## 2. Alcance funcional

### 2.1 Tablero (kanban)

| Aspecto | Definición |
|---|---|
| Columnas | Fijas: **To do**, **In progress** (columna acentuada), **Done**. No configurables (decisión actual). |
| Tareas | Título (requerido, no vacío), nota (opcional), puntos (obligatorio), columna. |
| Puntos | Opciones `1, 2, 3, 5, 8, 13` (estilo Fibonacci). Nueva tarea por defecto: **3**. |
| Edición | Inline sobre la propia tarjeta (`Escape` cancela). |
| Drag & drop | Con puntero (mouse/touch), animaciones FLIP, ghost al arrastrar. **Sin soporte de reordenar por teclado** (limitación conocida). |
| Borrado | Inmediato, sin confirmación. Al borrar una tarea se borran sus subtareas y adjuntos. |
| Progreso | `percent = donePoints / totalPoints` del proyecto activo; se muestra en el hero con número animado y barra segmentada + leyenda por columna (conteo y puntos). Los puntos de la leyenda son **puntos efectivos** (los mismos que pesan el hero, §6.1): una tarea con subtareas con puntos cuenta por su avance de subtareas, no por sus puntos propios, así `To do + In progress + Done` siempre suma el total. Cuando eso deja tareas en Done cuyas subtareas no están todas hechas, el hero muestra un aviso con el número de esas tareas en vez de dejar la cifra sin explicar. |

### 2.2 Proyectos

- Barra lateral con lista de proyectos, porcentaje de avance, nº de tareas y puntos; proyecto activo persistido (`track-work-active-project`).
- **Crear:** modal centrado. Título requerido; descripción opcional; fecha de inicio por defecto = hoy (editable); fecha de fin opcional. Validación: fin ≥ inicio.
- **Editar:** mismo modal, precargado.
- **Mover / re-parentar:** en la sidebar se puede arrastrar un proyecto sobre otro para anidarlo, o soltarlo en la zona raíz para extraerlo a proyecto independiente. Como alternativa accesible (teclado/táctil), cada fila tiene un botón **Move** que abre un modal con los destinos válidos. El dominio rechaza ciclos, destinos fuera de la ventana de fechas y mover al mismo padre; si el destino tiene tareas propias, se reutiliza el flujo de mover tareas antes de convertirlo en contenedor.
- **Borrar proyecto:** fuera de alcance en esta iteración (decisión actual).
- Al crear un proyecto pasa a ser el activo. La primera instalación siembra un proyecto demo ("Launch sprint", id `default`) con 7 tareas de ejemplo (24 pts, 29 % de avance).

### 2.3 Notas de proyecto

Cada proyecto admite notas de 4 tipos:

| Tipo | Contenido | Almacenamiento |
|---|---|---|
| `text` | Texto libre | localStorage (metadato + cuerpo) |
| `secret` | Valor sensible; **enmascarado en UI** con copiar/revelar | localStorage, **sin cifrar** |
| `image` | Archivo imagen | binario en IndexedDB, metadato en localStorage |
| `document` | Cualquier archivo | binario en IndexedDB, metadato en localStorage |

- Límite por archivo: **8 MB**.
- Título opcional (si se omite, se usa el nombre del archivo o un genérico).
- Solo creación y borrado (sin edición posterior).
- Al borrar una nota referenciada por subtareas, la referencia se elimina automáticamente de todas ellas (con registro en actividad).

### 2.4 Historial de actividad (timeline)

- *Append-only*, más reciente primero, **máximo 300 entradas** (podado desde abajo).
- Tipos: `project.created/updated`, `task.created/updated/moved/deleted`, `subtask.created/updated/moved/completed/deleted`, `note.created/deleted`.
- Cada entrada guarda: tipo, sujeto (nombre), timestamp ISO y detalles legibles `label: from → to` generados con **microdiff** entre el estado anterior y el nuevo (solo campos de negocio; los ids nunca se filtran).
- Visible por proyecto en el modal "Notes & history" (pestaña Activity).

### 2.5 Subtareas

Una tarea se puede desglosar en subtareas. Cada subtarea tiene:

- Título (requerido), **puntos** (opcionales en la práctica: por defecto 3; mismas opciones 1/2/3/5/8/13), **fecha inicio** y **fecha fin** (ambas opcionales, validadas fin ≥ inicio).
- **Categoría** con color: `analysis` (azul), `development` (verde), `qa` (ámbar), `implementation` (violeta), `design` (rosa), `ops` (gris). Cambiar la categoría en el selector recolorea la fila al instante.
- **Orden / prioridad:** lista plana con posición densa (0, 1, 2…) por tarea; botones subir/bajar.
- **Estado:** decidido migrar a 3 estados `todo` / `in progress` / `blocked` (§3.4). Hoy: checkbox done/pending, no afecta los puntos de la tarea padre en el progreso del tablero (semántica pendiente de cambiar, §3.1).
- **Adjuntos propios:** archivos hasta 8 MB, binario en IndexedDB con clave `subtask:<subtaskId>:<attachmentId>`.
- **Referencias a adjuntos del proyecto:** se pueden enlazar notas de tipo imagen/documento ya existentes (sin duplicar el binario), con descarga y desenlace automático si la nota se borra.
- Estado de avance visible en la tarjeta de la tarea (`done/total subtasks · donePoints/points pts`) y en el modal de detalle con barra de progreso ponderada por puntos de subtarea. Si la tarea está en Done y sus subtareas con puntos no están todas hechas, esa píldora de avance pasa al mismo tratamiento ámbar que las subtareas bloqueadas, para distinguir de un vistazo la tarjeta que todavía no suma su peso completo.

### 2.6 Sugerencias de subtareas con IA

**Contexto enviado al modelo** (prompt en inglés, pidiendo solo JSON):

- Proyecto: título, descripción, ventana de fechas.
- Tarea: título, nota, estado, puntos.
- Subtareas existentes (título, categoría, puntos, done).
- Fecha de hoy (local) para que las fechas propuestas no queden en el pasado.

**Reglas del prompt:** 3–6 subtareas ordenadas por prioridad; puntos válidos; categoría válida; fechas `YYYY-MM-DD` dentro de la ventana del proyecto; no repetir existentes; responder en el idioma del proyecto.

**Proveedores configurables** (modal de settings, todos los campos editables: baseUrl, modelo, API key):

| Proveedor | Endpoint por defecto | Modelo por defecto | Key |
|---|---|---|---|
| Ollama | `http://localhost:11434` (`/api/chat`, `format: json`) | `llama3.1` | no |
| OpenCode | `https://opencode.ai/zen/v1` (`/chat/completions`) | `grok-code` | sí |
| ChatGPT | `https://api.openai.com/v1` (`/chat/completions`) | `gpt-4.1-mini` | sí |
| Anthropic | `https://api.anthropic.com/v1` (`/messages`, acceso directo desde navegador) | `claude-sonnet-4-5` | sí |

**Comportamiento:**

- Timeout de 60 s; errores de red/CORS/HTTP se muestran en el panel con mensajes claros.
- El parser tolera *code fences*, objetos o arrays pelados; normaliza categoría/puntos/fechas inválidas; elimina títulos duplicados (máx. 8 sugerencias).
- Las sugerencias se muestran en un panel de revisión con checkboxes: **nada se guarda hasta que el usuario selecciona y acepta**.
- Si no hay modelo configurado, se ofrece abrir el modal de configuración.
- Las API keys se guardan en **localStorage sin cifrar** (advertencia visible en la UI). Ollama requiere configurar `OLLAMA_ORIGINS` para permitir CORS desde el origen de la app.

---

## 3. Decisiones de producto (cerradas el 2026-11-17)

1. **Progreso ponderado por subtareas.** El avance del tablero debe calcularse con los puntos de las subtareas cuando la tarea las tiene (subtareas hechas / total), y con los puntos de la tarea cuando no. *Pendiente de implementar; hoy el tablero solo pondera tareas.*
2. **Export/import JSON.** Exportación e importación de todo el workspace (proyectos, tareas, subtareas, notas, actividad e imágenes/adjuntos) como respaldo manual: ✅ **hecha** (HU-010).
3. **Borrado de proyectos con cascada.** Con confirmación explícita: elimina tareas, subtareas, notas, adjuntos binarios e historial del proyecto. *Pendiente; hoy solo crear/editar.*
4. **Subtarea con 3 estados:** `todo` / `in progress` / `blocked` (sustituye al booleano `done`; el bloqueado debe distinguirse visualmente). *Pendiente; hoy es done/pending.*
5. **UI bilingüe con i18n desde ahora** (español e inglés, Angular i18n). *Pendiente; hoy la UI está en inglés.*
6. **Las tareas no llevan fecha límite.** Las fechas viven a nivel de proyecto y subtarea. Cerrado.

### Aún sin acotar

- *(Resuelto el 2026-11-17: secretos y API keys quedarán dentro del `.sqlite` cifrado con SQLCipher; la contraseña vive en el llavero del SO.)*
- **Colaboración:** se asume single-user sin asignaciones; confirmar si algún día hace falta.

### Persistencia en escritorio (decidida el 2026-11-17)

- **Contenedor: Electron** (decisión del usuario, por encima de Tauri). Proceso principal en Node con **SQLite nativo** (`better-sqlite3`), renderer Angular sin cambios de framework.
- **Todo en SQLite:** tareas, proyectos, notas, subtareas, actividad, AI settings **y adjuntos binarios** (como BLOB) en un único archivo `.sqlite` en `app.getPath('userData')`.
- **La capa de puertos se mantiene:** los `*Repository` de infrastructure pasan de localStorage/IndexedDB a llamadas IPC (`contextBridge` + `ipcRenderer.invoke`) hacia el proceso principal; dominio y presentación no cambian.
- **Migración automática en el primer arranque:** Electron conserva `localStorage`/IndexedDB del perfil de la app, así que el arranque lee los datos existentes, los importa al `.sqlite` (esquema v1) y a partir de ahí SQLite es la única fuente de verdad. El export/import JSON del roadmap queda como respaldo manual entre dispositivos.
- **Esquema:** tablas `projects`, `tasks`, `subtasks`, `notes`, `note_attachments` (BLOB), `subtask_attachments` (BLOB), `activity`, `ai_settings`, `meta` (versión de esquema); FKs con `ON DELETE CASCADE` para el borrado de proyecto (roadmap §6.3). Schema v2 añade `projects.parent_id` para subproyectos (HU-012).
- **Cifrado: SQLCipher** (decidido el 2026-11-17). El archivo `.sqlite` se cifra con contraseña. Al primer arranque se solicita crear la contraseña (guardada en el llavero del SO vía `safeStorage`/Keychain, no en el propio .sqlite ni en texto plano). Esto resuelve la duda abierta del cifrado de secretos y API keys: todo dato sensible queda dentro del archivo cifrado.
- **Sync en la nube (decidido el 2026-11-17):** Google Drive API con la cuenta Gmail del usuario — archivo completo en `appDataFolder`, OAuth Desktop sin backend, refresh token en llavero, pull-before-push con aviso de conflicto. Detalle completo en HU-013 (`docs/hu.md`). El export/import JSON queda como plan B universal.

---

## 4. Arquitectura (implementada)

Clean architecture en 4 capas bajo `src/app/`:

```
domain/          Entidades + ports (sin Angular): task, project, subtask,
                 project-note, activity, ai-settings, board-column/progress
application/     Use cases (una acción por clase) + stores (signals) +
                 describe-changes (microdiff) + format
infrastructure/  Adaptadores: localStorage (tareas, proyectos, notas,
                 subtareas, actividad, AI settings), IndexedDB (adjuntos),
                 clock, id (crypto), AI HTTP adapter + prompt + parser
presentation/    features (board, projects, subtasks, ai) + shared/ui
                 (botones, modal nativo <dialog>, iconos, pipes…) + services
```

- **Angular 22 standalone**, `ChangeDetectionStrategy.OnPush`, signals (`input()`, `output()`, `computed()`), control flow nativo `@if/@for/@switch`.
- `provideAppInitializer` hidrata los stores en orden (activity → projects → subtasks → notes → board → ai-settings) antes del primer render.
- Los ports se resuelven en `app.config.ts` (DI): toda la infraestructura es reemplazable.
- Estado: `BoardStore` (tareas/columnas/progreso/summaries por proyecto), `ProjectsStore` (proyectos + activo), `SubtasksStore` (subtareas + adjuntos + links), `NotesStore` (notas + binarios), `ActivityStore` (timeline), `AiSettingsStore` + `AiSuggestionsStore`.
- Tests: **Vitest** (`npx ng test --watch=false`). Build: `npx ng build`. Dev: `npx ng serve` (puerto 4200).

### Almacenamiento

| Dato | Medio | Clave / nombre |
|---|---|---|
| Tareas (legacy compatible) | localStorage | `today-workspace-v1` |
| Proyectos | localStorage | `track-work-projects-v1` |
| Notas (metadatos) | localStorage | `track-work-notes-v1` |
| Subtareas | localStorage | `track-work-subtasks-v1` |
| Actividad | localStorage | `track-work-activity-v1` |
| AI settings | localStorage | `track-work-ai-settings-v1` |
| Proyecto activo | localStorage | `track-work-active-project` |
| Adjuntos (notas y subtareas) | IndexedDB | DB `track-work`, store `attachments` |

Migraciones tolerantes: tareas sin `projectId` → proyecto `default`; tareas sin puntos → 1 pt (preserva el avance histórico).

---

## 5. UX y diseño

- Lenguaje visual *glassmorphism*: paneles translúcidos con blur, fondo de gradientes verdes, acento lima `#ccff00`, tinta `#0c0f0d`. Tokens en `src/styles.css`.
- Tipografía system (Segoe UI/Inter), peso 300, kickers en mayúsculas con tracking.
- Modales centrados sobre `<dialog>` nativo (focus trap, `Escape`, click en backdrop para cerrar).
- Responsive: sidebar colapsa a carrusel horizontal ≤1040 px; tablero a una columna ≤1000 px; formularios a una columna en móvil.
- `prefers-reduced-motion` respetado globalmente.
- Accesibilidad: labels en botones de icono, `aria-current` en proyecto activo, tabs con roles ARIA, checkboxes con `aria-label`. **Gap conocido:** reordenar tareas/subtareas solo con puntero/botones, sin atajos de teclado.

---

## 6. Roadmap (decidido, por implementar)

En orden sugerido de impacto/esfuerzo:

1. **Progreso ponderado por subtareas** ✅ hecho — `effectiveTask()` + `summarizeWorkspaceProgress()`; tarea con subtareas ignora su columna y solo puntúan subtareas `done`; si las subtareas suman 0 pts aplica la regla de columna. **Columnas en puntos efectivos** (2026-12-22) ✅ hecho — `summarizeWorkspaceProgress` acumula `effective.totalPoints` por columna en vez de `task.points`, así `points['todo'] + points['in-progress'] + points['done'] === totalPoints` siempre; `board.store.ts` alimenta las columnas desde ese mismo resultado. Cuando hay tareas en Done con subtareas sin terminar, `countDoneWithPendingSubtasks()` cuenta cuántas y el hero lo explica con un aviso discreto bajo la leyenda, en vez de dejar la cifra sin contexto.
2. **Estados de subtarea** ✅ hecho — `status: todo / in-progress / blocked / done` (migración v1→v2 transparente en la misma clave de storage), selector en la fila, estilo ámbar para bloqueadas, actividad `subtask.completed` solo en transiciones de/ hacia `done`.
2b. **Subproyectos/sprints** ✅ hecho (HU-012) — árbol por `parentId` con anidación ilimitada y ciclos bloqueados en dominio; tareas solo en hojas; notas y actividad consolidadas con origen; roll-up en hero/sidebar; schema SQLite v2 (`projects.parent_id`); flujo de movimiento de tareas al crear el primer subproyecto. **Re-parentado** ✅ hecho — `validateReparent()` + `ProjectsStore.reparent()`, drag & drop nativo en la sidebar y modal **Move** accesible; extraer a raíz con `parentId: null`; detalle `Parent` en actividad.
3. **Borrado de proyecto con cascada** (`DeleteProjectUseCase` + confirmación en UI; limpia IndexedDB y actividad) (decisión §3.3).
4. **Export/import JSON** de todo el workspace, incluidos los adjuntos — ✅ **hecho** (HU-010): export descarga JSON fechado con binarios en base64; import validado + reemplazo atómico.
5. **i18n es/en** con Angular i18n en toda la UI (decisión §3.5).
6. **Contenedor de escritorio Electron + SQLite nativo** con migración automática del almacenamiento local actual al `.sqlite` (detalle en §3 "Persistencia en escritorio"). ✅ hecho (falta empaquetado con electron-builder).
7. **Sync en la nube vía Google Drive** (`.sqlite` completo en `appDataFolder`, OAuth Desktop, pull-before-push) — HU-013, pendiente (detrás de HU-009).
8. **Temas visuales** (claro actual, oscuro, morado claro, rosa) con detección por sistema y selector en la sidebar — HU-014, pendiente.
9. **Animación de celebración** al completar subtareas (sutil) y tareas (**confetti** + "pop" Web Audio), con toggles de celebraciones/sonido en la sidebar — HU-015, pendiente.
10. **Notas y descripción en texto enriquecido**: editor WYSIWYG (TipTap) que guarda Markdown, GFM completo (tablas, checklists, código, links, emojis), vista dividida en vivo e importación de .md — HU-016, ✅ hecho.
11. **Edición de notas** (HU-017) ✅ hecho · **Localizador de proyectos con notas/adjuntos** (HU-019) ✅ hecho.
12. **Sugerir tareas con IA a nivel de proyecto/subproyecto** — HU-018, ✅ hecho (conversación de aclaraciones, contexto de notas consolidadas sin secretos, panel de revisión).
13. **Importar tareas desde Excel/CSV con plantilla descargable** (tareas + subtareas, todo-o-nada, proyecto activo) — HU-020, ✅ hecho.
14. **Modo de medición por proyecto (puntos u horas)** — HU-021, ✅ hecho (unidad exclusiva, horas en pasos de 0.5, schema v3, sin conversión de datos).
15. **Agente ejecutor de tareas/subtareas** (delegación a CLI: Claude Code/OpenCode, fases analizar→planificar→ejecutar→resumir, feedback previo y por sesión reanudable) — HU-022, ✅ **hecho (Fases 1–3)**. Solo desktop.
16. **Ejecución en segundo plano y progreso legible del agente** (runs simultáneos, dock de actividad, timeline de acciones y log técnico opt-in) — HU-023, ✅ **hecho** (2026-12-07). Solo desktop.

### Fuera de alcance (iteración actual)

- Backend, cuentas, sync multi-dispositivo.
- Edición de notas tras crearlas.
- Etiquetas/personas/asignaciones; fechas límite por tarea (cerrado en §3.6).
- Streaming de respuestas del modelo; selección de múltiples proveedores simultáneos.

## 7. Riesgos / limitaciones conocidas

1. **Persistencia frágil:** borrar datos del navegador = pérdida total (sin backup).
2. **Secretos y API keys en claro** en localStorage.
3. **CORS:** las llamadas directas desde el navegador a OpenAI/Anthropic/OpenCode dependen de que el endpoint permita el origen; Ollama exige `OLLAMA_ORIGINS`.
4. **Historial acotado a 300 entradas** por diseño (no es un log completo).
5. **Drag & drop de tareas sin alternativa de teclado.** El drag del árbol de proyectos sí tiene alternativa accesible mediante el botón/ modal **Move**.
