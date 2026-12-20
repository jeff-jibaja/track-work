# Guía de uso real (TrackWork Desktop)

Recorrido verificado de punta a punta con un requerimiento real de Efitec
(Sprint 24 · `SINIESTROS-1069` · “Documentos | Visualizar checklist de documentos
requeridos”) sobre los tres repos de Vida Ley.

> **Solo desktop.** El agente ejecutor necesita el shell de Electron para lanzar
> CLIs locales; en el navegador la función aparece deshabilitada.

## 1. Requisitos

- TrackWork instalado (`release/TrackWork-*.dmg`) y abierto.
- El CLI elegido instalado y autenticado en el `PATH`:
  - Claude Code: `claude --version` y sesión iniciada.
  - OpenCode: `opencode --version`.
- Un modelo de IA configurado si vas a usar “Suggest with AI” (el agente CLI no
  usa esa clave).

## 2. Proyecto, tarea y subtarea

1. **Sidebar → New project**: crea el proyecto (p. ej. “Sprint 24”).
2. En el tablero, **Add task**: “Siniestros”.
3. Abre la tarea (**Open subtasks**) → **Add subtask**:
   `SINIESTROS-1069 · Visualizar checklist de documentos requeridos en Documentos`.
4. Añade una **nota de texto** con el requerimiento y adjunta el `.doc` original
   si lo tienes. El agente recibe las notas de texto consolidadas; **los adjuntos
   y secretos no se envían al modelo**.

## 3. Configurar la IA (opcional)

**Sidebar → AI settings**: proveedor, endpoint, API key y modelo. Para Zhipu el
endpoint es `https://open.bigmodel.cn/api/paas/v4` y el modelo de prueba
`glm-4.5-flash`. Las llamadas salen por el proceso principal de Electron, así que
no dependen de CORS; ese proxy solo acepta URLs del endpoint configurado para el
proveedor activo y añade la clave desde el proceso principal. En la app de
escritorio la clave se guarda en la base cifrada y nunca se devuelve al renderer:
si editas el modal, deja el campo vacío para conservarla (cambiarla de origen
exige introducirla de nuevo).

## 4. Configurar el agente del proyecto

En el detalle de la tarea → **Agent settings** (o desde el modal de ejecución):

- **Working directory**: la carpeta donde opera el agente. Para Vida Ley:
  `/Volumes/work/Developer/work/Efitec/Copia de Vida Ley`.
- **CLI agent**: `claude` u `opencode`.
- **Auto-approve**: desactivado por defecto; sin él el agente solo puede leer.
  Actívalo para que pueda crear y editar archivos en el working directory.
- **Allow shell commands (Bash)**: desactivado por defecto. Solo se habilita si
  Auto-approve está activo; concede `Bash` en Claude y `--auto` en OpenCode
  (OpenCode sin `--auto` usa los permisos de `opencode.json` del proyecto). No
  lo actives si la tarea o sus notas pudieron ser escritas por otra herramienta
  (p. ej. un agente externo vía MCP): el contenido de la tarea se envía al
  prompt dentro de bloques `UNTRUSTED_DATA` y debe tratarse solo como datos.

## 5. Lanzar el agente

1. Botón **Run agent** en la tarea o en la fila de la subtarea.
2. Revisa el contexto que se enviará (proyecto + ancestros + notas + subtareas
   hermanas) y pega **material extra** si hace falta (p. ej. el texto del
   requerimiento).
3. Aclaraciones previas opcionales.
4. **Run agent**. Mientras corre verás la fase y un **timeline legible**
   (“Reading …”, “Editing …”, “Running …”, “Updating the plan”) en lugar del
   JSONL; el log técnico queda en **Technical log**.
5. **Continue in background** cierra la ventana sin detener el agente. El dock
   flotante muestra el progreso y puedes lanzar otra tarea/agente; cada run
   conserva su estado.
6. **Stop run** detiene solo ese proceso.

## 6. Cierre

- Al terminar sin bloqueos, TrackWork crea una nota
  `Agent summary — <tarea>` con el resumen, los archivos tocados y el primer
  entregable adjunto (≤ 8 MB).
- Con **Mark as done** la tarea/subtarea pasa a `done` y se registra una entrada
  de actividad (`task/subtask.agent-run`).
- Si el agente termina con `## Blockers`, responde en el modal y **Continue
  agent** reanuda la misma sesión del CLI (máx. 5 rondas).
- Los runs terminados en segundo plano quedan en el dock como **Done — review**,
  **Needs answers** o **Failed** hasta que los revises o los descartes.

## 7. Problemas reales encontrados y corregidos

| Bug | Síntoma | Causa | Solución |
| --- | --- | --- | --- |
| #1 | “Could not reach the provider” con la clave válida | CORS: los proveedores no devuelven cabeceras para `fetch` desde el renderer | Proxy `request:postJson` en el proceso principal |
| #2 | El agente decía “DONE” sin escribir nada | Los runs headless no pueden aceptar permisos; `claude` denegaba Write/Edit/Bash en silencio | Opt-in por proyecto: `--permission-mode acceptEdits --allowedTools Read,Edit,Write,Glob,Grep` y `--auto`/`Bash` solo con **Allow shell commands** |
| #3 | “This project has no agent configuration yet” tras guardar | `agent-config:get` recibía el JSON como string y lo validaba como objeto | Parsear el JSON antes de validar |
| #4 | `claude exited with code 1` con el prompt correcto | `--allowedTools` es variádico y se tragaba el prompt final | Enviar el prompt por `stdin` (`promptViaStdin`) |
| HU-023 | No se podía hacer otra cosa mientras corría | Estado global de un solo run y modal bloqueante | Registry multi-run + dock de actividad + timeline amigable |

## 8. Límites conocidos

- Windows: bloqueado por `@journeyapps/sqlcipher` (binarios solo darwin/linux).
- App sin firma en la build local: en macOS, clic derecho → **Open** la primera
  vez. La build firmada/notarizada requiere certificado Apple y se documenta en
  `docs/firma-macos.md`.
- Sin auto-update.
- El agente depende del CLI y de su cuota: un `429` del proveedor no es un bug
  de TrackWork.
