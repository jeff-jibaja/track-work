/**
 * TrackWork MCP server (external agent control).
 *
 * Exposes a small set of read-only resources and tools over MCP's Streamable
 * HTTP transport so external agents (Claude Code, etc.) can inspect and
 * extend the data in the currently running TrackWork app. One `McpServer` +
 * `StreamableHTTPServerTransport` pair is created per request (the SDK's
 * documented stateless pattern) since every tool here is a one-shot DB
 * read/write with no need for session state.
 *
 * AI provider credentials (`providers[...].apiKey`) are never read by this
 * module — only the active provider name and model are surfaced, matching
 * the "no secrets over MCP" intent documented in `.mcp/README.md`.
 */
import { randomUUID } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { DesktopDatabase } from './database';
import type { WorkspaceScopePayload } from './bridge-model';
import { DeletionConfirmationStore } from './mcp-confirmation';
import { isAuthorizedMcpHeader } from './mcp-auth';

export const MCP_SERVER_NAME = 'trackwork-mcp';
export const MCP_SERVER_VERSION = '0.5.0';

/**
 * Sent on `initialize`; clients surface it to the model as the server's
 * usage notes. It exists because an agent once told the user to move cards
 * by hand while `update-task` was already available.
 */
const MCP_INSTRUCTIONS = [
  'TrackWork is a local kanban. Projects contain tasks, and every task sits in one board column: todo, progress or done.',
  'Projects can be nested: a project with parentId is a subproject, gets its own tasks, and must fit inside its parent window (start and end required).',
  'Read with the trackwork://projects, trackwork://tasks, trackwork://subtasks and trackwork://task-results resources.',
  'Write with create-project, update-project, delete-project, create-task, update-task, delete-task, move-task, create-subtask, update-subtask, delete-subtask, add-task-result and delete-task-result.',
  "To move a card between columns or mark work as completed, call update-task with status 'todo' | 'progress' | 'done'.",
  'A project description and a task note are Markdown: headings, lists, checklists, tables, code and links.',
  'When you finish work on a task, call add-task-result with what you did, what you touched and the next step; list-task-results reads the history back.',
  'Subproject rules are enforced: both dates are required, the end must be on or after the start, the window must fit inside the parent, and a project that still holds tasks cannot become a container (move its tasks to the new subproject first).',
  'delete-project is destructive and cascades to everything inside it; confirm with the user before calling it.',
  'Destructive tools (delete-project, delete-task, delete-subtask, delete-task-result) are two-phase: the first call returns status "confirmation_required" with a single-use token valid for 2 minutes. Only after the user confirms, repeat the SAME call with the SAME arguments plus confirmationToken to execute it.',
  'Writes reach the running app immediately (live invalidation), so never ask the user to move or complete cards by hand.',
].join(' ');
export const DEFAULT_MCP_PORT = 5177;

/** Hard cap per sliding minute; protects the local API from runaway loops. */
export const MCP_RATE_LIMIT_PER_MINUTE = 120;
export const MCP_RATE_LIMIT_WINDOW_MS = 60_000;

/** Minimal audit trail of tool calls (never tool arguments or payloads). */
export interface McpAuditEntry {
  readonly at: string;
  readonly tool: string;
  readonly requestId: string | number | null;
  readonly outcome: 'received' | 'rate-limited' | 'unauthorized';
}

/**
 * Shared across requests because the server is built per POST: a token minted
 * by one HTTP request must be consumable by the next one.
 */
const deletionConfirmations = new DeletionConfirmationStore();

export interface McpServerContext {
  readonly getDb: () => DesktopDatabase;
  readonly getAppVersion: () => string;
  /**
   * Broadcasts an invalidation to the open windows after an MCP write.
   * Without it the renderer keeps its in-memory cache and the UI looks stale
   * until the app is restarted.
   */
  readonly notifyWorkspaceChanged: (scopes: readonly WorkspaceScopePayload[]) => void;
  /** Brings the main TrackWork window to the foreground, if one exists. */
  readonly focusMainWindow: () => void;
  /**
   * Optional audit sink: one line per `tools/call` (tool name + request id,
   * never arguments). The desktop app appends it to `userData/mcp-audit.jsonl`.
   */
  readonly logMcpCall?: (entry: McpAuditEntry) => void;
  /**
   * Optional bearer token: when present, `/mcp` requires
   * `Authorization: Bearer <token>`. Absent keeps the localhost-only mode for
   * existing clients.
   */
  readonly requiredAuthToken?: string;
}

export interface McpServerHandle {
  readonly port: number;
  close(): Promise<void>;
}

interface ProjectRow {
  id: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string | null;
  parentId: string | null;
  measurement: string;
  createdAt: string;
}

interface TaskRow {
  id: string;
  projectId: string;
  title: string;
  note: string;
  status: string;
  points: number;
}

interface AiSettingsRow {
  active: string;
  providers: string;
}

interface TaskResultRow {
  id: string;
  projectId: string;
  taskId: string;
  body: string;
  createdAt: string;
}

interface SubtaskRow {
  id: string;
  projectId: string;
  taskId: string;
  title: string;
  points: number;
  startDate: string | null;
  endDate: string | null;
  category: string;
  status: string;
  position: number;
}

interface AiStatus {
  readonly configured: boolean;
  readonly active: string | null;
  readonly model: string | null;
}

async function loadProjects(db: DesktopDatabase): Promise<ProjectRow[]> {
  const rows = (await db.all(
    `SELECT id, title, description, start_date AS startDate,
            end_date AS endDate, parent_id AS parentId,
            measurement, created_at AS createdAt FROM projects`,
  )) as unknown as ProjectRow[];
  return rows.map((row) => ({ ...row, measurement: row.measurement ?? 'points' }));
}

