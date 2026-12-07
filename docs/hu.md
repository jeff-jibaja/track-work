# Historias de Usuario — TrackWork

> Documento de historias de usuario del proyecto. Derivado de la conversación de producto y de `docs/spec.md`. Última actualización: 2026-11-17.

---

## 1. Requerimiento

Se solicita una aplicación de escritorio para organizar el trabajo diario mediante un tablero kanban dividido en **proyectos**, donde el progreso se mida en **puntos de esfuerzo** y no en cantidad de tareas. Cada proyecto debe permitir adjuntar **notas** (imágenes, documentos, secretos, texto), conservar un **historial de cambios** visible en el tiempo, y desglosar tareas en **subtareas** con puntos, fechas, categorías y adjuntos propios, con posibilidad de que un **modelo de IA** proponga el desglose inicial.

La persistencia evoluciona de almacenamiento local de navegador a una **base de datos SQLite cifrada** en una aplicación de escritorio (Electron), manteniendo el enfoque local-first y single-user.

---

## 2. Objetivo

### HU-001 – Organizar tareas por proyectos

**Como** usuario del tablero,
**quiero** una barra lateral a la izquierda donde pueda crear y seleccionar proyectos,
**para** tener mis tareas ordenadas y separadas por proyecto.

**Criterios de Aceptación**

→ **Crear proyecto en modal centrado**
• Al pulsar "New project" se abre un modal centrado con: Título (obligatorio, no puede quedar vacío ni ser solo espacios), Descripción (opcional), Fecha de inicio (por defecto el día de creación, editable) y Fecha de fin (opcional).
• La fecha de fin no puede ser anterior a la de inicio; el botón de creación se deshabilita si el formulario es inválido.
• Al crear, el proyecto queda seleccionado como activo y aparece en la lista.

→ **Selección de proyecto activo**
• Seleccionar un proyecto filtra el tablero: solo se ven sus tareas, su progreso y su cabecera (título, descripción, fechas).
• El proyecto activo se recuerda al recargar la app.
• La lista muestra por proyecto: título, % de avance, nº de tareas y puntos totales.

→ **Editar proyecto**
• El proyecto activo puede editarse desde la cabecera (mismo modal, precargado).

**Criterios Técnicos**

→ **Arquitectura**
• Entidad `Project` en `src/app/domain/entities/project.model.ts` (id, título, descripción, `startDate` `YYYY-MM-DD`, `endDate` nullable, `createdAt` ISO); fechas validadas con `isValidDateRange`.
• Use cases `CreateProjectUseCase` / `UpdateProjectUseCase` en `src/app/application/use-cases/`; estado en `ProjectsStore` (signals); persistencia vía port `ProjectRepository`.
• Primera instalación siembra el proyecto demo `default` ("Launch sprint").
• Borrado de proyecto: fuera de alcance hasta implementar HU-009.

**Estado:** ✅ implementado.

---

### HU-002 – Notas de proyecto

**Como** usuario de un proyecto,
**quiero** adjuntar notas de tipo texto, secreto, imagen o documento,
**para** tener en un solo lugar el material de referencia del proyecto.

**Criterios de Aceptación**

→ **Tipos de nota**
• Texto libre, secreto, imagen y documento; selección por chips en el compositor.
• Título opcional: si se omite se usa el nombre del archivo (imágenes/documentos) o un genérico.
• Las notas de tipo documento admiten además un **cuerpo Markdown** (HU-016) junto al binario — desde HU-022 el resumen del agente usa esta capacidad.

→ **Secretos**
• El valor se muestra enmascarado (`••••`) con acciones de revelar y copiar al portapapeles.
• Aviso visible: se guarda localmente y no está cifrado (hasta migrar a SQLite cifrado, HU-011).

→ **Archivos**
• Imágenes y documentos hasta 8 MB; el binario no se guarda en el JSON, sino en el almacén de adjuntos.
• Descarga del archivo original desde la tarjeta.

→ **Borrado**
• Borrar una nota elimina también su binario y quita la referencia de cualquier subtarea que la enlazara, dejando registro en la actividad.

**Criterios Técnicos**

→ **Modelo y almacenamiento**
• Entidad `ProjectNote` (`kind: text | secret | image | document`); binarios en IndexedDB (DB `track-work`, store `attachments`), metadatos en localStorage (`track-work-notes-v1`).
• Use cases `CreateNoteUseCase` / `DeleteNoteUseCase`; estado en `NotesStore`; port `AttachmentRepository` con implementación IndexedDB.
• En Electron (HU-011) los binarios pasan a columnas BLOB del `.sqlite`.

**Estado:** ✅ implementado (la edición de notas se especifica en HU-017).

---

### HU-003 – Historial de cambios del proyecto

**Como** usuario de un proyecto,
**quiero** ver cada cambio (proyecto, tareas, subtareas, notas) en una línea de tiempo,
**para** hacer seguimiento de la evolución del proyecto en el tiempo.

**Criterios de Aceptación**

→ **Timeline**
• Cada entrada muestra: acción (creado/actualizado/movido/borrado…), sujeto (nombre de la entidad), fecha-hora y detalles legibles `campo: antes → después`.
• Los ids y datos técnicos nunca aparecen en los detalles.
• Orden más reciente primero y tope de 300 entradas (podado desde la más antigua).
• Accesible por proyecto en el modal "Notes & history", pestaña Activity.

**Criterios Técnicos**

→ **Diff**
• Los detalles se generan comparando snapshots con `microdiff` (`src/app/application/describe-changes.ts`), solo campos de negocio definidos por tipo de entidad.
• Entrada inmutable `ActivityEntry` (`type`, `subject`, `at`, `details`), port `ActivityRepository`, store `ActivityStore`; clave `track-work-activity-v1`.

**Estado:** ✅ implementado.

---

### HU-004 – Progreso diario ponderado por puntos

**Como** usuario,
**quiero** que el avance del día se calcule en puntos de esfuerzo,
**para** que las tareas grandes pesen más que las pequeñas y el avance sea más fino.

**Criterios de Aceptación**

→ **Puntos**
• Puntos por tarea con opciones 1, 2, 3, 5, 8, 13; nueva tarea por defecto 3.
• El hero muestra el % de avance, "X de Y puntos completos", conteo de tareas y leyenda por columna (conteo y puntos).

→ **Progreso fino con subtareas**
• Una tarea con subtareas puntúa por sus subtareas `done` (puntos completados / puntos totales de subtareas), ignorando su propia columna.
• Una tarea sin subtareas puntúa por su columna (`done` = 100 %).
• Si las subtareas de una tarea suman 0 puntos, se aplica la regla de columna.

**Criterios Técnicos**

→ **Dominio**
• `effectiveTask(task, subtasks)` en `src/app/domain/entities/task-progress.model.ts`; agregación con `summarizeWorkspaceProgress(tasks, subtasksByTask)` en `board-progress.model.ts`.
• `BoardStore` calcula el progreso del hero y los summaries de la sidebar con esa función (SubtasksStore ya inyectado).

**Estado:** ✅ implementado.

---

### HU-005 – Tablero kanban con drag & drop

**Como** usuario,
**quiero** mover tareas entre "To do", "In progress" y "Done" arrastrándolas,
**para** reflejar el estado real de trabajo con esfuerzo mínimo.

**Criterios de Aceptación**

→ **Interacción**
• Drag con puntero (mouse/touch), ghost de la tarjeta siguiendo el cursor, animaciones FLIP y drop zones por columna.
• Edición inline de la tarjeta (título, nota, puntos); `Escape` cancela.
• Borrar una tarea elimina en cascada sus subtareas y adjuntos, con registro en actividad.
• El reordenar dentro de la misma columna no mezcla tareas de otros proyectos.

**Criterios Técnicos**

→ **Estado y casos de uso**
• `Task` con `projectId` obligatorio; `MoveTaskUseCase` acotado por `projectId`; `AddTaskUseCase` / `UpdateTaskUseCase` / `DeleteTaskUseCase`.
• Drag en servicio de presentación (`BoardDragService`), las columnas proyectan tarjetas sin lógica de arrastre propia.
• Almacenamiento legado compatible: `today-workspace-v1`; tareas sin `projectId` → proyecto `default`; sin puntos → 1 pt.

**Estado:** ✅ implementado. **Gap conocido:** no hay alternativa de teclado para reordenar.

---

### HU-006 – Subtareas manuales

**Como** usuario de una tarea,
**quiero** definir subtareas con puntos opcionales y fechas de inicio/fin opcionales,
**para** desglosar el trabajo en piezas programables.

**Criterios de Aceptación**

