/**
 * Typed contract shared by the Electron main process, the preload script and
 * the Angular renderer. Every IPC payload is described here, so all three
 * sides agree on the shapes without importing Electron at runtime in the app.
 *
 * Entities are exchanged in their domain shape (ISO strings for timestamps,
 * `YYYY-MM-DD` for dates, booleans as booleans): the SQLite mapping lives
 * only in the main process.
 */

export interface TaskPayload {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly note: string;
  readonly status: string;
  readonly points: number;
}

export interface ProjectPayload {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly startDate: string;
  readonly endDate: string | null;
  /** `null` for root projects; optional so legacy payloads load as roots. */
  readonly parentId?: string | null;
  /** HU-021 measurement mode; optional so legacy payloads read as points. */
  readonly measurement?: string;
  readonly createdAt: string;
}

export interface SubtaskAttachmentPayload {
  readonly id: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly size: number;
}

export interface SubtaskPayload {
  readonly id: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly title: string;
  readonly points: number;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly category: string;
  readonly status: string;
  readonly position: number;
  readonly attachments: readonly SubtaskAttachmentPayload[];
  readonly linkedNoteIds: readonly string[];
  readonly createdAt: string;
}

/** One append-only result entry of a task (what was done / touched). */
export interface TaskResultPayload {
  readonly id: string;
  readonly projectId: string;
  readonly taskId: string;
  readonly body: string;
  readonly createdAt: string;
}

export interface NoteAttachmentPayload {
  readonly fileName: string;
  readonly mimeType: string;
  readonly size: number;
}

export interface NotePayload {
  readonly id: string;
  readonly projectId: string;
  readonly kind: string;
  readonly title: string;
  readonly body: string;
  readonly attachment: NoteAttachmentPayload | null;
  readonly createdAt: string;
}

export interface ActivityDetailPayload {
  readonly label: string;
  readonly from: string;
  readonly to: string;
}

export interface ActivityEntryPayload {
  readonly id: string;
  readonly projectId: string;
  readonly type: string;
  readonly at: string;
  readonly subject: string;
  readonly details: readonly ActivityDetailPayload[];
}

export interface AiProviderConfigPayload {
  readonly baseUrl: string;
  readonly model: string;
  /** Always empty when loaded from the desktop database (keys stay in main). */
  readonly apiKey: string;
  /** True when the main process holds a saved key for this provider. */
  readonly hasApiKey?: boolean;
}

export interface AiSettingsPayload {
  readonly active: string;
  readonly providers: Readonly<Record<string, AiProviderConfigPayload>>;
}

/** One chat-capable model from OpenCode Zen's public catalog. */
export interface OpenCodeModelPayload {
  readonly id: string;
  /** True when both input and output cost 0 (e.g. the `-free` tier models). */
  readonly free: boolean;
}

// ---- Cloud sync (HU-013) -------------------------------------------------

/** How the user wants to settle a detected conflict (never auto-merged). */
export type SyncConflictChoice = 'use-remote' | 'keep-local';

/**
 * Full sync status snapshot. `error` carries a human-readable, actionable
 * message (missing OAuth client, offline, revoked token…); the main process
 * never throws sync failures across the bridge.
 */
export interface SyncStatusPayload {
  /** False in the browser (`ng serve`): the whole feature is absent. */
  readonly available: boolean;
  /** False while `userData/google-oauth.json` / env credentials are missing. */
  readonly configured: boolean;
  readonly connected: boolean;
  readonly accountEmail: string | null;
  readonly lastSyncTime: string | null;
  /** True when a remote/local divergence is waiting for a user decision. */
  readonly conflictPending: boolean;
  /** `userData/<conflictFile>.sqlite` with the untouched remote copy. */
  readonly conflictFile: string | null;
  readonly inFlight: boolean;
  readonly error: string | null;
  /** True when this operation replaced local data (pull / use-remote). */
  readonly dataReplaced: boolean;
}

