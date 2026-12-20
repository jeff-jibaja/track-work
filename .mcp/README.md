# TrackWork MCP Server

MCP (Model Context Protocol) server for external control of the TrackWork app.
It lets external agents (Claude Code and others) inspect and extend
projects/tasks without an in-app agent.

This is a **real, running server**, implemented in `electron/mcp-server.ts`
with the official `@modelcontextprotocol/sdk`, using the Streamable HTTP
transport. It starts automatically with the Electron main process (see
`electron/main.ts`, right after the database opens) and is registered as a
project-level MCP server in `.mcp.json` at the repo root, so it shows up in
Claude Code's `/mcp` whenever this project is open.

There is no separate manifest to keep in sync — tool/resource schemas live
next to their implementation in `electron/mcp-server.ts` (Zod schemas), which
is the single source of truth.

## Endpoint

```
http://127.0.0.1:5177/mcp
```

Bound to `127.0.0.1` only, with DNS-rebinding/Host-header protection from the
SDK's `createMcpExpressApp()`. Override the port with `TRACKWORK_MCP_PORT`.
The server only starts while the TrackWork Electron app is running
(`npm run electron:dev` or `npm run electron:start`) — if the app is closed,
`/mcp` in Claude Code will show it as disconnected, which is expected.

## Resources

| URI | Description |
|---|---|
| `trackwork://projects` | All projects (id, title, description, dates, parentId, measurement). `parentId` set means the project is a subproject. |
| `trackwork://tasks` | All tasks across every project (id, projectId, title, note, status, points). `note` is the task detail as Markdown. |
| `trackwork://subtasks` | All subtasks across every task (id, projectId, taskId, title, points, dates, category, status, position). |
| `trackwork://task-results` | Append-only work log of every task (id, projectId, taskId, body, createdAt), newest first. |
| `trackwork://ai-suggestions` | Whether an AI provider is configured + its model — never the API key. |
| `trackwork://app-status` | `{ running, version }`. |

## Tools