→ **Definición**
• Cada subtarea tiene título (obligatorio), puntos (mismas opciones que tareas), fechas inicio/fin opcionales (fin ≥ inicio) y estado.
• Se crean y editan desde el modal de detalle de la tarea.

→ **Adjuntos y referencias**
• Cada subtarea puede llevar sus propios archivos (hasta 8 MB, descargables y borrables).
• También puede **referenciar** adjuntos ya existentes en las notas del proyecto (sin duplicar el binario), con descarga y desenlace automático si la nota se borra.

→ **Estados**
• Estados: To do / In progress / Blocked / Done, cambiables desde la fila.
• Las subtareas `blocked` se distinguen visualmente; el modal muestra un chip "N blocked" cuando aplica.
• Solo las `done` aportan puntos completados al progreso (ver HU-004).

**Criterios Técnicos**

→ **Modelo, migración y estado**
• `Subtask` (`status: 'todo' | 'in-progress' | 'blocked' | 'done'`, `position` densa por tarea, `attachments`, `linkedNoteIds`); adjuntos propios con clave `subtask:<subtaskId>:<attachmentId>`.
• Migración transparente v1→v2 en `track-work-subtasks-v1` (`done:true → 'done'`, desconocido → `'todo'`).
• Use cases `Add/Update/Delete/Move/SetSubtaskStatus`; store `SubtasksStore` con summary por tarea (total, done, blocked, puntos).
• Actividad: `subtask.completed` solo en transiciones hacia/desde `done`; el resto registra `subtask.updated`.

**Estado:** ✅ implementado.

---

### HU-007 – Sugerencias de subtareas con IA

**Como** usuario,
**quiero** que un modelo de IA proponga subtareas usando el proyecto, la tarea y las subtareas existentes como contexto,
**para** arrancar el desglose sin empezar de cero.

**Criterios de Aceptación**

→ **Sugerencia revisada**
• El usuario pulsa "Suggest with AI" y ve las propuestas en un panel de revisión con checkboxes; **nada se añade sin aceptación explícita**.
• Máximo 8 propuestas; títulos duplicados (de la propia respuesta o de subtareas existentes) se descartan.
• Errores (sin modelo configurado, red/CORS, HTTP) se muestran en el panel con mensaje claro; el botón "Configure" abre el modal de settings.

→ **Configuración**
• Modal de settings con 4 proveedores: Ollama (local), OpenCode, ChatGPT (OpenAI) y Anthropic; campos baseUrl, modelo y API key editables por proveedor.
• La key se exige solo en los proveedores que la requieren; se advierte que se guarda en localStorage sin cifrar (hasta HU-011).

→ **Contexto del prompt**
• El modelo recibe: proyecto (título, descripción, ventana de fechas), tarea (título, nota, estado, puntos), subtareas existentes y la fecha de hoy.
• El prompt exige 3–6 subtareas ordenadas por prioridad, puntos válidos, categoría válida, fechas dentro del proyecto y no anteriores a hoy, sin repetir existentes, en el idioma del proyecto.

**Criterios Técnicos**

→ **Adaptador y parsing**
• Port `AiSuggestionPort` con implementación `HttpAiSuggestionAdapter` (fetch directo desde el navegador, timeout 60 s): Ollama `/api/chat` con `format: json`; OpenAI-compatible `/chat/completions`; Anthropic `/messages` con `anthropic-dangerous-direct-browser-access`.
• `parseSubtask-suggestions` tolera code fences y JSON pelado; normaliza categoría/puntos/fechas inválidas.
• Configuración persistida en `track-work-ai-settings-v1`; respuesta esperada `{"subtasks":[…]}`.
• Ollama requiere `OLLAMA_ORIGINS` para CORS desde el navegador.

**Estado:** ✅ implementado (la key pasa a storage cifrado con HU-011).

---

### HU-008 – Priorizar y categorizar subtareas

**Como** usuario,
**quiero** mover subtareas para cambiar su orden/prioridad y colorearlas por categoría (QA, análisis, desarrollo, implementación…),
**para** ver de un vistazo el tipo y la prioridad de cada pieza.

**Criterios de Aceptación**