/** Binary of a note or subtask attachment, ready to cross the IPC boundary. */
export interface AttachmentBinaryPayload {
  readonly fileName: string;
  readonly mimeType: string;
  readonly size: number;
  readonly data: Uint8Array;
}

// ---- Workspace backup (HU-010) -------------------------------------------

/** One binary attachment inside a backup file (base64, no data-url header). */
export interface BackupAttachmentPayload {
  readonly key: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly size: number;
  readonly data: string;
}

/** The whole workspace as one JSON payload (format `track-work-backup`). */
export interface WorkspaceBackupPayload {
  readonly format: string;
  readonly version: number;
  readonly exportedAt: string;
  readonly projects: readonly ProjectPayload[];
  readonly tasks: readonly TaskPayload[];
  readonly subtasks: readonly SubtaskPayload[];
  readonly notes: readonly NotePayload[];
  readonly activity: readonly ActivityEntryPayload[];
  /** Append-only task results; absent in backups written before v4. */
  readonly taskResults?: readonly TaskResultPayload[];
  /** Project alerts; absent in backups written before alerts existed. */
  readonly alerts?: readonly AlertPayload[];
  readonly aiSettings: AiSettingsPayload;
  readonly attachments: readonly BackupAttachmentPayload[];
}

export interface BackupImportResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly counts?: {
    readonly projects: number;
    readonly tasks: number;
    readonly subtasks: number;
    readonly notes: number;
    readonly taskResults?: number;
    readonly alerts?: number;
  };
}

// ---- Agent runner (HU-022 Fase 1) -----------------------------------------

export type AgentCliName = 'claude' | 'opencode';

/** Per-project agent configuration (stored in the SQLite `meta` table). */
export interface AgentConfigPayload {
  readonly workingDir: string;
  readonly cli: AgentCliName;
  /**
   * Let the CLI edit files without prompts (default false). Headless runs
   * cannot answer permission prompts; off means read-only.
   */
  readonly autoApprove?: boolean;
  /**
   * Opt-in to allow shell commands (Bash). Only effective when autoApprove
   * is also true (default false).
   */
  readonly allowCommands?: boolean;
}

export interface AgentDetectResultPayload {
  readonly installed: boolean;
  readonly version: string | null;
  readonly error?: string;
}

export interface AgentRunRequestPayload {
  /** Generated renderer-side so `cancel` can address a pending run. */
  readonly runId: string;
  readonly cli: AgentCliName;
  readonly prompt: string;
  readonly workingDir: string;
  readonly timeoutMs?: number;
  /** Fase 2: continue this CLI session instead of starting a fresh one. */
  readonly resumeSessionId?: string | null;
  /**
   * Let the CLI edit files without prompts (default false). Headless runs
   * cannot answer permission prompts; off means read-only.
   */
  readonly autoApprove?: boolean;
  /**
   * Opt-in to allow shell commands (Bash). Only effective when autoApprove
   * is also true (default false).
   */
  readonly allowCommands?: boolean;
}

/** One streamed stdout line of an in-flight run (Fase 3). */
export interface AgentOutputPayload {
  readonly runId: string;
  readonly line: string;
}

/** Raw run outcome; output parsing happens renderer-side. */
export interface AgentRunResultPayload {
  readonly ok: boolean;
  readonly durationMs: number;
  readonly output: string;
  readonly error?: string;
  readonly cancelled?: boolean;
}

/** Binary of a deliverable inside the working directory (≤ 8 MB). */
export interface AgentFilePayload {
  readonly fileName: string;
  readonly size: number;
  readonly data: Uint8Array;
}

// ---- Project alerts (reminders) ------------------------------------------

/**
 * One alert of a project. Dates are local `YYYY-MM-DD` days; the state
 * (pending / on track / due soon / overdue) is derived in the renderer and
 * never stored, so it cannot go stale.
 */