async function loadTasks(db: DesktopDatabase, projectId?: string): Promise<TaskRow[]> {
  const rows = (
    projectId
      ? await db.all(
          `SELECT id, project_id AS projectId, title, note, status, points FROM tasks WHERE project_id = ?`,
          projectId,
        )
      : await db.all(`SELECT id, project_id AS projectId, title, note, status, points FROM tasks`)
  ) as unknown as TaskRow[];
  return rows.map((row) => ({ ...row, points: Number(row.points) }));
}

async function loadTaskResults(
  db: DesktopDatabase,
  taskId?: string,
): Promise<TaskResultRow[]> {
  const rows = (
    taskId
      ? await db.all(
          `SELECT id, project_id AS projectId, task_id AS taskId, body, created_at AS createdAt
           FROM task_results WHERE task_id = ? ORDER BY created_at DESC`,
          taskId,
        )
      : await db.all(
          `SELECT id, project_id AS projectId, task_id AS taskId, body, created_at AS createdAt
           FROM task_results ORDER BY created_at DESC`,
        )
  ) as unknown as TaskResultRow[];
  return rows.map((row) => ({ ...row, body: String(row.body) }));
}

async function loadSubtasks(db: DesktopDatabase, taskId?: string): Promise<SubtaskRow[]> {
  const rows = (
    taskId
      ? await db.all(
          `SELECT id, project_id AS projectId, task_id AS taskId, title, points,
                  start_date AS startDate, end_date AS endDate, category, status, position
           FROM subtasks WHERE task_id = ? ORDER BY position`,
          taskId,
        )
      : await db.all(
          `SELECT id, project_id AS projectId, task_id AS taskId, title, points,
                  start_date AS startDate, end_date AS endDate, category, status, position
           FROM subtasks ORDER BY project_id, task_id, position`,
        )
  ) as unknown as SubtaskRow[];
  return rows.map((row) => ({
    ...row,
    points: Number(row.points),
    position: Number(row.position),
  }));
}

/** Active provider + model only — `apiKey`/`baseUrl` never leave the process. */
async function loadAiStatus(db: DesktopDatabase): Promise<AiStatus> {
  const row = (await db.get('SELECT active, providers FROM ai_settings WHERE id = 1')) as
    | AiSettingsRow
    | undefined;
  if (!row) {
    return { configured: false, active: null, model: null };
  }
  const providers = JSON.parse(row.providers) as Record<string, { model?: string; apiKey?: string }>;
  const activeConfig = providers[row.active];
  return {
    configured: Boolean(activeConfig && activeConfig.apiKey),
    active: row.active || null,
    model: activeConfig?.model ?? null,
  };
}

function jsonResult(value: unknown, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {}),
  };
}

type DeletableTool =
  | 'delete-project'
  | 'delete-task'
  | 'delete-subtask'
  | 'delete-task-result';

/**
 * Two-phase guard for destructive tools: without a token it mints one and
 * returns the `confirmation_required` payload; with a valid token it returns
 * `null` so the handler can perform the deletion.
 */
function requireDeletionConfirmation(
  tool: DeletableTool,
  args: Readonly<Record<string, unknown>>,
  summary: string,
  confirmationToken: string | undefined,
): ReturnType<typeof jsonResult> | null {
  if (!confirmationToken) {
    const { token, expiresInSeconds } = deletionConfirmations.create(tool, args, summary);
    return jsonResult({
      status: 'confirmation_required',
      token,
      summary,
      expiresInSeconds,
      hint:
        'Confirm with the user, then repeat the same call with the same ' +
        'arguments plus confirmationToken.',
    });
  }
  const check = deletionConfirmations.consume(confirmationToken, tool, args);
  if (!check.ok) {
    return jsonResult({ status: 'error', error: check.reason }, true);
  }
  return null;
}

/**
 * Dates are local `YYYY-MM-DD` days, exactly like the domain model in `src/`:
 * routing them through UTC would shift a window by one day for half the world.
 * Copied (not imported) because the Electron build has its own rootDir.
 */
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Subtask vocabularies mirrored from `src/app/domain/entities/subtask.model.ts`. */
const SUBTASK_CATEGORIES = ['analysis', 'development', 'qa', 'implementation', 'design', 'ops'] as const;
const SUBTASK_STATUSES = ['todo', 'in-progress', 'blocked', 'done'] as const;
const DEFAULT_SUBTASK_CATEGORY = 'development';
const DEFAULT_SUBTASK_STATUS = 'todo';