| Tool | Status | Notes |
|---|---|---|
| `get-status` | Fully working | Real app + AI status from the open database. |
| `create-project` | Fully working | Inserts a project; with `parentId` it creates a subproject. Subprojects require both dates, an ordered window inside the parent, and a parent with no tasks of its own. |
| `update-project` | Fully working | Edits `title`, `description` (Markdown), `startDate`, `endDate` (`null` = open ended) and/or `measurement`. Refuses to shrink a window outside its subprojects. |
| `delete-project` | Fully working | Removes the project subtree deepest-first (subprojects, tasks, subtasks, results, notes, attachments, activity, alerts). Destructive: two-phase, first call returns `confirmation_required` + token. |
| `create-task` | Fully working | Inserts a real row into `tasks`; returns an error (not a fake success) on an invalid `projectId`. Accepts an optional Markdown `note` (task details). |
| `update-task` | Fully working | Edits `title`, `note` (Markdown task details), `status` (`todo`/`progress`/`done`) and/or `points` of an existing task. |
| `delete-task` | Fully working | Removes a task; its subtasks cascade in SQLite. Destructive: two-phase. |
| `move-task` | Fully working | Reassigns a task to another project (and keeps its results' project reference in sync). |
| `create-subtask` | Fully working | Breaks a task into a subtask (category, status, points, optional dates). Positions append at the end. |
| `update-subtask` | Fully working | Edits title, points, category, status, dates, position, or moves it to another task (`taskId`). |
| `delete-subtask` | Fully working | Removes one subtask; its attachments cascade. Destructive: two-phase. |
| `add-task-result` | Fully working | Appends a result entry (what was done / touched) to a task, max 2000 chars. |
| `list-task-results` | Fully working | Reads the results of one task, newest first. |
| `delete-task-result` | Fully working | Deletes one result entry. Destructive: two-phase. |
| `suggest-tasks` | Status-only | Reports whether AI is configured. Does not actually call an AI provider yet — that logic lives in the renderer (`project-ai-suggestions.store`) and isn't reachable from the main process. |
| `open-ai-settings` | Partial | Focuses the TrackWork window. Does not yet open the AI Settings modal itself (no IPC wired for that). |

## Live updates

Every write tool broadcasts a `workspace:changed` invalidation to the open
window; the renderer re-reads only the affected tables and re-hydrates the
board (`WorkspaceSyncService`, ~60 ms debounce). An agent's `create-project`,
`create-task`, `update-task`, `delete-task`, `create-subtask` or
`add-task-result` shows up in the UI immediately — no restart.

This matters beyond cosmetics: the renderer caches rows in memory, so without
the invalidation its next save (`replaceAll`) would consider the agent-created
rows "missing" and delete them.

## Client setup

The server lives inside the desktop app, so **the app must be running** for
`/mcp` to connect. Register it once per client/scope:

```bash
# Claude Code (any project)
claude mcp add --transport http --scope user trackwork http://127.0.0.1:5177/mcp

# OpenCode (global config)
opencode mcp add trackwork --url http://127.0.0.1:5177/mcp --global

# Codex (global config.toml)
codex mcp add trackwork --url http://127.0.0.1:5177/mcp
```

All three were verified connected against a running app (`claude mcp list`,
`opencode mcp list`, `codex mcp get trackwork`), including a real
`get-status` call from OpenCode.

Agents load `tools/list` **when the session starts**. After updating the app
(or this server), start a new agent session or reconnect the server in the
client, otherwise the old tool list is still cached and the agent may claim a
tool "does not exist" even though it does.

The server also sends `instructions` on `initialize` telling the model that
`update-task` with `status: "done"` completes a card, so it never asks the
user to move cards by hand, that `create-task`/`update-task` accept the task
detail as a Markdown `note`, that projects and subtasks can be created (with
the subproject window rules), and that `add-task-result` records what it did
so each card keeps a clear work history.

## Security

- **Optional bearer auth:** by default the server is localhost-only for
  compatibility with existing clients. Enable auth with
  `TRACKWORK_MCP_TOKEN=<token>`, or with `TRACKWORK_MCP_AUTH=required` to
  generate/read `<userData>/mcp-token` (0600). When enabled, `/mcp` requires
  `Authorization: Bearer <token>` (HTTP 401 + `WWW-Authenticate` otherwise).
  Clients can pass it in `.mcp.json`:
  `"headers": { "Authorization": "Bearer ${TRACKWORK_MCP_TOKEN}" }`.
- **Two-phase destructive tools:** `delete-project`, `delete-task`,
  `delete-subtask` and `delete-task-result` never delete on the first call.
  They answer `status: "confirmation_required"` with a single-use token valid
  for 2 minutes, bound to that tool and those exact arguments. Repeat the same
  call with `confirmationToken` only after the user confirms.
- **Rate limit:** 120 requests per sliding minute per process (HTTP 429 with a
  JSON-RPC error when exceeded), so a runaway agent loop cannot hammer the DB.
- **Audit trail:** every `tools/call` appends one line to
  `userData/mcp-audit.jsonl` (`at`, `tool`, `requestId`, `received` /
  `rate-limited` / `unauthorized`). Tool arguments and payloads are never
  logged.
- AI provider credentials (`apiKey`, `baseUrl`) are **never** read by the MCP
  server — only the active provider name and model are exposed.
- Notes are deliberately **not** exposed as tools or resources: their bodies
  are where users keep secrets, and an agent must not be able to read them.

## Tested

`electron/mcp-server.ts` was smoke-tested end-to-end against a disposable
temp SQLite database (not real app data): MCP `initialize`, `tools/list`,
`resources/list`, `resources/read`, and `tools/call` for `get-status`,
project/subproject creation (including the missing-end-date, out-of-parent and
parent-holds-tasks error paths), tasks, subtasks (including the half-dates
error path), project window shrinking and the two-phase destructive flow
(`confirmation_required` token, then the confirmed subtree deletion) — all
verified over real HTTP using the compiled module under Electron's Node, not
mocks.