export interface AlertPayload {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly note: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly remindDaysBefore: number;
  readonly muted: boolean;
  readonly snoozedUntil: string | null;
  /** Local `YYYY-MM-DDTHH:mm` of the last notification, for de-duplication. */
  readonly lastNotifiedSlot: string | null;
  readonly createdAt: string;
}

/** Native notification requested by the renderer's reminder scheduler. */
export interface AlertNotificationPayload {
  readonly title: string;
  readonly body: string;
  readonly projectId: string;
  readonly alertId: string;
}

/** What a clicked notification asks the window to reveal. */
export interface AlertFocusPayload {
  readonly projectId: string;
  readonly alertId: string;
}

// ---- External workspace changes (MCP) ------------------------------------

/** Tables an external writer (MCP) may change while the window is open. */
export type WorkspaceScopePayload =
  | 'projects'
  | 'tasks'
  | 'task-results'
  | 'subtasks'
  | 'notes'
  | 'activity'
  | 'alerts';

/**
 * Invalidation notice: the SQLite rows behind these scopes changed outside the
 * renderer (MCP tools), so the cached repositories must be re-read and the
 * stores re-hydrated. `origin` keeps the renderer's own saves from echoing.
 */
export interface WorkspaceChangedPayload {
  readonly scopes: readonly WorkspaceScopePayload[];
  readonly origin: 'mcp' | 'external';
}