function localToday(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Window rules shared by create/update: valid days, ordered, and inside the
 * parent when the project is a subproject.
 */
async function validateProjectWindow(
  db: DesktopDatabase,
  window: {
    readonly parentId: string | null;
    readonly startDate: string;
    readonly endDate: string | null;
  },
): Promise<string | null> {
  if (!ISO_DAY.test(window.startDate)) {
    return 'Dates must use YYYY-MM-DD.';
  }
  if (window.endDate !== null && !ISO_DAY.test(window.endDate)) {
    return 'Dates must use YYYY-MM-DD.';
  }
  if (window.endDate !== null && window.endDate < window.startDate) {
    return 'The end date must be on or after the start date.';
  }
  if (!window.parentId) {
    return null;
  }

  const parent = (await db.get(
    'SELECT start_date AS startDate, end_date AS endDate FROM projects WHERE id = ?',
    window.parentId,
  )) as { readonly startDate: string; readonly endDate: string | null } | undefined;
  if (!parent) {
    return `Parent project not found: ${window.parentId}`;
  }
  if (window.endDate === null) {
    return 'A subproject needs an end date.';
  }
  if (window.startDate < parent.startDate) {
    return `The subproject starts before its parent (${parent.startDate}).`;
  }
  if (parent.endDate !== null && window.endDate > parent.endDate) {
    return `The subproject ends after its parent (${parent.endDate}).`;
  }
  return null;
}

/** Whether a project still owns tasks (it cannot become a container then). */
async function holdsTasks(db: DesktopDatabase, projectId: string): Promise<boolean> {
  const row = (await db.get(
    'SELECT count(*) AS total FROM tasks WHERE project_id = ?',
    projectId,
  )) as { readonly total: number | string } | undefined;
  return Number(row?.total ?? 0) > 0;
}

/**
 * Subtask dates are optional, but never half-set: a start without an end (or
 * the other way round) would make the checklist bar meaningless, and an end
 * before its start would render backwards.
 */
function validateSubtaskDates(startDate: string | null, endDate: string | null): string | null {
  if (startDate !== null && !ISO_DAY.test(startDate)) {
    return 'Dates must use YYYY-MM-DD.';
  }
  if (endDate !== null && !ISO_DAY.test(endDate)) {
    return 'Dates must use YYYY-MM-DD.';
  }
  if ((startDate === null) !== (endDate === null)) {
    return 'Pass both dates or neither: a subtask cannot have only one end of its range.';
  }
  if (startDate !== null && endDate !== null && endDate < startDate) {
    return 'The end date must be on or after the start date.';
  }
  return null;
}

function buildServer(ctx: McpServerContext): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
    { instructions: MCP_INSTRUCTIONS },
  );

  server.registerResource(
    'projects',
    'trackwork://projects',
    { title: 'TrackWork projects', description: 'All projects', mimeType: 'application/json' },
    async (uri) => ({
      contents: [
        { uri: uri.toString(), mimeType: 'application/json', text: JSON.stringify(await loadProjects(ctx.getDb())) },
      ],
    }),
  );

  server.registerResource(
    'tasks',
    'trackwork://tasks',
    { title: 'TrackWork tasks', description: 'All tasks across every project', mimeType: 'application/json' },
    async (uri) => ({
      contents: [
        { uri: uri.toString(), mimeType: 'application/json', text: JSON.stringify(await loadTasks(ctx.getDb())) },
      ],
    }),
  );

  server.registerResource(
    'task-results',
    'trackwork://task-results',
    {
      title: 'TrackWork task results',
      description: 'Append-only work log of every task, newest first',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.toString(),
          mimeType: 'application/json',
          text: JSON.stringify(await loadTaskResults(ctx.getDb())),
        },
      ],
    }),
  );

  server.registerResource(
    'subtasks',
    'trackwork://subtasks',
    {
      title: 'TrackWork subtasks',
      description: 'All subtasks with their task, project, category and status',
      mimeType: 'application/json',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.toString(),
          mimeType: 'application/json',
          text: JSON.stringify(await loadSubtasks(ctx.getDb())),
        },
      ],
    }),
  );

  server.registerResource(
    'ai-suggestions',
    'trackwork://ai-suggestions',
    { title: 'AI suggestions status', description: 'Whether AI is configured, without credentials', mimeType: 'application/json' },
    async (uri) => ({
      contents: [
        {
          uri: uri.toString(),
          mimeType: 'application/json',
          text: JSON.stringify({ ...(await loadAiStatus(ctx.getDb())), suggestions: [] }),
        },
      ],
    }),
  );

  server.registerResource(
    'app-status',
    'trackwork://app-status',
    { title: 'TrackWork app status', description: 'Whether the app is running and its version', mimeType: 'application/json' },
    async (uri) => ({
      contents: [
        {
          uri: uri.toString(),
          mimeType: 'application/json',
          text: JSON.stringify({ running: true, version: ctx.getAppVersion() }),
        },
      ],
    }),
  );

  server.registerTool(
    'get-status',
    { title: 'Get status', description: 'Get current TrackWork application and AI status', inputSchema: {} },
    async () =>
      jsonResult({
        appStatus: { running: true, version: ctx.getAppVersion() },
        aiStatus: await loadAiStatus(ctx.getDb()),
      }),
  );

  server.registerTool(
    'create-task',
    {
      title: 'Create task',
      description:
        'Create a single task in a TrackWork project. The optional note is the task detail, written in Markdown.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project ID the task belongs to'),
        title: z.string().min(1).describe('Task title'),
        note: z
          .string()
          .optional()
          .describe('Task details as Markdown (headings, lists, checklists, tables, code, links)'),
        points: z.number().int().positive().optional().describe('Points (Fibonacci: 1,2,3,5,8,13); defaults to 1'),
      },
    },
    async ({ projectId, title, note, points }) => {
      try {
        const id = randomUUID();
        await ctx.getDb().run(
          `INSERT INTO tasks (id, project_id, title, note, status, points) VALUES (?, ?, ?, ?, 'todo', ?)`,
          id,
          projectId,
          title,
          note ?? '',
          points ?? 1,
        );
        ctx.notifyWorkspaceChanged(['tasks']);
        return jsonResult({ status: 'ok', taskId: id });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'update-task',
    {
      title: 'Update task',
      description:
        "Move a card between columns or edit it: status 'todo' | 'progress' | 'done', plus optional title/points/note. The note is the task detail and uses Markdown. Use status 'done' to mark work as completed.",
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID to update'),
        title: z.string().min(1).optional().describe('New task title'),
        note: z
          .string()
          .optional()
          .describe('Task details as Markdown (headings, lists, checklists, tables, code, links)'),
        status: z.enum(['todo', 'progress', 'done']).optional().describe('New board column'),
        points: z.number().int().positive().optional().describe('New points/hours estimate'),
      },
    },
    async ({ taskId, title, note, status, points }) => {
      const assignments: string[] = [];
      const values: unknown[] = [];
      if (title !== undefined) {
        assignments.push('title = ?');
        values.push(title);
      }
      if (note !== undefined) {
        assignments.push('note = ?');
        values.push(note);
      }
      if (status !== undefined) {
        assignments.push('status = ?');
        values.push(status);
      }
      if (points !== undefined) {
        assignments.push('points = ?');
        values.push(points);
      }
      if (!assignments.length) {
        return jsonResult(
          { status: 'error', error: 'Nothing to update: pass title, note, status and/or points.' },
          true,
        );
      }

      try {
        const existing = await ctx.getDb().get('SELECT id FROM tasks WHERE id = ?', taskId);
        if (!existing) {
          return jsonResult({ status: 'error', error: `Task not found: ${taskId}` }, true);
        }
        await ctx.getDb().run(
          `UPDATE tasks SET ${assignments.join(', ')} WHERE id = ?`,
          ...values,
          taskId,
        );
        ctx.notifyWorkspaceChanged(['tasks']);
        return jsonResult({ status: 'ok', taskId });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'delete-task',
    {
      title: 'Delete task',
      description:
        'Delete a task (its subtasks cascade in SQLite). Two-phase: first call returns confirmation_required with a token; repeat with confirmationToken to execute.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID to delete'),
        confirmationToken: z
          .string()
          .min(1)
          .optional()
          .describe('Token from the confirmation_required response for this exact deletion'),
      },
    },
    async ({ taskId, confirmationToken }) => {
      const blocked = requireDeletionConfirmation(
        'delete-task',
        { taskId },
        `Delete task ${taskId} and its subtasks`,
        confirmationToken,
      );
      if (blocked) {
        return blocked;
      }
      try {
        const existing = await ctx.getDb().get('SELECT id FROM tasks WHERE id = ?', taskId);
        if (!existing) {
          return jsonResult({ status: 'error', error: `Task not found: ${taskId}` }, true);
        }
        await ctx.getDb().run('DELETE FROM tasks WHERE id = ?', taskId);
        // Results cascade in SQLite: refresh the log so the renderer cache
        // does not keep orphan rows and rewrite them on its next save.
        ctx.notifyWorkspaceChanged(['tasks', 'task-results']);
        return jsonResult({ status: 'ok', taskId });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'move-task',
    {
      title: 'Move task',
      description: 'Move a task to another project',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID to move'),
        projectId: z.string().min(1).describe('Destination project ID'),
      },
    },
    async ({ taskId, projectId }) => {
      try {
        const existing = await ctx.getDb().get('SELECT id FROM tasks WHERE id = ?', taskId);
        if (!existing) {
          return jsonResult({ status: 'error', error: `Task not found: ${taskId}` }, true);
        }
        const project = await ctx.getDb().get('SELECT id FROM projects WHERE id = ?', projectId);
        if (!project) {
          return jsonResult({ status: 'error', error: `Project not found: ${projectId}` }, true);
        }
        await ctx.getDb().run(
          'UPDATE tasks SET project_id = ? WHERE id = ?',
          projectId,
          taskId,
        );
        // Results carry the project id for scoping: keep it in sync.
        await ctx.getDb().run(
          'UPDATE task_results SET project_id = ? WHERE task_id = ?',
          projectId,
          taskId,
        );
        ctx.notifyWorkspaceChanged(['tasks', 'task-results']);
        return jsonResult({ status: 'ok', taskId, projectId });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  // ---- projects --------------------------------------------------------

  server.registerTool(
    'create-project',
    {
      title: 'Create project',
      description:
        'Create a project, or a subproject when parentId is given. Subprojects are timeboxed: startDate and endDate are required, end must be on or after start, and the window must fit inside the parent. A project that still holds tasks cannot become a container, so its tasks must move to a subproject first.',
      inputSchema: {
        title: z.string().trim().min(1).describe('Project title'),
        description: z
          .string()
          .optional()
          .describe('Project description as Markdown (headings, lists, links)'),
        startDate: z
          .string()
          .regex(ISO_DAY)
          .optional()
          .describe('YYYY-MM-DD start; defaults to today'),
        endDate: z
          .string()
          .regex(ISO_DAY)
          .optional()
          .describe('YYYY-MM-DD end; required for a subproject, optional for a root project'),
        parentId: z
          .string()
          .min(1)
          .optional()
          .describe('Parent project ID: creates a subproject inside it'),
        measurement: z
          .enum(['points', 'hours'])
          .optional()
          .describe('How the project measures effort; defaults to points'),
      },
    },
    async ({ title, description, startDate, endDate, parentId, measurement }) => {
      try {
        const db = ctx.getDb();
        const start = startDate ?? localToday();
        const end = endDate ?? null;
        const problem = await validateProjectWindow(db, {
          parentId: parentId ?? null,
          startDate: start,
          endDate: end,
        });
        if (problem) {
          return jsonResult({ status: 'error', error: problem }, true);
        }
        if (parentId && (await holdsTasks(db, parentId))) {
          return jsonResult(
            {
              status: 'error',
              error: `Project ${parentId} still holds tasks: a subproject would turn it into a container. Move those tasks to the new subproject first.`,
            },
            true,
          );
        }

        const id = randomUUID();
        await db.run(
          `INSERT INTO projects (id, title, description, start_date, end_date, parent_id, measurement, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          title,
          description ?? '',
          start,
          end,
          parentId ?? null,
          measurement ?? 'points',
          new Date().toISOString(),
        );
        ctx.notifyWorkspaceChanged(['projects']);
        return jsonResult({ status: 'ok', projectId: id, parentId: parentId ?? null });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'update-project',
    {
      title: 'Update project',
      description:
        'Edit a project: title, description (Markdown), dates or measurement. Pass endDate: null to make it open ended. Subproject windows must stay inside their parent, and a project with subprojects cannot shrink outside them.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project ID to update'),
        title: z.string().trim().min(1).optional().describe('New title'),
        description: z.string().optional().describe('New description as Markdown'),
        startDate: z.string().regex(ISO_DAY).optional().describe('YYYY-MM-DD start'),
        endDate: z
          .string()
          .regex(ISO_DAY)
          .nullable()
          .optional()
          .describe('YYYY-MM-DD end, or null for open ended'),
        measurement: z
          .enum(['points', 'hours'])
          .optional()
          .describe('How the project measures effort'),
      },
    },
    async ({ projectId, title, description, startDate, endDate, measurement }) => {
      try {
        const db = ctx.getDb();
        const current = (await db.get(
          `SELECT id, parent_id AS parentId, start_date AS startDate, end_date AS endDate
           FROM projects WHERE id = ?`,
          projectId,
        )) as
          | {
              readonly parentId: string | null;
              readonly startDate: string;
              readonly endDate: string | null;
            }
          | undefined;
        if (!current) {
          return jsonResult({ status: 'error', error: `Project not found: ${projectId}` }, true);
        }

        const nextStart = startDate ?? current.startDate;
        const nextEnd = endDate === undefined ? current.endDate : endDate;
        const problem = await validateProjectWindow(db, {
          parentId: current.parentId,
          startDate: nextStart,
          endDate: nextEnd,
        });
        if (problem) {
          return jsonResult({ status: 'error', error: problem }, true);
        }

        // Shrinking the window must not orphan the subtree's timeboxes.
        const children = (await db.all(
          `SELECT id, title, start_date AS startDate, end_date AS endDate
           FROM projects WHERE parent_id = ?`,
          projectId,
        )) as unknown as readonly {
          readonly id: string;
          readonly title: string;
          readonly startDate: string;
          readonly endDate: string | null;
        }[];
        for (const child of children) {
          const outsideStart = nextStart > child.startDate;
          const outsideEnd =
            child.endDate !== null && nextEnd !== null && nextEnd < child.endDate;
          if (outsideStart || outsideEnd) {
            return jsonResult(
              {
                status: 'error',
                error: `The new window would leave subproject "${child.title}" (${child.startDate} → ${child.endDate ?? 'open'}) outside it.`,
              },
              true,
            );
          }
        }

        const assignments: string[] = [];
        const values: unknown[] = [];
        if (title !== undefined) {
          assignments.push('title = ?');
          values.push(title);
        }
        if (description !== undefined) {
          assignments.push('description = ?');
          values.push(description);
        }
        if (startDate !== undefined) {
          assignments.push('start_date = ?');
          values.push(nextStart);
        }
        if (endDate !== undefined) {
          assignments.push('end_date = ?');
          values.push(nextEnd);
        }
        if (measurement !== undefined) {
          assignments.push('measurement = ?');
          values.push(measurement);
        }
        if (!assignments.length) {
          return jsonResult(
            {
              status: 'error',
              error: 'Nothing to update: pass title, description, startDate, endDate and/or measurement.',
            },
            true,
          );
        }

        await db.run(
          `UPDATE projects SET ${assignments.join(', ')} WHERE id = ?`,
          ...values,
          projectId,
        );
        ctx.notifyWorkspaceChanged(['projects']);
        return jsonResult({ status: 'ok', projectId });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'delete-project',
    {
      title: 'Delete project',
      description:
        'Delete a project with everything inside it: subprojects, tasks, subtasks, task results, notes, attachments, activity and alerts. Destructive and not recoverable from the app. Two-phase: first call returns confirmation_required with a token; repeat with confirmationToken to execute after the user confirms.',
      inputSchema: {
        projectId: z.string().min(1).describe('Project ID to delete'),
        confirmationToken: z
          .string()
          .min(1)
          .optional()
          .describe('Token from the confirmation_required response for this exact deletion'),
      },
    },
    async ({ projectId, confirmationToken }) => {
      const blocked = requireDeletionConfirmation(
        'delete-project',
        { projectId },
        `Delete project ${projectId} with its whole subtree`,
        confirmationToken,
      );
      if (blocked) {
        return blocked;
      }
      try {
        const db = ctx.getDb();
        const existing = await db.get('SELECT id FROM projects WHERE id = ?', projectId);
        if (!existing) {
          return jsonResult({ status: 'error', error: `Project not found: ${projectId}` }, true);
        }

        // `parent_id` has no ON DELETE CASCADE (a project can be moved out of
        // its parent), so the subtree is removed deepest-first by hand. The
        // rest of the tables cascade from `projects`.
        const doomed = (await db.all(
          `WITH RECURSIVE subtree(id, depth) AS (
             SELECT id, 0 FROM projects WHERE id = ?
             UNION ALL
             SELECT child.id, subtree.depth + 1
             FROM projects child JOIN subtree ON child.parent_id = subtree.id
           )
           SELECT id FROM subtree ORDER BY depth DESC`,
          projectId,
        )) as unknown as readonly { readonly id: string }[];

        await db.transaction(async () => {
          // note_attachments has no FK on purpose, so its blobs must go first.
          for (const row of doomed) {
            await db.run(
              'DELETE FROM note_attachments WHERE note_id IN (SELECT id FROM notes WHERE project_id = ?)',
              row.id,
            );
          }
          for (const row of doomed) {
            await db.run('DELETE FROM projects WHERE id = ?', row.id);
          }
        });

        // The cascade empties every child table: refresh all of them.
        ctx.notifyWorkspaceChanged([
          'projects',
          'tasks',
          'subtasks',
          'task-results',
          'notes',
          'activity',
          'alerts',
        ]);
        return jsonResult({ status: 'ok', projectId, deleted: doomed.length });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  // ---- subtasks --------------------------------------------------------

  server.registerTool(
    'create-subtask',
    {
      title: 'Create subtask',
      description:
        'Break a task into a subtask. The subtask inherits the task project. Positions are appended, so the checklist keeps its order.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID the subtask belongs to'),
        title: z.string().trim().min(1).describe('Subtask title'),
        points: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('Effort in the project unit (points or hours); defaults to 1'),
        category: z
          .enum(SUBTASK_CATEGORIES)
          .optional()
          .describe(`Work category; defaults to ${DEFAULT_SUBTASK_CATEGORY}`),
        status: z
          .enum(SUBTASK_STATUSES)
          .optional()
          .describe(`Subtask status; defaults to ${DEFAULT_SUBTASK_STATUS}`),
        startDate: z.string().regex(ISO_DAY).optional().describe('YYYY-MM-DD start'),
        endDate: z.string().regex(ISO_DAY).optional().describe('YYYY-MM-DD end'),
      },
    },
    async ({ taskId, title, points, category, status, startDate, endDate }) => {
      try {
        const db = ctx.getDb();
        const task = (await db.get('SELECT id, project_id AS projectId FROM tasks WHERE id = ?', taskId)) as
          | { readonly projectId: string }
          | undefined;
        if (!task) {
          return jsonResult({ status: 'error', error: `Task not found: ${taskId}` }, true);
        }
        const dateProblem = validateSubtaskDates(startDate ?? null, endDate ?? null);
        if (dateProblem) {
          return jsonResult({ status: 'error', error: dateProblem }, true);
        }

        const next = (await db.get(
          'SELECT coalesce(max(position), -1) + 1 AS position FROM subtasks WHERE task_id = ?',
          taskId,
        )) as { readonly position: number | string };

        const id = randomUUID();
        await db.run(
          `INSERT INTO subtasks (id, project_id, task_id, title, points, start_date, end_date,
             category, status, position, attachments, linked_note_ids, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', ?)`,
          id,
          task.projectId,
          taskId,
          title,
          points ?? 1,
          startDate ?? null,
          endDate ?? null,
          category ?? DEFAULT_SUBTASK_CATEGORY,
          status ?? DEFAULT_SUBTASK_STATUS,
          Number(next.position),
          new Date().toISOString(),
        );
        ctx.notifyWorkspaceChanged(['subtasks']);
        return jsonResult({ status: 'ok', subtaskId: id, taskId });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'update-subtask',
    {
      title: 'Update subtask',
      description:
        "Edit a subtask: title, points, category, status ('todo' | 'in-progress' | 'blocked' | 'done'), dates, position, or taskId to move it to another task.",
      inputSchema: {
        subtaskId: z.string().min(1).describe('Subtask ID to update'),
        title: z.string().trim().min(1).optional().describe('New title'),
        points: z.number().int().positive().optional().describe('New effort estimate'),
        category: z.enum(SUBTASK_CATEGORIES).optional().describe('New work category'),
        status: z.enum(SUBTASK_STATUSES).optional().describe('New status'),
        startDate: z
          .string()
          .regex(ISO_DAY)
          .nullable()
          .optional()
          .describe('YYYY-MM-DD start, or null to clear both dates'),
        endDate: z.string().regex(ISO_DAY).nullable().optional().describe('YYYY-MM-DD end'),
        position: z.number().int().min(0).optional().describe('Order inside the task'),
        taskId: z
          .string()
          .min(1)
          .optional()
          .describe('Move the subtask to this task (its project follows)'),
      },
    },
    async ({ subtaskId, title, points, category, status, startDate, endDate, position, taskId }) => {
      try {
        const db = ctx.getDb();
        const current = (await db.get(
          `SELECT id, project_id AS projectId, task_id AS taskId,
                  start_date AS startDate, end_date AS endDate
           FROM subtasks WHERE id = ?`,
          subtaskId,
        )) as
          | {
              readonly projectId: string;
              readonly taskId: string;
              readonly startDate: string | null;
              readonly endDate: string | null;
            }
          | undefined;
        if (!current) {
          return jsonResult({ status: 'error', error: `Subtask not found: ${subtaskId}` }, true);
        }

        const nextStart = startDate === undefined ? current.startDate : startDate;
        const nextEnd = endDate === undefined ? current.endDate : endDate;
        const dateProblem = validateSubtaskDates(nextStart, nextEnd);
        if (dateProblem) {
          return jsonResult({ status: 'error', error: dateProblem }, true);
        }

        const assignments: string[] = [];
        const values: unknown[] = [];
        if (title !== undefined) {
          assignments.push('title = ?');
          values.push(title);
        }
        if (points !== undefined) {
          assignments.push('points = ?');
          values.push(points);
        }
        if (category !== undefined) {
          assignments.push('category = ?');
          values.push(category);
        }
        if (status !== undefined) {
          assignments.push('status = ?');
          values.push(status);
        }
        if (startDate !== undefined) {
          assignments.push('start_date = ?');
          values.push(nextStart);
        }
        if (endDate !== undefined) {
          assignments.push('end_date = ?');
          values.push(nextEnd);
        }
        if (position !== undefined) {
          assignments.push('position = ?');
          values.push(position);
        }
        if (taskId !== undefined && taskId !== current.taskId) {
          const target = (await db.get(
            'SELECT id, project_id AS projectId FROM tasks WHERE id = ?',
            taskId,
          )) as { readonly projectId: string } | undefined;
          if (!target) {
            return jsonResult({ status: 'error', error: `Task not found: ${taskId}` }, true);
          }
          assignments.push('task_id = ?', 'project_id = ?');
          values.push(taskId, target.projectId);
        }
        if (!assignments.length) {
          return jsonResult(
            {
              status: 'error',
              error: 'Nothing to update: pass title, points, category, status, dates, position and/or taskId.',
            },
            true,
          );
        }

        await db.run(
          `UPDATE subtasks SET ${assignments.join(', ')} WHERE id = ?`,
          ...values,
          subtaskId,
        );
        ctx.notifyWorkspaceChanged(['subtasks']);
        return jsonResult({ status: 'ok', subtaskId });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'delete-subtask',
    {
      title: 'Delete subtask',
      description:
        'Delete one subtask. Its attachments cascade in SQLite. Two-phase: first call returns confirmation_required with a token; repeat with confirmationToken to execute.',
      inputSchema: {
        subtaskId: z.string().min(1).describe('Subtask ID to delete'),
        confirmationToken: z
          .string()
          .min(1)
          .optional()
          .describe('Token from the confirmation_required response for this exact deletion'),
      },
    },
    async ({ subtaskId, confirmationToken }) => {
      const blocked = requireDeletionConfirmation(
        'delete-subtask',
        { subtaskId },
        `Delete subtask ${subtaskId}`,
        confirmationToken,
      );
      if (blocked) {
        return blocked;
      }
      try {
        const existing = await ctx.getDb().get('SELECT id FROM subtasks WHERE id = ?', subtaskId);
        if (!existing) {
          return jsonResult({ status: 'error', error: `Subtask not found: ${subtaskId}` }, true);
        }
        await ctx.getDb().run('DELETE FROM subtasks WHERE id = ?', subtaskId);
        ctx.notifyWorkspaceChanged(['subtasks']);
        return jsonResult({ status: 'ok', subtaskId });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'add-task-result',
    {
      title: 'Add task result',
      description:
        'Log what was actually done on a task: what changed, what was touched, what is pending. Results are append-only entries shown in the task detail.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID the result belongs to'),
        body: z
          .string()
          .trim()
          .min(1)
          .max(2000)
          .describe('What was done / touched (plain text, max 2000 chars)'),
      },
    },
    async ({ taskId, body }) => {
      try {
        const task = (await ctx.getDb().get(
          'SELECT id, project_id AS projectId FROM tasks WHERE id = ?',
          taskId,
        )) as { id: string; projectId: string } | undefined;
        if (!task) {
          return jsonResult({ status: 'error', error: `Task not found: ${taskId}` }, true);
        }

        const resultId = randomUUID();
        const createdAt = new Date().toISOString();
        await ctx.getDb().run(
          `INSERT INTO task_results (id, project_id, task_id, body, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          resultId,
          task.projectId,
          taskId,
          body,
          createdAt,
        );
        ctx.notifyWorkspaceChanged(['task-results']);
        return jsonResult({ status: 'ok', resultId, taskId, createdAt });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'list-task-results',
    {
      title: 'List task results',
      description: 'Read the results logged on a task, newest first',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID whose results should be listed'),
      },
    },
    async ({ taskId }) => {
      try {
        const task = await ctx.getDb().get('SELECT id FROM tasks WHERE id = ?', taskId);
        if (!task) {
          return jsonResult({ status: 'error', error: `Task not found: ${taskId}` }, true);
        }
        return jsonResult({
          status: 'ok',
          taskId,
          results: await loadTaskResults(ctx.getDb(), taskId),
        });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'delete-task-result',
    {
      title: 'Delete task result',
      description:
        'Delete one result entry from a task. Two-phase: first call returns confirmation_required with a token; repeat with confirmationToken to execute.',
      inputSchema: {
        resultId: z.string().min(1).describe('Result ID to delete'),
        confirmationToken: z
          .string()
          .min(1)
          .optional()
          .describe('Token from the confirmation_required response for this exact deletion'),
      },
    },
    async ({ resultId, confirmationToken }) => {
      const blocked = requireDeletionConfirmation(
        'delete-task-result',
        { resultId },
        `Delete task result ${resultId}`,
        confirmationToken,
      );
      if (blocked) {
        return blocked;
      }
      try {
        const existing = await ctx.getDb().get(
          'SELECT id FROM task_results WHERE id = ?',
          resultId,
        );
        if (!existing) {
          return jsonResult({ status: 'error', error: `Result not found: ${resultId}` }, true);
        }
        await ctx.getDb().run('DELETE FROM task_results WHERE id = ?', resultId);
        ctx.notifyWorkspaceChanged(['task-results']);
        return jsonResult({ status: 'ok', resultId });
      } catch (error) {
        return jsonResult(
          { status: 'error', error: error instanceof Error ? error.message : String(error) },
          true,
        );
      }
    },
  );

  server.registerTool(
    'suggest-tasks',
    {
      title: 'Suggest tasks',
      description: 'Suggest tasks with AI for a project (status check only for now)',
      inputSchema: {
        projectId: z.string().optional().describe('Project ID to suggest tasks for'),
        force: z.boolean().optional().describe('Force AI suggestion even if not configured'),
      },
    },
    async () => {
      const ai = await loadAiStatus(ctx.getDb());
      if (!ai.configured) {
        return jsonResult({
          status: 'unconfigured',
          suggestions: [],
          error: 'No AI provider configured in TrackWork AI settings.',
        });
      }
      // AI suggestions run through the renderer's own provider client today;
      // the main process has no path to trigger that from here yet.
      return jsonResult({
        status: 'unsupported',
        suggestions: [],
        error: 'AI suggestions currently require the TrackWork UI; MCP cannot trigger them yet.',
      });
    },
  );

  server.registerTool(
    'open-ai-settings',
    {
      title: 'Open AI settings',
      description: 'Focus the TrackWork window so AI settings can be opened',
      inputSchema: { configure: z.boolean().optional().describe('Whether to configure AI settings') },
    },
    async () => {
      ctx.focusMainWindow();
      return jsonResult({
        status: 'ok',
        message: 'TrackWork window focused. Opening the AI Settings modal via MCP is not implemented yet.',
      });
    },
  );

  return server;
}

/** Extracts the `tools/call` name/id from a JSON-RPC body (single or batch). */
function readToolCall(
  body: unknown,
): { readonly name: string; readonly id: string | number | null } | null {
  const messages = Array.isArray(body) ? body : [body];
  for (const message of messages) {
    if (!message || typeof message !== 'object') {
      continue;
    }
    const record = message as Record<string, unknown>;
    if (record['method'] !== 'tools/call') {
      continue;
    }
    const params = record['params'];
    const name =
      params && typeof params === 'object'
        ? (params as Record<string, unknown>)['name']
        : null;
    if (typeof name !== 'string' || !name) {
      continue;
    }
    const rawId = record['id'];
    return {
      name,
      id: typeof rawId === 'string' || typeof rawId === 'number' ? rawId : null,
    };
  }
  return null;
}

/**
 * Starts the MCP HTTP server bound to 127.0.0.1. Never throws into app
 * startup for a port conflict — callers should treat a rejected promise as
 * "MCP unavailable this run" and keep the rest of the app working.
 */
export async function startMcpServer(
  ctx: McpServerContext,
  port: number = Number(process.env['TRACKWORK_MCP_PORT']) || DEFAULT_MCP_PORT,
): Promise<McpServerHandle> {
  const app = createMcpExpressApp();

  // Sliding-window rate limit. The server is local-only, but a runaway agent
  // loop must not be able to hammer the database thousands of times a minute.
  let windowStartedAt = Date.now();
  let requestsInWindow = 0;
  const takeRateLimitSlot = (): boolean => {
    const now = Date.now();
    if (now - windowStartedAt >= MCP_RATE_LIMIT_WINDOW_MS) {
      windowStartedAt = now;
      requestsInWindow = 0;
    }
    requestsInWindow += 1;
    return requestsInWindow <= MCP_RATE_LIMIT_PER_MINUTE;
  };

  app.post('/mcp', async (req, res) => {
    const call = readToolCall(req.body);
    const authToken = ctx.requiredAuthToken?.trim() ?? '';
    if (authToken && !isAuthorizedMcpHeader(req.headers.authorization, authToken)) {
      if (call && ctx.logMcpCall) {
        ctx.logMcpCall({
          at: new Date().toISOString(),
          tool: call.name,
          requestId: call.id,
          outcome: 'unauthorized',
        });
      }
      res.setHeader('WWW-Authenticate', 'Bearer realm="trackwork"');
      res.status(401).json({
        jsonrpc: '2.0',
        error: { code: -32001, message: 'Unauthorized: missing or invalid MCP token.' },
        id: call?.id ?? null,
      });
      return;
    }

    const allowed = takeRateLimitSlot();
    if (call && ctx.logMcpCall) {
      ctx.logMcpCall({
        at: new Date().toISOString(),
        tool: call.name,
        requestId: call.id,
        outcome: allowed ? 'received' : 'rate-limited',
      });
    }
    if (!allowed) {
      res.status(429).json({
        jsonrpc: '2.0',
        error: {
          code: -32000,
          message: `Rate limit exceeded: max ${MCP_RATE_LIMIT_PER_MINUTE} MCP requests per minute.`,
        },
        id: call?.id ?? null,
      });
      return;
    }

    const server = buildServer(ctx);
    try {
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
    } catch (error) {
      console.error('[mcp] request failed:', error);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
      }
    }
  });

  const methodNotAllowed = (_req: Request, res: Response): void => {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  };
  app.get('/mcp', methodNotAllowed);
  app.delete('/mcp', methodNotAllowed);

  const httpServer = await new Promise<HttpServer>((resolve, reject) => {
    const server = app.listen(port, '127.0.0.1');
    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });

  // `port` may be 0 (OS-assigned); report what was actually bound.
  const address = httpServer.address();
  const boundPort = address && typeof address === 'object' ? address.port : port;

  return {
    port: boundPort,
    close: () => new Promise((resolve) => httpServer.close(() => resolve())),
  };
}