→ **Orden**
• Botones subir/bajar reordenan dentro de su tarea; la numeración se muestra (#1, #2…) y se renormaliza de forma densa tras cada movimiento.
• No se mezclan subtareas de otras tareas.

→ **Categorías**
• Categorías con color fijo: análisis (azul), desarrollo (verde), QA (ámbar), implementación (violeta), diseño (rosa), ops (gris).
• Cambiar la categoría desde el selector recolorea la fila al instante (borde y acentos).
• Los cambios de orden y categoría quedan en la actividad del proyecto.

**Criterios Técnicos**

→ **Dominio**
• `SUBTASK_CATEGORIES` + `SUBTASK_CATEGORY_DEFINITIONS` (id, label, color) en `subtask.model.ts`; `MoveSubtaskUseCase` renormaliza posiciones; categorías son ids del dominio, el color vive en presentación.

**Estado:** ✅ implementado.

---

### HU-009 – Borrar proyecto con cascada

**Como** usuario,
**quiero** borrar un proyecto con confirmación explícita,
**para** eliminar junto con él sus tareas, subtareas, notas, adjuntos e historial sin dejar residuos.

**Criterios de Aceptación**

→ **Borrado**
• Acción con confirmación explícita que enuncie la destrucción en cascada.
• Se eliminan tareas, subtareas (con sus adjuntos binarios), notas (con sus binarios), actividad e historial del proyecto.
• Si el proyecto tiene subproyectos (HU-012), la cascada aplica a **todo el subárbol**; el diálogo de confirmación muestra el impacto agregado del subárbol (nº de subproyectos, tareas, subtareas, notas) antes de confirmar.
• Al borrar el proyecto activo, la selección pasa al proyecto raíz disponible más cercano; no queda nunca un nodo activo inexistente.

**Criterios Técnicos**

→ **Persistencia**
• `DeleteProjectUseCase` calcula el subárbol a eliminar (helpers de árbol de HU-012) y limpia datos + adjuntos vía los repositorios; registra `project.deleted` en actividad **antes** de podar la timeline del propio subárbol (la entrada de borrado sobrevive en el ancestro, no en el subárbol eliminado).
• Con SQLite (HU-011) el borrado aprovecha FKs `ON DELETE CASCADE` dentro de una transacción; con el fallback web la limpieza es explícita por entidad (tareas → subtareas → adjuntos → notas → adjuntos de notas → actividad → proyectos del subárbol).

**Estado:** ✅ implementada — `DeleteProjectUseCase` como planificador puro (impacto del subárbol + ancestro sobreviviente), orquestación en `BoardStore.deleteProject`, modal de confirmación con impactos agregados, cascada en una transacción SQLite (FKs) y limpieza explícita en web; `project.deleted` se escribe en el ancestro (o primer raíz sobreviviente) antes de podar.

---

### HU-010 – Respaldo: export/import JSON

**Como** usuario,
**quiero** exportar todo el workspace a un archivo JSON e importarlo en otro equipo,
**para** respaldar mis datos y moverlos entre dispositivos.

**Criterios de Aceptación**

→ **Export**
• Un solo archivo con proyectos, tareas, subtareas, notas, actividad, AI settings e imágenes/adjuntos (binarios embebidos).

→ **Import**
• Importación con validación de esquema; ante datos inválidos se rechaza sin corromper el estado actual.

**Criterios Técnicos**

→ **Formato**
• Export/import opera sobre los mismos puertos/repositorios; en SQLite incluye los BLOB.

**Estado:** ✅ **implementada** — Export ✅: botón "Export backup" que descarga `track-work-backup-<fecha>.json` con todas las entidades y adjuntos en base64. Import ✅: validación estricta previa (`validateBackup`: formato/versión, referencias huérfanas, ids duplicados, enums, aciclicidad del árbol, tamaños de adjuntos), reemplazo atómico (transacción única SQLite vía IPC `backup:import` en desktop; escritura por repos + limpieza de adjuntos en web), confirmación previa con diálogo y recarga de la app en desktop tras importar. Ambos botones en el pie de la sidebar.

---

**Estado:** ✅ **implementada** — Export ✅: botón "Export backup" que descarga `track-work-backup-<fecha>.json` con todas las entidades y adjuntos en base64. Import ✅: validación estricta previa (`validateBackup`: formato/versión, referencias huérfanas, ids duplicados, enums, aciclicidad del árbol, tamaños de adjuntos), reemplazo atómico (transacción única SQLite vía IPC `backup:import` en desktop; escritura por repos + limpieza de adjuntos en web), confirmación previa con diálogo y recarga de la app en desktop tras importar. Ambos botones en el pie de la sidebar.

---

### HU-011 – Persistencia en SQLite cifrado (app de escritorio)

**Como** usuario,
**quiero** que todos mis datos vivan en una base de datos SQLite cifrada dentro de una app de escritorio,
**para** tener persistencia robusta y datos sensibles (secretos, API keys, adjuntos) protegidos en disco.

**Criterios de Aceptación**

→ **Contenedor**
• La app corre en Electron; la UI Angular no cambia. Modo web (`ng serve`) sigue funcionando sin Electron.

→ **Base de datos**
• Un único archivo `.sqlite` en el directorio de datos del usuario con todas las entidades y adjuntos (BLOB); FKs con `ON DELETE CASCADE`; tabla `meta` con versión de esquema.
• El archivo está cifrado con SQLCipher; la contraseña se genera en el primer arranque y se custodia en el llavero del SO (nunca en el propio archivo ni en texto plano).

→ **Migración**
• En el primer arranque, los datos existentes de localStorage/IndexedDB se importan al `.sqlite` en una transacción y se marca la migración; desde entonces SQLite es la única fuente de verdad.

**Criterios Técnicos**

→ **Arquitectura**
• Proceso principal con `@journeyapps/sqlcipher`; renderer habla solo por IPC tipado (`contextBridge` + `ipcRenderer.invoke`, `contextIsolation: true`, `nodeIntegration: false`).
• Nuevos repositorios en `src/app/infrastructure/desktop/` implementando **los mismos ports** del dominio; `app.config.ts` los registra solo cuando existe el bridge (fallback web a localStorage/IndexedDB).

**Estado:** ✅ **implementada e empaquetada** — Electron con `app.setName('TrackWork')` (identidad estable para safeStorage/Keychain), `@journeyapps/sqlcipher` desempaquetado del asar (N-API, sin rebuild), `electron-builder` con targets dmg+zip macOS (verificados: `release/TrackWork-0.0.0-arm64.dmg`, app lanzada con perfil nuevo sin errores) y config nsis/AppImage. Scripts: `electron:dist` / `electron:dist:win` / `electron:dist:linux`. Sin firma de código (Gatekeeper: click derecho → Open; en Sequoia+, "Open Anyway"). **Caveat Windows:** sqlcipher declara `os: [darwin, linux]` — el target win es solo configuración hasta elegir driver compatible. Sin auto-update (futuro). Icono por defecto de Electron (futuro). Migración de datos dev antiguos (`track-work` → `TrackWork`): fuera de alcance, documentada.

---

### HU-012 – Dividir un proyecto en subproyectos / sprints

**Como** usuario del sistema,
**quiero** poder dividir un proyecto en pequeños proyectos a modo de sprint o subproyectos,
**para** manejar un proyecto grande en piezas pequeñas que compartan las notas y documentos.

**Decisiones de producto (cerradas el 2026-11-17):** anidación ilimitada (árbol) · tareas solo en nodos hoja · notas propias por nivel, consolidadas hacia arriba · avance del contenedor por roll-up · actividad propia + consolidada · fechas de sprint obligatorias (timebox) · árbol expandible en la sidebar.

**Criterios de Aceptación**

→ **Jerarquía y creación**
• Desde cualquier proyecto de la sidebar se puede crear un subproyecto; el modal de creación pide título, descripción y **fechas de inicio y fin obligatorias**, validadas dentro de la ventana del proyecto padre (fin ≥ inicio).
• La anidación es ilimitada (un subproyecto puede contener más subproyectos); no se permiten ciclos (un proyecto no puede ser ancestro de sí mismo).

→ **Contenedores vs. hojas**
• Un proyecto con subproyectos es un **contenedor**: no admite tareas propias; su tablero está vacío y su valor está en el roll-up.
• Un proyecto **hoja** (sin subproyectos) admite tareas como hasta ahora.
• Al crear el primer subproyecto de un proyecto que ya tiene tareas, el sistema pide moverlas a un destino (o cancelar) antes de confirmar, para no dejar tareas huérfanas en un contenedor.

→ **Notas y documentos compartidos**
• El proyecto padre y cada subproyecto pueden tener notas propias (mismos tipos de HU-002).
• La vista de notas de un subproyecto consolida **las suyas + las de todos sus ancestros** hasta la raíz, con el origen indicado.
• Las subtareas de un subproyecto pueden enlazar cualquier nota del alcance consolidado.

→ **Progreso roll-up**
• El % de un contenedor = puntos efectivos agregados de **toda su descendencia** (recursivo, con el cálculo por subtareas de HU-004).
• La sidebar muestra el árbol expandible/colapsable, indentado, con % propio (hojas) y % consolidado (contenedores).

→ **Actividad consolidada**
• Cada nivel registra sus propios eventos; el timeline de un contenedor consolida los de toda su descendencia, ordenados por fecha.

→ **Tablero y navegación**
• Al activar cualquier nodo del árbol, el tablero muestra solo las tareas de ese nodo (las hojas tienen tareas; los contenedores no).
• Borrar un nodo aplica la cascada de HU-009 sobre todo su subárbol.

**Criterios Técnicos**

→ **Dominio**
• `Project` gana `parentId: string | null` (`null` = raíz). Helpers de árbol en dominio: `descendantIds(projectId)` / `ancestorIds(projectId)` con detección de ciclos y `isValidSubprojectWindow(parent, draft)`.
• Las entidades de tareas/subtareas/no cambian: siguen apuntando al `projectId` del nodo donde viven.

→ **Stores**
• `BoardStore.projectTasks` y `progress` operan sobre el nodo activo; el progreso de contenedores usa roll-up recursivo con `summarizeWorkspaceProgress`.
• `NotesStore` y el hub consultan por conjunto de ids (`ancestros + propio`) en vez de id único, marcando el origen de cada nota.
• `ActivityStore.entriesFor` acepta el conjunto de ids del subárbol para la vista consolidada.

→ **Persistencia**
• localStorage: `track-work-projects-v1` tolera registros sin `parentId` (→ `null`, raíz) — migración transparente.
• SQLite (HU-011): `ALTER TABLE projects ADD parent_id TEXT REFERENCES projects(id)`, con validación de ciclos en dominio (la FK solo impone integridad referencial, no aciclicidad).

→ **UI**
• `project-sidebar`: árbol con expand/collapse (accesible por teclado), indentación y estado de subproyecto activo.
• `project-form-modal`: modo "subproyecto" (fechas obligatorias + validación contra ventana del padre); `project.created` en actividad registra la relación.

**Estado:** ✅ implementada. Resolución del punto pendiente: flujo "crear y luego pedir destino" con rollback completo (cancelar elimina el subproyecto y su registro de actividad); el modal de movimiento propone como destino cualquier hoja del workspace, con el nuevo subproyecto por defecto.

---

### HU-013 – Sincronización en la nube vía Google Drive

**Como** usuario del sistema,
**quiero** mantener mi base de datos sincronizada en la nube usando mi cuenta de Google,
**para** acceder a la misma data desde cualquier dispositivo sin backend propio.

**Decisiones de producto (cerradas el 2026-11-17, tras spike de investigación):** Google Drive API con la cuenta Gmail del usuario (15 GB gratis) · archivo `.sqlite` completo en `appDataFolder` (scope mínimo `drive.appdata`) · sync de archivo completo (no incremental: no es viable sobre SQLCipher) · OAuth Desktop loopback + PKCE sin backend, refresh token en el llavero vía `safeStorage` · pull-before-push con aviso de conflicto.

**Criterios de Aceptación**

→ **Conexión de cuenta**
• Botón de sync en la app que abre el flujo OAuth de Google en el navegador del sistema (no en ventana embebida); al autorizar, el token de refresco queda en el llavero del SO y la UI muestra el estado de la cuenta.
• El usuario puede desconectar la cuenta desde la app; la app debe recuperar el consentimiento sin fricción si el token expira o se revoca desde myaccount.google.com.

→ **Sincronización**
• Sync manual (botón) y opcional automática al cerrar la app.
• Patrón pull-before-push: se descarga la metadata remota primero; si el remoto es más nuevo que la última sync local conocida **y** hay cambios locales sin subir, se avisa conflicto y se guarda la versión remota como `conflict-<fecha>.sqlite` descargable — nunca se sobreescribe en silencio.
• Antes de subir se genera snapshot con `VACUUM INTO` (nunca se sube la DB abierta en caliente); la DB sigue cifrada en la nube (SQLCipher).
• El historial de revisiones de Drive queda como red de seguridad de versiones anteriores.

→ **Configuración de la app OAuth**
• La app se registra en modo "Production" con scope no-sensible, para que el refresh token no caduque cada 7 días (modo Testing).
• Solo el archivo `track-work.sqlite` de esta app vive en `appDataFolder`; no se toca nada más del Drive del usuario.

**Criterios Técnicos**

→ **Arquitectura**
• Nuevo port `CloudSyncPort` en dominio; implementación en el proceso principal de Electron vía `googleapis`/`google-auth-library` (OAuth loopback con `shell.openExternal` + servidor HTTP efímero en `127.0.0.1`; refresh token cifrado con `safeStorage` en `userData`).
• El renderer solo ve un bridge IPC tipado (`sync:status/start/disconnect`) y estado en un store (`SyncStore`): cuenta conectada, última sync, conflicto pendiente.
• Dominio y lógica de negocio sin cambios; el modo web (`ng serve`) no muestra la función (requiere Electron).
• El export/import JSON (HU-010) queda como plan B universal independiente de Google.

**Estado:** ✅ implementada — `SyncStore` + `<app-sync-button>` (autónomo, integrado en el pie de sidebar en la sesión principal), OAuth loopback+PKCE con token en llavero, sync de archivo completo en `appDataFolder`, triggers SQLite para dirty-state, conflictos a `conflict-<fecha>.sqlite` sin sobreescritura silenciosa. Requiere configuración OAuth del usuario (proyecto Google Cloud + Drive API + client Desktop en modo "Production"; credenciales en `userData/google-oauth.json` o env vars).

---

### HU-014 – Selector de tema (claro, oscuro, morado claro, rosa)

**Como** usuario del sistema,
**quiero** poder cambiar el tema de la aplicación entre modo claro, modo oscuro y dos temas adicionales (morado claro y rosa),
**para** usar la app en la estética que prefiera en cada momento y contexto de luz.

**Decisiones de producto (cerradas el 2026-11-17):** detección automática del tema del sistema en el primer arranque (`prefers-color-scheme`), con override manual recordado · tema completo (fondo, paneles, tarjetas, modales, sidebar, textos y acento) · temas extra en clave clara: morado (lavanda + violeta) y rosa (empolvado + fucsia) · selector flotante en el borde derecho · contraste WCAG AA obligatorio en los 4 temas.

**Criterios de Aceptación**

→ **Los 4 temas**
• **Claro** (actual): fondo de gradientes verdes suaves, acento lima `#ccff00`, tinta `#0c0f0d`.
• **Oscuro:** superficies de vidrio sobre gris-verde profundo, textos en escala clara, mismo acento lima (se mantiene la identidad del producto).
• **Morado claro:** fondo lavanda suave con acento violeta (~`#7c3aed`), tinta oscura coherente.
• **Rosa:** fondo rosa empolvado con acento fucsia (~`#ec4899`), tinta oscura coherente.
• Los 4 conservan la estética glassmorphism (paneles translúcidos con blur) y las mismas formas/espaciados: cambia la paleta, no el layout.

→ **Detección y preferencia**
• Primer arranque: se usa el tema del sistema operativo; cambiarlo en el SO se refleja en vivo mientras no haya override manual.
• Al elegir un tema manualmente, la elección se persiste y manda sobre el sistema; existe la opción "Auto" para volver al comportamiento por sistema.
• El cambio es instantáneo (sin recargar la app) y con transición suave, respetando `prefers-reduced-motion`.
• La preferencia sobrevive reinicios y sincroniza con la nube al viajar dentro de la DB (HU-013).

→ **Selector**
• Botón flotante en el borde derecho que abre un panel de swatches; es accesible por teclado con estado expandido y selección de radio marcada.
• Los colores de categoría de subtareas (QA, desarrollo, etc.) son semánticos y se mantienen constantes entre temas, ajustando solo el texto/superficie que los rodea si el contraste lo exige.

**Criterios Técnicos**

→ **Implementación**
• Refactor de los tokens existentes de `src/styles.css` (`--accent`, `--ink`, `--ink-2`, `--muted`, `--hair`, `--panel`, `--card`, fondos) a paletas por tema activadas con `[data-theme='…']` en el elemento raíz; nada de colores hardcodeados fuera de tokens.
• `ThemeStore` (signal) en application con estado `system | light | dark | purple | pink`; resuelve el tema efectivo escuchando `matchMedia('prefers-color-scheme')` cuando el estado es `system`.
• Persistencia vía el port existente `WorkspacePreferences` (`track-work-theme` en localStorage; columna/clave `meta` en SQLite vía el bridge), así viaja con la DB.
• Aplicar el tema lo antes posible del bootstrap (antes del primer render) para evitar flash del tema incorrecto.

→ **Accesibilidad**
• Contraste WCAG AA (≥4.5:1 texto normal, ≥3:1 texto grande/UI) validado para cada par texto/superficie de los 4 temas; documentar los valores de la paleta en el spec.
• Estados de foco visibles en los swatches del selector; el tema nunca se comunica solo por color (labels de texto en el selector).

**Estado:** ✅ implementada — `ThemeStore` (`system|light|dark|purple|pink`), 4 paletas en `src/styles/themes.css` con AA verificado (incluida corrección del `--muted` claro, que ya violaba AA), selector flotante accesible en el borde derecho con panel animado, tokenización de colores hardcodeados y anti-flash (script pre-paint pineado en CSP + espejo localStorage en desktop).

---

### HU-015 – Animación de celebración al completar tareas y subtareas

**Como** usuario del sistema,
**quiero** ver una pequeña animación cuando finalizo una tarea o una subtarea,
**para** sentir una respuesta satisfactoria al progreso y una experiencia más pulida.

**Decisiones de producto (cerradas el 2026-11-17):** subtareas con celebración sutil; tareas con **confetti** sobre la tarjeta · sonido "pop" sutil generado por Web Audio (sin archivos), con toggle propio de silencio · se celebra también al crear una tarea directamente en Done · sin celebraciones por hitos · toggle general on/off de celebraciones en la sidebar · desactivada con `prefers-reduced-motion`.

**Criterios de Aceptación**

→ **Subtarea completada (nivel sutil)**
• Al pasar una subtarea a estado `done` (vía el selector de estado de la fila), la fila responde con: pop del check/marca (~150 ms, escala 1 → 1.15 → 1), tachado del título progresivo (izquierda a derecha, ~250 ms) y un destello breve del color de su categoría en el borde izquierdo.
• La animación ocurre donde está la fila, sin desplazar el layout ni hacer saltar el scroll.
• Al revertir a otro estado, la fila vuelve a su estilo normal **sin** animación de celebración (solo transición de estilo estándar).

→ **Tarea completada (confetti)**
• Cuando una tarjeta entra a la columna **Done** — por drag & drop, al crearla ya en Done o al marcarla done desde el editor — se dispara una ráfaga de **confetti** sobre la tarjeta (~1 s): piezas pequeñas en los colores del acento del tema activo, físicas simples (gravedad + rotación), se autolimpian del DOM al terminar.
• Solo se celebra la transición **hacia** done: reordenar dentro de Done o salir de Done no dispara confetti.
• El contador del hero (% y puntos) actualiza con su animación de número existente (`AnimatedNumber`), reforzando la sensación de avance.

→ **Sonido**
• Cada celebración de tarea lleva un "pop" sutil sintetizado con Web Audio API (oscilador + envolvente, **sin archivos de audio**); las subtareas son silenciosas.
• Toggle de sonido en la sidebar (persistido); por defecto activado.

→ **Configuración**
• Toggle general "Celebraciones" en la sidebar (persistido junto al resto de preferencias): apagado, ni confetti ni animación de fila ni sonido; los cambios de estado siguen siendo visibles instantáneamente.
• Con `prefers-reduced-motion: reduce` las animaciones no se ejecutan (el sonido respeta su propio toggle).

→ **Rendimiento y accesibilidad**
• Animaciones con `transform`/`opacity` (GPU), nunca con propiedades que relayouteen; no bloquean el input y se autolimpian al terminar.
• Las celebraciones no se apilan: si varias subtareas/tareas pasan a done en ráfaga, cada una celebra individualmente sin acumular confetti en pantalla (tope de partículas simultáneas).

**Criterios Técnicos**

→ **Implementación**
• Animaciones en la capa de presentación (`src/app/presentation/shared/animations/`): utilidad reutilizable de confetti (Web Animations API o CSS keyframes) + directiva/función `celebrate()` para la fila de subtarea; **sin librerías nuevas**.
• Sonido: pequeño sintetizador con Web Audio API (`OscillatorNode` + `GainNode` con envolvente), creado bajo demanda tras el primer gesto del usuario (política de autoplay de los navegadores); cero archivos.
• Detección de la transición: en `TaskCardComponent` vía `effect` comparando el estado previo/posterior (incluye el caso "creada en Done") y en la fila de subtarea vía el flujo `SubtasksStore.setStatus` ya existente (evento de confirmación, no polling).
• Preferencias (`celebrationsEnabled`, `celebrationsSound`) persistidas vía el port `WorkspacePreferences` (localStorage + `meta` en SQLite), junto al tema de HU-014.
• La celebración no toca dominio ni stores: es puramente visual/sonora, disparada por cambios de estado ya persistidos. El color del confetti usa el acento del tema activo (`--accent`), por lo que funciona en los 4 temas.

**Estado:** ✅ implementada — confetti WAAPI con tope global de 140 partículas, pop Web Audio sin archivos, `CelebrationsStore` con reduced-motion y gracia de arranque (no celebra restauraciones al iniciar), toggles persistidos (celebraciones + sonido) en el pie de sidebar.

---

### HU-016 – Notas y descripciones en texto enriquecido (Markdown)

**Como** usuario del sistema,
**quiero** que al agregar una nota el input sea de texto enriquecido y que pueda usar Markdown (tablas, links, emojis, etc.) para mis apuntes,
**para** escribir apuntes de proyecto con estructura (tablas, listas, código, checklists) y no solo texto plano.

**Decisiones de producto (cerradas el 2026-11-17):** editor **WYSIWYG que guarda Markdown** (p. ej. TipTap + serialización Markdown) · aplica a **notas de tipo texto y a la descripción del proyecto** (secretos, notas de tarea y adjuntos quedan como están) · **GFM completo** · **vista dividida en vivo** (editor | resultado renderizado; apilada en móvil) · **importar archivos .md** como notas.

**Criterios de Aceptación**

→ **Edición WYSIWYG**
• El compositor de notas de texto y el campo de descripción del proyecto (crear/editar proyecto) usan un editor de texto enriquecido: barra de formato (negrita, cursiva, tachado, encabezados, listas, tablas, cita, código, link) + atajos de teclado estándar (Ctrl/B, Ctrl/I, etc.).
• El contenido se guarda como **Markdown** (fuente única de verdad en la nota/descripción); al reabrir una nota, el Markdown se carga de vuelta en el editor sin pérdida de formato.
• Emojis del teclado del SO funcionan directamente (son texto); no se requiere picker propio.

→ **GFM soportado**
• Tablas, links (con apertura en pestaña nueva al leer), listas ordenadas/anidadas, **checklists interactivas** (casillas marcables sobre la nota guardada), código en línea y bloques con lenguaje, citas, negrita/cursiva/tachado, separadores y encabezados.
• Pegar una captura de pantalla en el editor crea un **adjunto de imagen** de la nota (no se embebe binario en el Markdown; queda referenciado).
• Lo que no sea GFM válido se muestra como texto literal, nunca rompe el layout.

→ **Vista dividida en vivo**
• En el compositor: editor a la izquierda, resultado renderizado a la derecha (actualización en vivo); en pantallas angostas se apilan.
• Al leer una nota existente (tarjeta), se muestra el resultado renderizado con todos los elementos GFM funcionales (links, checklists marcables, bloques de código); un toggle permite ver/verificar el Markdown fuente y editarlo de nuevo.

→ **Importar .md**
• Botón "Importar .md" en el compositor: carga un archivo Markdown existente como nueva nota de texto (título por defecto = nombre del archivo; contenido editable tras importar).
• Límite de tamaño igual al de los adjuntos (8 MB) y sanitización igual que el resto.

**Criterios Técnicos**

→ **Librerías y render**
• Editor: TipTap + `tiptap-markdown` (serialización/bidireccional Markdown); preview renderizada con `markdown-it` (preset GFM) + **DOMPurify** (sanitización obligatoria antes de insertar HTML — links con `target="_blank" rel="noopener"`).
• El HTML renderizado nunca se persiste: solo Markdown en `body` de la nota / `description` del proyecto (SQLite TEXT y localStorage sin cambios de esquema; el export/import JSON de HU-010 lo transporta sin cambios).
• Captura pegada: se detecta `paste` con `clipboardData.files`, se guarda por el flujo de adjuntos existente (IndexedDB / BLOB SQLite) y se inserta referencia.

→ **Compatibilidad y migración**
• Texto plano existente es Markdown válido por definición: las notas y descripciones actuales se renderizan sin migración de datos.
• Los secretos y notas de tarea permanecen como texto plano (sin editor).
• El tamaño del bundle crece con TipTap; verificar que `ng build` siga en presupuesto y reportarlo. La vista dividida usa el mismo renderizador en compositor y tarjeta para evitar divergencias.

**Estado:** ✅ implementada — TipTap + tiptap-markdown v2 (WYSIWYG que guarda Markdown), renderer único compartido (`markdown-it` GFM + checklists interactivas + DOMPurify, `html:false`), vista dividida en vivo, checklists marcables sobre notas guardadas (`NotesStore.updateBody` + actividad `note.updated`), capturas pegadas → nota de imagen por el flujo de adjuntos, importación de `.md`, descripción de proyecto en WYSIWYG y renderizada en la cabecera. Bundle: TipTap cae en el chunk lazy del board (+186 kB transfer).

**Punto por confirmar con producto:** la regla exacta cuando se crea el primer subproyecto de un proyecto que ya tiene tareas (moverlas al nuevo subproyecto vs. bloquear hasta moverlas a mano). La HU asume "pedir destino antes de confirmar".

---

### HU-017 – Editar notas de proyectos y subproyectos

**Como** usuario del sistema,
**quiero** editar las notas que agregué dentro de cada proyecto o subproyecto,
**para** corregir la información de una nota si me equivoco.

**Decisiones de producto (cerradas el 2026-11-17):** se pueden editar los cuatro tipos de nota (texto, secreto, imagen y documento), incluyendo reemplazar el archivo adjunto · las notas heredadas también se pueden editar desde un subproyecto; el cambio se guarda en el proyecto donde se creó la nota · la edición conserva el tipo, el proyecto de origen y la identidad de la nota.

**Criterios de Aceptación**

→ **Edición por tipo**
• Cada nota ofrece una acción para editar; el formulario se abre precargado y conserva la presentación específica del tipo.
• Notas de texto: se pueden cambiar el título y el contenido Markdown con el editor de HU-016.
• Secretos: se pueden cambiar el título y el valor; el valor continúa enmascarado al visualizarse.
• Imágenes y documentos: se puede cambiar el título o reemplazar el archivo adjunto. Si no se elige un archivo nuevo, se conserva el actual. Las imágenes solo aceptan imágenes; los documentos aceptan archivos de documento.
• El tamaño máximo para un archivo nuevo sigue siendo 8 MB. Si la validación o el almacenamiento falla, la nota y su adjunto actuales se conservan.

→ **Guardar y cancelar**
• Guardar actualiza la nota existente sin crear un duplicado ni cambiar su id, tipo, proyecto de origen o fecha de creación.
• Cancelar cierra la edición sin modificar la nota.
• Se mantienen las validaciones de creación: el título puede quedar vacío y se normaliza con el nombre del archivo o el título genérico; las notas de texto y secretos no pueden quedar sin contenido.
• Al reemplazar el adjunto se mantiene el id de la nota, por lo que las subtareas que la referencian siguen apuntando a ella y descargan el archivo actualizado.

→ **Proyectos y subproyectos**
• Las notas propias se pueden editar desde su proyecto.
• Las notas heredadas que aparecen en un subproyecto también ofrecen edición; al guardar, se actualiza la nota en su proyecto de origen y el cambio se refleja en las vistas consolidadas.

→ **Actividad y privacidad**
• Cada cambio genera una entrada `note.updated` en la actividad del proyecto de origen, con los campos modificados.
• El valor de un secreto nunca se escribe en la actividad ni en sus detalles.

**Criterios Técnicos**

→ **Dominio y persistencia**
• Añadir `UpdateNoteUseCase` y una operación de actualización en `NotesStore`; persistir la nota manteniendo `id`, `projectId`, `kind` y `createdAt`.
• El reemplazo del binario actualiza el adjunto asociado al mismo id en IndexedDB o en el BLOB de SQLite (HU-011). El adjunto existente no se elimina hasta confirmar que el nuevo archivo se guardó correctamente.
• Registrar `note.updated` en `ActivityStore`, con detalles redactados para secretos y sin contenido sensible.

**Estado:** ✅ implementada — acción de edición en cada tarjeta (también heredadas), formulario precargado por tipo con cancelar, reemplazo opcional de adjuntos validado por tipo y límite de 8 MB; `UpdateNoteUseCase` y `NotesStore.update` conservan id, tipo, origen y fecha, con restauración del adjunto si falla la persistencia. SQLite reemplaza el BLOB en transacción; la actividad se registra en el proyecto de origen y redacta el contenido de secretos.

---

### HU-018 – Sugerir tareas para un proyecto o subproyecto con IA

**Como** usuario del sistema,
**quiero** pedir al modelo de IA configurado sugerencias de tareas para un proyecto o subproyecto,
**para** convertir su objetivo y planificación en trabajo concreto.

**Decisiones de producto (cerradas el 2026-11-17):** disponible al crear tareas en proyectos hoja (HU-012) · contexto de notas consolidado desde el proyecto activo y todos sus ancestros · se incluyen notas y adjuntos, excepto las notas de tipo secreto · si un adjunto no es compatible con el proveedor, se avisa y el usuario puede continuar sin él · el modelo puede hacer preguntas de aclaración antes de proponer · el usuario revisa y selecciona las tareas, y confirma antes de crearlas.

**Criterios de Aceptación**

→ **Acceso y disponibilidad**
• Al crear tareas en un proyecto hoja aparece la acción "Suggest with AI"; no aparece en proyectos contenedores porque no admiten tareas.
• Se usa el proveedor y modelo configurados en HU-007. Si no hay modelo configurado, se explica el problema y se ofrece abrir AI settings.

→ **Contexto y pertinencia**
• El modelo recibe el objetivo del proyecto activo (título, descripción y fechas), los objetivos y fechas de sus ancestros, las tareas existentes del proyecto activo y la fecha actual.
• También recibe el contenido de las notas de texto y de los adjuntos del proyecto activo y de todos sus ancestros, según el alcance consolidado de HU-012.
• Las notas de tipo secreto se excluyen completamente del contexto enviado al modelo.
• Las tareas sugeridas son concretas, coherentes con el objetivo y la planificación del proyecto activo, están escritas en su idioma y no duplican tareas existentes ni otras sugerencias.
• Cada propuesta incluye título, nota o descripción breve y puntos válidos de HU-004. Se proponen como máximo 8 tareas; las seleccionadas se crean en "To do".

→ **Adjuntos no compatibles**
• Antes de generar propuestas, se informa qué adjuntos no puede procesar el proveedor.
• El usuario puede continuar sin esos adjuntos o cancelar la generación; los adjuntos compatibles permanecen en el contexto.

→ **Aclaraciones antes de proponer**
• Si el modelo detecta información insuficiente o ambigua, presenta preguntas concretas y espera las respuestas del usuario antes de generar sugerencias.
• El modelo puede pedir aclaraciones adicionales usando las respuestas anteriores; no presenta la lista final mientras queden dudas que impidan formular tareas alineadas al objetivo.
• El usuario puede cancelar el flujo durante las aclaraciones. No se crea ninguna tarea durante esta etapa.

→ **Revisión y creación**
• Las propuestas se muestran en un panel de revisión con selección individual; nada se crea automáticamente.
• El usuario puede confirmar la creación de las tareas seleccionadas. Cancelar o cerrar el panel no cambia el tablero.
• Las tareas seleccionadas se crean en el proyecto activo con sus títulos, notas y puntos sugeridos, y quedan registradas como tareas creadas según la actividad existente.
• Errores de conexión o del proveedor se muestran sin perder el contexto ni las respuestas ya ingresadas; se permite reintentar o cancelar.

**Criterios Técnicos**

→ **Contexto de IA**
• Extender el flujo de sugerencias de HU-007 con un caso de uso para tareas que reciba el proyecto hoja, sus ancestros, tareas existentes, notas no secretas, adjuntos compatibles y la fecha actual.
• Adaptar el contenido de los adjuntos a las capacidades del proveedor configurado. Los secretos no se incluyen en prompts, cargas de archivos ni solicitudes de aclaración.
• Deduplicar las propuestas contra títulos de tareas existentes y entre sí, limitar la respuesta a 8 y normalizar puntos a las opciones permitidas.

→ **Aclaraciones y persistencia**
• Representar el ciclo de generación como una conversación por turnos de preguntas y respuestas con el modelo configurado; la lista de tareas se presenta solo cuando el modelo no solicita más aclaraciones.
• Crear tareas seleccionadas mediante el flujo existente de `BoardStore` en el proyecto hoja activo; el modelo no escribe directamente en stores ni repositorios.
• Registrar errores de proveedor y de adjuntos en el panel de sugerencias sin crear tareas parciales.

**Estado:** ✅ implementada — "Suggest with AI" en la cabecera de proyectos hoja (oculto en contenedores); contexto = proyecto activo + ancestros + tareas existentes + notas consolidadas (secretos excluidos siempre) con adjuntos de texto extraídos y los no compatibles decididos antes de generar; conversación de aclaraciones por turnos (protocolo JSON `{"questions":[…]}` / `{"tasks":[…]}`, máx. 3 rondas) con reintento que conserva el contexto; panel de revisión con selección individual; creación vía `BoardStore.addTask` con actividad `task.created` normal. Extractor de adjuntos y parser puramente testeables.

---

### HU-019 – Localizar proyectos con notas y archivos adjuntos

**Como** usuario del sistema,
**quiero** ver rápidamente qué proyectos y subproyectos tienen notas y archivos adjuntos,
**para** encontrar esos elementos con facilidad.

**Decisiones de producto (cerradas el 2026-11-17):** los indicadores aparecen en el árbol de la sidebar · se muestran conteos separados de notas y archivos · cada proyecto cuenta sus elementos propios; los proyectos contenedores suman los de sus descendientes · el conteo de archivos incluye solo adjuntos de notas de imagen y documento, no archivos adjuntos a subtareas · al pulsar un conteo se abre Notes con el alcance y filtro correspondientes.

**Criterios de Aceptación**

→ **Indicadores del árbol**
• Cada nodo del árbol muestra conteos separados de notas y archivos cuando tenga elementos que contar.
• El conteo de notas incluye las notas propias del nodo y, en un contenedor, las notas propias de sus descendientes.
• El conteo de archivos incluye solo los adjuntos existentes en notas de imagen y documento dentro del mismo alcance; no cuenta archivos adjuntos a subtareas.
• Los contenedores suman cada nota y adjunto una sola vez. No se incluyen notas heredadas desde ancestros: cada elemento se atribuye al proyecto donde se creó.
• Los conteos se actualizan al crear o eliminar una nota, y al reemplazar o retirar un adjunto.

→ **Navegación a Notes**
• Al pulsar el conteo de notas, se abre Notes con las notas del nodo y, si es un contenedor, las de sus descendientes.
• Al pulsar el conteo de archivos, se abre Notes con el mismo alcance filtrado a notas de imagen y documento que tengan adjuntos.
• En la vista consolidada de un contenedor se identifica el proyecto de origen de cada nota. En un proyecto hoja se muestran sus notas propias, sin notas heredadas de ancestros.
• Si el nodo no tiene elementos del tipo correspondiente, no aparece un conteo interactivo para ese tipo.

→ **Privacidad y accesibilidad**
• Los indicadores muestran solo cantidades; no exponen títulos, contenido, nombres de archivos ni valores de secretos.
• Cada conteo tiene un nombre accesible que identifica el tipo y el proyecto asociado, y se puede activar con teclado.

**Criterios Técnicos**

→ **Cálculo y actualización**
• Derivar los conteos del árbol de proyectos y las notas existentes, atribuyendo notas y adjuntos a su `projectId` de origen.
• Calcular los totales de los contenedores a partir de sus nodos descendientes sin duplicar elementos heredados o repetidos.
• Actualizar los conteos desde los cambios ya emitidos por las operaciones de notas y adjuntos; no mantener una cifra persistida separada.

→ **Integración con Notes**
• Reutilizar la vista Notes con filtros de proyecto/descendientes y de notas con adjuntos de imagen/documento.
• Excluir los adjuntos de subtareas del cálculo y del filtro de archivos de esta historia.

**Estado:** ✅ implementada — conteos reactivos de notas y adjuntos por nodo con acumulación desde descendientes; los accesos abren Notes con el alcance y filtro correspondientes; acciones de proyecto en una franja inferior; nombres multilínea, padding uniforme e indentación compacta, limitada a tres niveles, en la sidebar.

---

### HU-020 – Importar tareas desde Excel/CSV con plantilla

**Como** usuario del sistema,
**quiero** poder importar tareas desde un Excel u otro formato, definiendo mis tareas en una plantilla,
**para** cargar de golpe un listado ya redactado y gestionar el avance de cada tarea por separado en el tablero.

**Decisiones de producto (cerradas el 2026-11-19):** formatos **.xlsx + CSV** · **plantilla descargable** desde la app · filas con **tareas + sus subtareas** · destino = **proyecto activo** · **todo-o-nada con añadir** (sin upsert) · acciones en la **cabecera del proyecto**.

**Criterios de Aceptación**

→ **Plantilla descargable**
• La cabecera del proyecto ofrece "Download template": genera `tasks-template.xlsx` con hoja **Tasks** (columnas: `Title`, `Note`, `Points`, `Column`, `Subtask Title`, `Subtask Points`, `Subtask Category`), una **fila de ejemplo** y una hoja **Instructions** con las reglas. También disponible en CSV (`tasks-template.csv`).
• Una fila = una tarea (si `Subtask Title` está vacío) o una subtarea de la tarea cuyo `Title` se repite en la fila. Una tarea con 3 subtareas = 4 filas (1 + 3), repitiendo `Title` y dejando los demás campos de tarea iguales.

→ **Validación (antes de tocar nada)**
• `Title` obligatorio por fila; `Points` vacío → 3 (default), inválido → rechazo; `Column` vacío → To do, valores válidos: `todo / in progress / done` (acepta también "In progress"/"Done" sin distinción de mayúsculas).
• Filas con el mismo `Title` se agrupan en **una** tarea; si los campos de la tarea (Note/Points/Column) difieren entre esas filas → rechazo por conflicto.
• Subtarea duplicada dentro de la misma tarea → rechazo. Máximo 500 filas por archivo.
• Errores siempre listados con el **número de fila** del archivo y nunca importan nada (todo-o-nada).

→ **Importación**
• Si la validación pasa, se muestra un resumen (N tareas, M subtareas) y, al confirmar, las tareas se **añaden** al proyecto activo en orden de aparición, sin modificar las existentes ni duplicarlas por coincidencia de título.
• Las subtareas se crean en orden de fila con su categoría, puntos y estado `todo`.
• La actividad registra **una única entrada resumen** (`task.imported`: "N tasks, M subtasks from tasks-template.xlsx"), no una por tarea (evita inundar el timeline).

→ **Formatos**
• `.xlsx`: la primera hoja (o la hoja `Tasks` si existe) es la fuente; `.csv`: delimitador auto-detectado (`,` o `;`), UTF-8, primera fila = encabezados.

**Criterios Técnicos**

→ **Librería y capas**
• `exceljs` para leer xlsx/csv y generar la plantilla (misma dependencia para ambos backends; todo en el renderer).
• Lógica pura en `src/app/application/task-import.model.ts` (parseo de filas + validación + agrupación) con specs; orquestación en `TaskImportStore` (señales: parsing, validación, importando, errores con fila).
• Persistencia vía los ports existentes: un `ImportTasksUseCase` añade tareas/subtareas a los arrays y guarda; `task.imported` se añade a `ACTIVITY_TYPES` + label en el pipe.

→ **UI**
• `project-header`: botones "Download template" e "Import tasks" (input file oculto `.xlsx,.csv`), junto a "Notes & history" / "Edit". El proyecto destino es el activo; en un contenedor el botón queda deshabilitado (los contenedores no tienen tareas).
• Diálogo de confirmación con el resumen N/M antes de aplicar; línea de estado con el resultado y errores por fila si el archivo fue rechazado.

**Estado:** ✅ implementada — plantilla descargable (xlsx con hojas Tasks+Instructions, y CSV), validación todo-o-nada con errores por número de fila (agrupación por título, conflictos, duplicados, tope 500 filas), importación al proyecto activo añadiendo sin duplicar, subtareas en orden con categoría, actividad resumen `task.imported`, botones "Download template"/"Import tasks" en la cabecera (deshabilitados en contenedores).

---

---

### HU-021 – Modo de medición por proyecto: puntos u horas

**Como** usuario del sistema,
**quiero** definir cómo se mide el esfuerzo de cada proyecto (puntos estilo scrum u horas),
**para** estimar tareas y subtareas en la unidad que mi equipo realmente usa y ver el avance en esa unidad.

**Decisiones de producto (cerradas el 2026-11-20):** unidad configurable **por proyecto** (campo nuevo en el formulario, `points` por defecto) · **unidad exclusiva** (un proyecto en horas solo muestra horas; uno en puntos solo puntos) · horas como **campo libre en pasos de 0.5 h** (mín. 0.5, máx. 500) · proyectos existentes quedan en puntos **sin conversión** de datos al cambiar de unidad.

**Criterios de Aceptación**

→ **Configuración**
• El formulario de proyecto (crear/editar) incluye "Measurement": Points / Hours; por defecto Points. Proyectos existentes sin el campo se leen como Points.
• Cambiar la unidad de un proyecto NO convierte números: las estimaciones existentes se mantienen y solo cambia la etiqueta (el usuario las ajusta); la actividad registra el cambio (`project.updated` con detalle Measurement).

→ **Unidad exclusiva**
• Proyecto en puntos: comportamiento actual (opciones 1/2/3/5/8/13, etiqueta "pts").
• Proyecto en horas: tareas y subtareas estiman en horas con pasos de 0.5 (0.5–500), etiqueta "h"; el selector de puntos no aparece en ningún lado del proyecto (tarjetas, editor, subtareas, modal de detalle).
• El avance (hero, tarjetas, barra de subtareas, summaries de la sidebar) se calcula y etiqueta en la unidad del proyecto.

→ **Coherencia en toda la app**
• La etiqueta de unidad ("pts"/"h") es correcta en: hero, tarjeta de tarea, chip de subtareas, modal de detalle, filas de subtarea, sidebar y timeline.
• La sugerencia por IA (HU-007/HU-018) adapta su instrucción de estimación a la unidad del proyecto (opciones Fibonacci en puntos; pasos de 0.5 h en horas).
• La plantilla de importación (HU-020) y la importación interpretan la columna `Points` como estimación en la unidad del proyecto destino.

**Criterios Técnicos**

→ **Dominio y persistencia**
• `Project` gana `measurement: 'points' | 'hours'` (`'points'` por defecto; helper `projectUnit(project)` y `isValidMeasurement`). Las entidades Task/Subtask mantienen su campo numérico de estimación (sin renombrar): la unidad vive en el proyecto y la UI la aplica.
• localStorage: `track-work-projects-v1` tolera registros sin `measurement` (→ points). SQLite: schema **v3** (`ALTER TABLE projects ADD COLUMN measurement TEXT DEFAULT 'points'`), mapeado en payloads y handler `projects:save`.
• Validación de estimación por unidad: puntos → opciones válidas (normalizadas como hoy); horas → múltiplos de 0.5 en [0.5, 500].

→ **UI**
• El punto-picker actual solo aplica a proyectos en puntos; en horas se usa un `number` input con `step="0.5"`, `min="0.5"`, `max="500"` (componente `hour-picker` o equivalente).
• Helper de presentación `unitLabel(project)` → `"pts" | "h"` usado por todos los pipes/labels (PointsPipe se vuelve unit-aware o se complementa).
• Los prompts de IA reciben la unidad y las reglas de estimación del proyecto.

**Estado:** ✅ implementada — `Project.measurement: 'points' | 'hours'` (default points, sin conversión al cambiar), selector en el formulario (subproyectos heredan la unidad del padre), unidad exclusiva en toda la UI (point-picker vs hour-picker de 0.5 h en [0.5, 500]), etiquetas "pts"/"h" en hero/tarjetas/chip/modal/sidebar, prompts de IA adaptados por unidad, importación Excel/CSV y plantilla interpretan la columna según el proyecto destino, timeline con unidad, actividad registra el cambio Measurement. Persistencia: localStorage tolerante + SQLite schema **v3** (`projects.measurement`).

---

### HU-022 – Agente ejecutor de tareas y subtareas (delegación a agente CLI)

**Como** usuario del sistema,
**quiero** un botón que lance un agente para realizar una tarea o subtarea, que obtenga el contexto de la actividad y pueda pedirle feedback cuando tenga dudas,
**para** que el trabajo se analice, planifique, ejecute y documente de forma asistida, cerrando la tarea con un resumen de lo realizado.

**Decisiones de producto (cerradas el 2026-12-04):** delegación a **agente CLI externo** (Claude Code y/o OpenCode, instalados y autenticados en la máquina) — no un runtime propio · **solo desktop** · flujo en fases **analizar → planificar → ejecutar → resumir** · aclaraciones **previas en la app** (patrón HU-018) + **dudas a mitad de ejecución** vía sesión reanudable del CLI · entregables como **notas Markdown + adjuntos** de la tarea · al terminar, la app muestra el resumen y marca la tarea como `done` (con confirmación del usuario) · **tareas y subtareas** por igual · contexto = actividad + proyecto + ancestros + notas consolidadas (sin secretos) + **material extra** que el usuario pegue/adjunte al lanzar + **directorio de trabajo** configurado por proyecto.

**Viabilidad (evaluación 2026-12-04):** ALTA vía orquestación del CLI desde el proceso principal (Electron = Node, `child_process`). No es viable construir un runtime agéntico propio con solo llamadas LLM en el alcance de la app.

**Criterios de Aceptación**

→ **Configuración previa**
• Cada proyecto (hoja) puede configurar su **directorio de trabajo** (ruta local del repo/carpeta donde el agente opera) y su **agente preferido** (Claude Code / OpenCode). Sin directorio configurado, el botón explica lo que falta y ofrece configurarlo.
• La app detecta si el CLI está instalado y autenticado; si no, muestra instrucciones de instalación/login.
• Alcance habilitado para tareas y subtareas (botón en la fila de subtarea y en la tarjeta/modal de tarea).

→ **Lanzamiento con feedback previo**
• Al pulsar "Run agent" se muestra el contexto que se enviará (tarea/subtarea, proyecto, ancestros, notas consolidadas sin secretos, subtareas hermanas) y un campo de **material extra** (texto pegado o adjuntos).
• Paso de **aclaraciones previas**: el agente (modo conversación del CLI o LLM configurado) puede hacer preguntas; el usuario responde en la app; las respuestas se incorporan al prompt final. El usuario puede saltarse las preguntas y lanzar directo.

→ **Ejecución y seguimiento**
• El proceso principal lanza el CLI en modo no interactivo (headless) con el contexto completo, en el directorio de trabajo, y transmite el progreso (la app muestra estados: analizando / planificando / ejecutando / generando entregables).
• El plan que produce el agente se muestra en la tarea; opción de crearlo como **subtareas** reales para seguir su avance por separado.
• Si el agente se bloquea, reporta el blocker: la app lo muestra y permite **responder y reanudar la sesión** (resume del CLI con la respuesta del usuario). El usuario puede cancelar en cualquier momento (termina el proceso; la tarea queda intacta).

→ **Cierre**
• Al terminar: el agente entrega un **resumen** de lo realizado y los archivos que generó/modificó; la app crea una **nota Markdown resumen** en la tarea (con los archivos listados) y adjunta los entregables generados (hasta el límite de 8 MB por adjunto).
• Con confirmación del usuario, la tarea/subtarea pasa a `done` y la actividad registra la ejecución del agente (`task.agent-run`, entrada resumen con duración y entregables).

**Criterios Técnicos**

→ **Orquestación**
• Nuevo port `AgentRunnerPort` en dominio; implementación Electron con `child_process.spawn` del CLI (`claude -p … --output-format stream-json` / `opencode run …`, según agente elegido; flags exactas a verificar en implementación) en el directorio de trabajo del proyecto.
• Sesiones reanudables para el feedback a mitad de ejecución (resume por id de sesión del CLI); cancelación = kill del proceso + estado conservado.
• El stream de salida se parsea para extraer: fase actual, blockers/preguntas, archivos tocados y resumen final. Nada se escribe directo en stores/repos desde el proceso: los resultados entran por el renderer vía los ports (nota + adjuntos + status + actividad).

→ **Seguridad y límites**
• El prompt de lanzamiento prohíbe acciones fuera del directorio de trabajo; el CLI corre con los permisos/allowlist propios de la herramienta (documentar la configuración recomendada de permisos).
• Timeout configurable por ejecución; los procesos zombis se terminan al cerrar la app.

**Estado:** ✅ **implementada (Fases 1–3)** — Fase 1: config por proyecto (directorio + CLI) en `meta` de SQLite/localStorage sin cambio de esquema, detección de CLI, lanzamiento headless (`claude --print --output-format stream-json` / `opencode run --format json`, args en array, sin shell) con timeout 15 min y cancelación con kill del árbol de procesos, prompt con contexto + material extra + Q&A previa (secretos jamás salen de la app), nota Markdown de resumen con entregable adjunto (≤8 MB, path-traversal guard), confirmación → `done`, actividad `task/subtask.agent-run`. Fase 2: sesión reanudable — al terminar con `## Blockers`, la app muestra las preguntas y continúa la MISMA sesión CLI con tus respuestas (máx. 5 rondas; fallback a corrida nueva re-incluyendo blockers si el CLI no da sesión). Fase 3: streaming de stdout en vivo con detección de fase (analyzing/planning/executing/summarizing) y `## Plan` → subtareas reales con una entrada de actividad resumen. Solo desktop; requiere CLI instalado/autenticado y directorio de trabajo configurado por proyecto.

### HU-023 – Ejecución en segundo plano y progreso legible del agente

**Como** usuario que delega trabajo a un agente,
**quiero** que el agente siga trabajando al cerrar la ventana de ejecución, poder iniciar otra actividad mientras corre y ver un resumen legible de lo que está haciendo,
**para** no quedar bloqueado esperando y entender el avance sin leer logs técnicos del CLI.

**Decisiones de producto (cerradas el 2026-12-07):** un proyecto puede tener **varios runs simultáneos** (registry por run, no un único estado global) · cerrar el modal **no cancela**: el run continúa en segundo plano · un **dock flotante** (“Agent activity”) muestra los runs en curso y los que esperan revisión, con Stop/Dismiss y reapertura del resumen · al mandar a segundo plano desde el detalle de la tarea se cierra también el detalle, porque los `<dialog>` viven en el *top layer* y taparían el dock · el progreso se muestra como **timeline de acciones humanas** (leyendo/editando/ejecutando/buscando/planificando) y el log JSONL queda detrás de un toggle “Technical log”.

**Criterios de Aceptación**

→ **Segundo plano**
• Se puede cerrar el modal durante la ejecución (“Continue in background” o Escape) sin detener el proceso; el dock aparece al instante con el run activo.
• Con el run en segundo plano se puede navegar, abrir otra tarea y **lanzar un segundo agente**; ambos aparecen con su propio estado, tiempo transcurrido y acciones.
• “Stop” detiene únicamente el run seleccionado; los demás siguen intactos.
• Al terminar en segundo plano, el run queda como **Done — review** / **Needs answers** / **Failed** hasta que el usuario lo abra, importe el resumen y lo cierre; “Dismiss” quita los runs terminados.
• Al salir de la app se terminan todos los procesos hijos (incluidos los de runs en segundo plano).

→ **Progreso legible**
• Mientras corre, la UI muestra la fase actual (analizando/planificando/ejecutando/generando entregables), el CLI, el directorio y el tiempo transcurrido.
• El timeline traduce los eventos del CLI a acciones: “Reading src/app/button.ts”, “Editing …”, “Running npm test”, “Searching for “…””, “Updating the plan”, con contador para acciones consecutivas repetidas (×N).
• El log técnico JSONL sigue disponible bajo demanda (no por defecto).
• La detección de fase prioriza las acciones de herramienta sobre el texto del asistente (una frase posterior a una edición no vuelve a “analizando”).

**Criterios Técnicos**

• `AgentRunStore` pasa a ser un registry: `runs` (snapshots inmutables), `focusedId` para la API single-run existente, `activeRuns`/`reviewRuns`, `start()` que devuelve el id **sincrónicamente** y `launch()` que espera el final (compatibilidad).
• Cada run guarda su `target` (proyecto, tarea/subtarea, asunto, directorio, CLI), permitiendo cerrar el resumen aunque la tarea se haya borrado.
• El streaming sigue por `runId` de CLI (IPC `agent:output`), con log acotado a 200 líneas y timeline a 120 acciones; ninguna escritura de stores desde el proceso principal.
• Nuevo módulo puro `agent-activity.ts` (parseo tolerante de claude `assistant/tool_use` y opencode `tool/text`, dedupe y fallback a texto plano) con pruebas unitarias.
• El dock (`agent-activity-dock`) se monta en la página del tablero, fuera de los diálogos; las carreras de cierre se evitan con el output `detached` del modal de ejecución.
• El parser de actividad ignora hooks, tool results y eventos de paso; sólo traduce lo que aporta información al usuario.

**Estado:** ✅ **implementada (2026-12-07)** — registry multi-run con `start()`/`launch()`/`focus()`/`dismiss()`, dock flotante con chip (“Agent working…”, “N agents working…”, “N runs to review”), panel con estado/tiempo/Stop/Dismiss y reapertura del run, timeline amigable con iconos y contador, fase derivada de la actividad (fallback al log), log técnico opt-in, cierre del detalle al pasar a segundo plano y limpieza de procesos al salir. Solo desktop.
