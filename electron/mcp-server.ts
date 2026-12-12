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

export const MCP_SERVER_NAME = 'trackwork-mcp';
export const MCP_SERVER_VERSION = '0.4.0';

/**
 * Sent on `initialize`; clients surface it to the model as the server's
 * usage notes. It exists because an agent once told the user to move cards
 * by hand while `update-task` was already available.
 */
const MCP_INSTRUCTIONS = [
  'TrackWork is a local kanban. Projects contain tasks, and every task sits in one board column: todo, progress or done.',
  'Read with the trackwork://projects, trackwork://tasks and trackwork://task-results resources.',
  'Write with create-task, update-task, delete-task, move-task, add-task-result and delete-task-result.',
  "To move a card between columns or mark work as completed, call update-task with status 'todo' | 'progress' | 'done'.",
  'A task detail (the note field) is Markdown: create-task and update-task accept it in note (headings, lists, checklists, tables, code and links).',
  'When you finish work on a task, call add-task-result with what you did, what you touched and the next step; list-task-results reads the history back.',
  'Writes reach the running app immediately (live invalidation), so never ask the user to move or complete cards by hand.',
].join(' ');
export const DEFAULT_MCP_PORT = 5177;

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
      description: 'Delete a task (its subtasks cascade in SQLite)',
      inputSchema: { taskId: z.string().min(1).describe('Task ID to delete') },
    },
    async ({ taskId }) => {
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
      description: 'Delete one result entry from a task',
      inputSchema: {
        resultId: z.string().min(1).describe('Result ID to delete'),
      },
    },
    async ({ resultId }) => {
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

  app.post('/mcp', async (req, res) => {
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