/** The surface `contextBridge.exposeInMainWorld('trackwork', …)` publishes. */
export interface TrackworkBridge {
  readonly tasks: {
    load(): Promise<readonly TaskPayload[]>;
    save(tasks: readonly TaskPayload[]): Promise<void>;
  };
  readonly projects: {
    load(): Promise<readonly ProjectPayload[]>;
    save(projects: readonly ProjectPayload[]): Promise<void>;
    /** Cascade delete of a project subtree in one SQLite transaction. */
    delete(projectIds: readonly string[]): Promise<void>;
  };
  readonly subtasks: {
    load(): Promise<readonly SubtaskPayload[]>;
    save(subtasks: readonly SubtaskPayload[]): Promise<void>;
  };
  readonly taskResults: {
    load(): Promise<readonly TaskResultPayload[]>;
    save(results: readonly TaskResultPayload[]): Promise<void>;
  };
  readonly notes: {
    load(): Promise<readonly NotePayload[]>;
    save(notes: readonly NotePayload[]): Promise<void>;
  };
  /**
   * Project alerts plus the reminder loop. The main process only ticks (so a
   * minimized window keeps its timers honest) and shows what the renderer
   * asks for; every rule lives in the domain model.
   */
  readonly alerts: {
    load(): Promise<readonly AlertPayload[]>;
    save(alerts: readonly AlertPayload[]): Promise<void>;
    /** Shows a native notification; clicking it emits `onOpen`. */
    notify(notification: AlertNotificationPayload): Promise<void>;
    /** Reminder heartbeat: once a minute and after the machine resumes. */
    onTick(handler: () => void): () => void;
    /** A notification was clicked: reveal that alert. */
    onOpen(handler: (payload: AlertFocusPayload) => void): () => void;
  };
  readonly activity: {
    load(): Promise<readonly ActivityEntryPayload[]>;
    save(entries: readonly ActivityEntryPayload[]): Promise<void>;
  };
  readonly aiSettings: {
    load(): Promise<AiSettingsPayload | null>;
    save(settings: AiSettingsPayload): Promise<void>;
    listOpenCodeModels(baseUrl: string, apiKey: string): Promise<readonly OpenCodeModelPayload[]>;
    /** Lists Ollama tags through the main process (packaged renderer has no network egress). */
    listOllamaModels(
      baseUrl: string,
    ): Promise<{ ok: boolean; status: number; bodyText: string }>;
  };
  readonly preferences: {
    getActiveProjectId(): Promise<string | null>;
    setActiveProjectId(projectId: string): Promise<void>;
    /** Theme mode as persisted (`system | light | dark | purple | pink`). */
    getTheme(): Promise<string>;
    setTheme(mode: string): Promise<void>;
    /** Celebration flags persisted as `'1' | '0'` meta values (HU-015). */
    getCelebrations(): Promise<string>;
    setCelebrations(enabled: boolean): Promise<void>;
    getSound(): Promise<string>;
    setSound(enabled: boolean): Promise<void>;
  };
  /** Attachment keys mirror the web repo: note id, or `subtask:<sid>:<aid>`. */
  readonly attachments: {
    save(id: string, binary: AttachmentBinaryPayload): Promise<void>;
    load(id: string): Promise<AttachmentBinaryPayload | null>;
    remove(id: string): Promise<void>;
  };
  readonly storage: {
    isMigrated(): Promise<boolean>;
    setMigrated(): Promise<void>;
  };
  /**
   * Cloud sync via Google Drive (HU-013). Every call returns the full status
   * snapshot; failures come back as `status.error`, not as rejections.
   */
  readonly sync: {
    getStatus(): Promise<SyncStatusPayload>;
    /** Connects (OAuth in the system browser) if needed, then syncs once. */
    start(): Promise<SyncStatusPayload>;
    disconnect(): Promise<SyncStatusPayload>;
    resolveConflict(choice: SyncConflictChoice): Promise<SyncStatusPayload>;
  };
  /**
   * Agent runner (HU-022 Fase 1): config lives in the SQLite `meta` table
   * (`agent_config:<projectId>`), detection/runs spawn the CLI from main.
   */
  readonly agent: {
    detect(cli: AgentCliName): Promise<AgentDetectResultPayload>;
    run(request: AgentRunRequestPayload): Promise<AgentRunResultPayload>;
    cancel(runId: string): Promise<void>;
    /**
     * Fase 3: live stdout lines of the given run. The subscription filters by
     * run id and returns an unsubscribe that detaches the ipcRenderer listener.
     */
    onOutput(runId: string, onLine: (line: string) => void): () => void;
    readFile(workingDir: string, relativePath: string): Promise<AgentFilePayload | null>;
    /** Opens the native folder chooser; `null` when cancelled or unavailable. */
    pickDirectory(): Promise<string | null>;
    getConfig(projectId: string): Promise<AgentConfigPayload | null>;
    saveConfig(projectId: string, config: AgentConfigPayload): Promise<void>;
  };
  /**
   * Workspace backup import (HU-010): replaces the whole SQLite contents in
   * one transaction. The renderer validates the file before calling this.
   */
  readonly backup: {
    import(backup: WorkspaceBackupPayload): Promise<BackupImportResult>;
  };
  /**
   * AI provider calls run in the MAIN process (Node has no CORS): several
   * providers (OpenAI, Anthropic, Zhipu…) never answer the browser preflight,
   * so a renderer `fetch` is always rejected inside the shell. Returns the raw
   * status + body text; `status: 0` means the endpoint was unreachable.
   */
  readonly request: {
    postJson(
      url: string,
      body: unknown,
      headers: Readonly<Record<string, string>>,
      timeoutMs: number,
    ): Promise<{ ok: boolean; status: number; bodyText: string }>;
  };

  /**
   * Invalidation stream for rows changed outside the renderer (MCP tools).
   * Returns the unsubscribe function, mirroring `agent.onOutput`.
   */
  readonly workspace: {
    onChanged(handler: (payload: WorkspaceChangedPayload) => void): () => void;
  };

  /** Mini progress widget shown when the main window is minimized. */
  readonly widget: {
    /** Closes the widget; the main window stays minimized. */
    close(): Promise<void>;
    /** Restores the main window and optionally reveals a project. */
    openWorkspace(projectId?: string | null): Promise<void>;
    /** Main-window event: the widget asked to reveal a project. */
    onOpenProject(handler: (projectId: string) => void): () => void;
  };
}
