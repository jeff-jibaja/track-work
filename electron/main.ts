import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  powerMonitor,
  safeStorage,
  screen,
  session,
  shell,
} from 'electron';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  ActivityEntryPayload,
  AgentConfigPayload,
  AgentRunRequestPayload,
  AiSettingsPayload,
  AlertFocusPayload,
  AlertNotificationPayload,
  AlertPayload,
  AttachmentBinaryPayload,
  BackupImportResult,
  NotePayload,
  OpenCodeModelPayload,
  ProjectPayload,
  SubtaskPayload,
  SyncConflictChoice,
  TaskPayload,
  TaskResultPayload,
  WorkspaceBackupPayload,
  WorkspaceScopePayload,
} from './bridge-model';
import { AgentRunnerService } from './agent-runner';
import {
  isAllowedAiTarget,
  isLoopbackHttpUrl,
  providerAuthHeaders,
  redactAiProvider,
  resolveSavedApiKey,
  sanitizeAiForwardHeaders,
} from './ai-egress';
import {
  DesktopDatabase,
  getMeta,
  openDatabase,
  pruneOrphanAttachments,
  replaceAll,
  SCHEMA_VERSION,
  setMeta,
} from './database';
import { type McpServerHandle, type McpAuditEntry, startMcpServer } from './mcp-server';
import { GoogleOAuthService, type TokenCipher } from './oauth';
import { DriveSyncService } from './sync';

const KEY_FILE = 'key.bin';
const DB_FILE = 'track-work.sqlite';

/**
 * Strict CSP for the packaged renderer, served as a response header so it is
 * enforced together with the meta policy in index.html. The renderer talks to
 * the main process over IPC only (AI calls, Ollama catalog, sync); it never
 * needs direct network egress. The dev server keeps the looser policy for HMR.
 */
const PACKAGED_CSP = [
  "default-src 'self' file:",
  "script-src 'self' file:",
  "style-src 'self' file: 'unsafe-inline'",
  "img-src 'self' file: blob: data:",
  "font-src 'self' file: data:",
  "connect-src 'self'",
  "media-src 'self' file: blob: data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

function installStrictContentSecurityPolicy(): void {
  if (process.env['TRACKWORK_DEV_SERVER']) {
    return;
  }
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders: Record<string, string[]> = {};
    for (const [name, values] of Object.entries(details.responseHeaders ?? {})) {
      if (name.toLowerCase() !== 'content-security-policy') {
        responseHeaders[name] = values;
      }
    }
    responseHeaders['Content-Security-Policy'] = [PACKAGED_CSP];
    callback({ responseHeaders });
  });
}

// Set before anything touches userData: safeStorage encrypts key.bin against
// the app identity, so dev and packaged builds must share the same name or a
// packaged build could not decrypt a key created by a dev run.
app.setName('TrackWork');

let db: DesktopDatabase | null = null;
let dbPassword: string | null = null;
/** Lazy-created on the first sync IPC call; startup never waits for it. */
let syncService: DriveSyncService | null = null;
/** Lazy agent runner (HU-022): owns spawned CLI processes. */
const agentRunner = new AgentRunnerService();
/** MCP server for external agents (Claude Code, etc.); not fatal if it fails to bind. */
let mcpServer: McpServerHandle | null = null;
/** The main application window; recreated on `activate` if absent. */
let mainWindow: BrowserWindow | null = null;
/** The mini progress widget window; created when the main window minimizes. */
let widgetWindow: BrowserWindow | null = null;

// Single instance keeps a single handle on the encrypted file.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

function requireDb(): DesktopDatabase {
  if (!db) {
    throw new Error('Database is not open');
  }
  return db;
}

/**
 * Fetches OpenCode Zen's model catalog in the main process to avoid renderer
 * CORS. The catalog endpoint is public (pricing metadata, not account usage),
 * so the API key is optional here and only added when present.
 */
async function fetchOpenCodeModels(
  baseUrl: string,
  apiKey: string,
): Promise<readonly OpenCodeModelPayload[]> {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
    throw new Error('Enter a valid OpenCode URL.');
  }

  let base: URL;
  try {
    base = new URL(baseUrl.trim());
  } catch {
    throw new Error('Enter a valid OpenCode base URL.');
  }
  if (
    base.protocol !== 'https:' ||
    base.hostname !== 'opencode.ai' ||
    base.username ||
    base.password
  ) {
    throw new Error('The desktop catalog bridge only accepts HTTPS OpenCode Zen URLs.');
  }

  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  const path = base.pathname.replace(/\/+$/, '');
  let response: Response;
  try {
    response = await fetch(`${base.origin}${path}/models`, {
      headers: {
        Accept: 'application/json',
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new Error('OpenCode did not respond. Check the URL and try again.');
    }
    throw new Error('Could not reach OpenCode Zen. Check your connection and base URL.');
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        `OpenCode rejected the API key (${response.status}). Check that it is valid and can list models.`,
      );
    }
    throw new Error(`OpenCode returned ${response.status} while loading available models.`);
  }

  let payload: unknown;
  try {
    payload = (await response.json()) as unknown;
  } catch {
    throw new Error('OpenCode returned a response that is not JSON.');
  }
  if (!isRecord(payload)) {
    throw new Error('OpenCode returned an unexpected model list.');
  }

  const entries = Array.isArray(payload['data'])
    ? payload['data']
    : Array.isArray(payload['models'])
      ? payload['models']
      : null;
  if (!entries) {
    throw new Error('OpenCode returned an unexpected model list.');
  }

  const models = new Map<string, boolean>();
  for (const entry of entries) {
    if (!isRecord(entry) || entry['type'] !== 'chat') {
      continue;
    }
    const id = entry['id'];
    const model = entry['model'];
    const name = typeof id === 'string' ? id : typeof model === 'string' ? model : '';
    if (!name) {
      continue;
    }
    models.set(name, isFreeOpenCodeModel(entry));
  }

  return [...models.entries()]
    .map(([id, free]) => ({ id, free }))
    .sort((left, right) =>
      left.free === right.free ? left.id.localeCompare(right.id) : left.free ? -1 : 1,
    );
}

/** Free when the chat entry's text input and output both cost 0. */
function isFreeOpenCodeModel(entry: Record<string, unknown>): boolean {
  const cost = entry['cost'];
  const text = isRecord(cost) ? cost['text'] : null;
  const input = isRecord(text) ? text['input'] : null;
  const output = isRecord(text) ? text['output'] : null;
  const inputPrice = isRecord(input) ? input['price'] : null;
  const outputPrice = isRecord(output) ? output['price'] : null;
  return inputPrice === 0 && outputPrice === 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Resolves the SQLCipher password. On first run a strong random password is
 * generated, encrypted with the OS keychain (safeStorage) and stored in
 * `userData/key.bin`; afterwards it is decrypted in memory on every launch.
 * The password never touches the disk in plaintext.
 */
async function resolveDatabasePassword(): Promise<string> {
  const keyPath = path.join(app.getPath('userData'), KEY_FILE);

  const encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable();
  if (!encryptionAvailable) {
    dialog.showErrorBox(
      'TrackWork cannot start',
      'The operating system secure storage is not available, so the database ' +
        'password cannot be protected. TrackWork will now close.',
    );
    app.quit();
    throw new Error('safeStorage unavailable');
  }

  if (fs.existsSync(keyPath)) {
    const decrypted = await safeStorage.decryptStringAsync(fs.readFileSync(keyPath));
    return decrypted.result;
  }

  const password = crypto.randomBytes(32).toString('base64');
  fs.mkdirSync(path.dirname(keyPath), { recursive: true });
  fs.writeFileSync(keyPath, await safeStorage.encryptStringAsync(password));
  return password;
}

/**
 * The sync service (OAuth + Drive) is created on demand so app startup never
 * waits for it and the feature costs nothing until the sync button is used.
 */
function requireSyncService(): DriveSyncService {
  if (!syncService) {
    if (!dbPassword) {
      throw new Error('Database password not resolved yet');
    }
    // safeStorage's synchronous API mirrors the async one used at startup.
    const cipher: TokenCipher = {
      isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
      encryptString: (plain) => safeStorage.encryptString(plain),
      decryptString: (encrypted) => safeStorage.decryptString(encrypted),
    };
    const userDataPath = app.getPath('userData');

    syncService = new DriveSyncService({
      oauth: new GoogleOAuthService(userDataPath, cipher),
      requireDb,
      reopenDatabase: async (downloadedPath: string): Promise<DesktopDatabase> => {
        if (!dbPassword) {
          throw new Error('Database password not resolved yet');
        }
        await db?.close();
        fs.rmSync(path.join(userDataPath, DB_FILE), { force: true });
        fs.renameSync(downloadedPath, path.join(userDataPath, DB_FILE));
        db = await openDatabase(path.join(userDataPath, DB_FILE), dbPassword);
        return db;
      },
      userDataPath: () => userDataPath,
    });
  }
  return syncService;
}

interface TaskRow {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly note: string;
  readonly status: string;
  readonly points: number | string;
}

interface ProjectRow {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly parentId: string | null;
  readonly measurement: string | null;
  readonly createdAt: string;
}

interface SubtaskRow extends Record<string, unknown> {}
interface TaskResultRow extends Record<string, unknown> {}
interface NoteRow extends Record<string, unknown> {}

interface ActivityRow extends Record<string, unknown> {}

interface AiSettingsRow {
  readonly active: string;
  readonly providers: string;
}

interface AttachmentRow extends Record<string, unknown> {}

interface AlertRow extends Record<string, unknown> {}

/**
 * Native notifications are garbage collected unless a reference is kept, and
 * the `click` handler is attached to the instance: keep them alive until the
 * platform closes them.
 */
const liveNotifications = new Set<Notification>();

/** One minute is enough: reminders are scheduled in whole clock slots. */
const ALERT_TICK_MS = 60_000;

/** Widget dimensions and screen margin. */
const WIDGET_WIDTH = 380;
const WIDGET_HEIGHT = 520;
const WIDGET_MARGIN = 20;

/**
 * Loads the renderer into a BrowserWindow, picking the dev server or the
 * packaged build.  Optionally appends query parameters (used by the widget
 * to bootstrap a different app entry-point).
 */
function loadRenderer(window: BrowserWindow, query?: Record<string, string>): void {
  if (process.env['TRACKWORK_DEV_SERVER']) {
    const url = new URL(process.env['TRACKWORK_DEV_SERVER']);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        url.searchParams.set(key, value);
      }
    }
    void window.loadURL(url.toString());
  } else {
    void window.loadFile(
      path.join(__dirname, '..', '..', 'dist', 'track-work', 'browser', 'index.html'),
      { query },
    );
  }
}

/**
 * Hardening helpers: prevent child windows from loading external URLs and
 * block webview injection. A target=_blank link must never spawn a window
 * that inherits the preload / context isolation of the renderer.
 */
function isAppOrigin(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (process.env['TRACKWORK_DEV_SERVER']) {
      const devUrl = new URL(process.env['TRACKWORK_DEV_SERVER']);
      return url.origin === devUrl.origin;
    }
    if (url.protocol !== 'file:') {
      return false;
    }
    // Only the packaged renderer bundle is internal: a Markdown link to an
    // arbitrary `file:///...` must not navigate the privileged app window.
    const root = path.resolve(__dirname, '..', '..', 'dist', 'track-work', 'browser');
    const target = path.resolve(
      fileURLToPath(new URL(`${url.protocol}//${url.host}${url.pathname}`)),
    );
    return target === root || target.startsWith(root + path.sep);
  } catch {
    return false;
  }
}

function openExternalHttp(rawUrl: string): void {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return;
  }
  if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
    void shell.openExternal(url.toString());
  }
}

function hardenWindow(window: BrowserWindow): void {
  // target=_blank (or JS window.open) → open in browser, deny creation.
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternalHttp(url);
    return { action: 'deny' };
  });
  // Back/forward / location.href navigation → block if external.
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAppOrigin(url)) {
      event.preventDefault();
      openExternalHttp(url);
    }
  });
  // <webview> injection → always blocked.
  window.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
}

/** Creates the mini progress widget window (bottom-right, frameless, always-on-top). */
function createWidgetWindow(): void {
  if (widgetWindow && !widgetWindow.isDestroyed()) {
    widgetWindow.showInactive();
    return;
  }

  // Show the widget on the screen the main window lives on.
  const display =
    mainWindow && !mainWindow.isDestroyed()
      ? screen.getDisplayMatching(mainWindow.getBounds())
      : screen.getPrimaryDisplay();
  const area = display.workArea;
  const x = area.x + area.width - WIDGET_WIDTH - WIDGET_MARGIN;
  const y = area.y + area.height - WIDGET_HEIGHT - WIDGET_MARGIN;

  const window = new BrowserWindow({
    width: WIDGET_WIDTH,
    height: WIDGET_HEIGHT,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    title: 'TrackWork widget',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  widgetWindow = window;
  window.setAlwaysOnTop(true, 'floating');
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  window.once('ready-to-show', () => {
    if (!window.isDestroyed()) {
      window.showInactive();
    }
  });

  window.on('closed', () => {
    if (widgetWindow === window) {
      widgetWindow = null;
    }
  });

  hardenWindow(window);
  loadRenderer(window, { widget: '1' });
}

/** Destroys the widget window and clears the module reference. */
function destroyWidgetWindow(): void {
  const window = widgetWindow;
  widgetWindow = null;
  if (window && !window.isDestroyed()) {
    window.destroy();
  }
}

/**
 * Shows the main window (creating it if necessary) and optionally reveals
 * a project.  Always destroys the widget window.
 */
function openMainWindow(projectId: string | null = null): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
  }

  if (mainWindow?.isMinimized()) {
    mainWindow.restore();
  }
  if (mainWindow && !mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow?.focus();
  if (process.platform === 'darwin') {
    app.focus({ steal: true });
  }

  // Send the project id to the renderer if the window is ready.
  if (mainWindow && projectId && !mainWindow.isDestroyed()) {
    if (mainWindow.webContents.isLoading()) {
      mainWindow.webContents.once('did-finish-load', () => {
        mainWindow?.webContents.send('widget:open-project', projectId);
      });
    } else {
      mainWindow.webContents.send('widget:open-project', projectId);
    }
  }

  destroyWidgetWindow();
}

/** Brings the window forward and asks it to open a given alert. */
function focusAlert(focus: AlertFocusPayload): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    // macOS keeps the process alive with no window: rebuild it, then reveal.
    createWindow();
    const created = mainWindow;
    created?.webContents.once('did-finish-load', () => {
      created.webContents.send('alerts:open', focus);
    });
    return;
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send('alerts:open', focus);
}

/** Serializes fallback dialogs so simultaneous reminders do not stack. */
let fallbackAlertQueue: Promise<void> = Promise.resolve();
/** Alerts that failed together are shown together in one dialog. */
let pendingFallbackAlerts: AlertNotificationPayload[] = [];
let fallbackFlushTimer: ReturnType<typeof setTimeout> | null = null;

/** Brings the existing window forward without asking it to open a modal. */
function revealWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }
  mainWindow.focus();
  mainWindow.flashFrame(true);
  if (process.platform === 'darwin') {
    app.focus({ steal: true });
  }
}

/**
 * Fallback when the OS rejects a notification (e.g. macOS drops every
 * notification from an unsigned build): restore the window, beep like an
 * alarm and show a native dialog that can open the alert.
 */
function showFallbackAlerts(batch: readonly AlertNotificationPayload[]): Promise<void> {
  const [first] = batch;
  if (!first) {
    return Promise.resolve();
  }

  const run = fallbackAlertQueue
    .catch((): void => undefined)
    .then(async () => {
      revealWindow();
      shell.beep();
      const options = {
        type: 'warning' as const,
        title: 'TrackWork alert',
        message:
          batch.length === 1 ? first.title : `${batch.length} alerts are due`,
        detail:
          batch.length === 1
            ? first.body
            : batch.map((alert) => `${alert.title}\n${alert.body}`).join('\n\n'),
        buttons: [batch.length === 1 ? 'Open alert' : 'Open alerts', 'Dismiss'],
        defaultId: 0,
        cancelId: 1,
        noLink: true,
      };
      const { response } =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showMessageBox(mainWindow, options)
          : await dialog.showMessageBox(options);
      if (response === 0) {
        focusAlert({ projectId: first.projectId, alertId: first.alertId });
      }
    });

  fallbackAlertQueue = run;
  return run;
}

function queueFallbackAlert(notification: AlertNotificationPayload): void {
  pendingFallbackAlerts.push(notification);
  if (fallbackFlushTimer !== null) {
    return;
  }
  fallbackFlushTimer = setTimeout(() => {
    fallbackFlushTimer = null;
    const batch = pendingFallbackAlerts;
    pendingFallbackAlerts = [];
    void showFallbackAlerts(batch);
  }, 250);
}

/**
 * Shows one reminder. The renderer decides *what* and *when* (the rules live
 * in the domain model); the main process only renders the platform banner.
 */
function showAlertNotification(notification: AlertNotificationPayload): void {
  if (!Notification.isSupported()) {
    queueFallbackAlert(notification);
    return;
  }

  const native = new Notification({
    title: notification.title,
    body: notification.body,
  });

  liveNotifications.add(native);
  native.on('click', () => {
    focusAlert({ projectId: notification.projectId, alertId: notification.alertId });
  });
  native.on('close', () => liveNotifications.delete(native));
  // macOS rejects notifications from unsigned builds and Windows can have
  // them disabled globally; without this listener the reminder disappeared.
  native.on('failed', () => {
    liveNotifications.delete(native);
    queueFallbackAlert(notification);
  });
  native.show();
}

/**
 * Heartbeat for the reminder scheduler. A minimized or occluded window has its
 * timers throttled by Chromium, so the wake-up comes from here. Firing on
 * start and after the machine resumes covers sleep and cold starts.
 */
function startAlertTicker(): void {
  const tick = (): void => {
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send('alerts:tick');
      }
    }
  };

  tick();
  const timer = setInterval(tick, ALERT_TICK_MS);
  timer.unref();
  powerMonitor.on('resume', tick);
}

/**
 * Tells every open window that rows changed outside the renderer, so the
 * cached repositories re-read and the stores re-hydrate. Only external
 * writers (MCP today) call this: a renderer's own save already updated its
 * signals and broadcasting it would just echo back.
 */
function broadcastWorkspaceChanged(
  scopes: readonly WorkspaceScopePayload[],
  origin: 'mcp' | 'external',
): void {
  if (!scopes.length) {
    return;
  }
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send('workspace:changed', { scopes, origin });
    }
  }
}

/**
 * Append-only MCP audit trail in `userData/mcp-audit.jsonl`: one JSON line per
 * `tools/call` (tool name + request id, never arguments). Best effort: a
 * logging failure must never break the tool call itself.
 */
function appendMcpAudit(entry: McpAuditEntry): void {
  try {
    fs.appendFileSync(
      path.join(app.getPath('userData'), 'mcp-audit.jsonl'),
      `${JSON.stringify(entry)}\n`,
      'utf8',
    );
  } catch (error) {
    console.error('[mcp] could not append audit entry:', error);
  }
}

/** Shape of one provider as persisted in the `ai_settings` JSON column. */
interface StoredAiProvider {
  readonly baseUrl?: unknown;
  readonly model?: unknown;
  readonly apiKey?: unknown;
}

interface StoredAiSettings {
  readonly active: string;
  readonly providers: Readonly<Record<string, StoredAiProvider>>;
}

function parseStoredAiSettings(row: AiSettingsRow | undefined): StoredAiSettings | null {
  if (!row || typeof row.providers !== 'string') {
    return null;
  }
  try {
    const providers = JSON.parse(row.providers) as unknown;
    if (!providers || typeof providers !== 'object' || Array.isArray(providers)) {
      return null;
    }
    return {
      active: typeof row.active === 'string' ? row.active : '',
      providers: providers as Record<string, StoredAiProvider>,
    };
  } catch {
    return null;
  }
}

async function loadStoredAiSettings(): Promise<StoredAiSettings | null> {
  try {
    const row = (await requireDb().get(
      'SELECT active, providers FROM ai_settings WHERE id = 1',
    )) as AiSettingsRow | undefined;
    return parseStoredAiSettings(row);
  } catch {
    return null;
  }
}

function storedProviderKey(
  provider: StoredAiProvider | undefined,
): string {
  return provider && typeof provider.apiKey === 'string' ? provider.apiKey.trim() : '';
}

/**
 * Lists a local Ollama install's tags in the main process so the packaged
 * renderer needs no network egress. Only loopback targets, or the base URL
 * saved for the active Ollama provider, are accepted.
 */
async function fetchOllamaTags(
  baseUrl: string,
): Promise<{ ok: boolean; status: number; bodyText: string }> {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
    return { ok: false, status: 0, bodyText: '' };
  }
  const base = baseUrl.trim().replace(/\/+$/, '');
  let target: URL;
  try {
    target = new URL(`${base}/api/tags`);
  } catch {
    return { ok: false, status: 0, bodyText: '' };
  }

  let allowed = isLoopbackHttpUrl(target.toString());
  if (!allowed) {
    const stored = await loadStoredAiSettings();
    const active = stored ? stored.providers[stored.active] : undefined;
    allowed =
      stored?.active === 'ollama' &&
      typeof active?.baseUrl === 'string' &&
      isAllowedAiTarget(target.toString(), active.baseUrl);
  }
  if (!allowed) {
    return { ok: false, status: 0, bodyText: '' };
  }

  try {
    const response = await fetch(target.toString(), {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(8_000),
    });
    return { ok: response.ok, status: response.status, bodyText: await response.text() };
  } catch {
    return { ok: false, status: 0, bodyText: '' };
  }
}

/**
 * Resolves the optional MCP bearer token. `TRACKWORK_MCP_TOKEN` wins; otherwise
 * `TRACKWORK_MCP_AUTH=required` generates (once) and reads
 * `userData/mcp-token` with 0600 permissions. No token configured keeps the
 * localhost-only mode for existing clients.
 */
function resolveMcpAuthToken(): string | null {
  const envToken = process.env['TRACKWORK_MCP_TOKEN']?.trim();
  if (envToken) {
    return envToken;
  }
  const mode = (process.env['TRACKWORK_MCP_AUTH'] ?? '').trim().toLowerCase();
  if (mode !== 'required' && mode !== '1' && mode !== 'true') {
    return null;
  }
  const tokenPath = path.join(app.getPath('userData'), 'mcp-token');
  try {
    const existing = fs.readFileSync(tokenPath, 'utf8').trim();
    if (existing) {
      try {
        fs.chmodSync(tokenPath, 0o600);
      } catch {
        // Best effort on filesystems that do not support POSIX modes.
      }
      return existing;
    }
  } catch {
    // Missing/unreadable file: generate a fresh token below.
  }
  const token = crypto.randomBytes(32).toString('base64url');
  try {
    fs.writeFileSync(tokenPath, `${token}\n`, { encoding: 'utf8', mode: 0o600 });
    console.log(`[mcp] bearer auth required; token stored at ${tokenPath}`);
  } catch (error) {
    // Fail closed: keep requiring a token even if it could not be persisted.
    console.error('[mcp] auth required but token file could not be written:', error);
  }
  return token;
}

function registerIpcHandlers(): void {
  ipcMain.handle('tasks:load', async (): Promise<TaskPayload[]> => {
    const rows = (await requireDb().all(
      `SELECT id, project_id AS projectId, title, note, status, points FROM tasks`,
    )) as unknown as TaskRow[];

    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      title: row.title,
      note: row.note,
      status: row.status,
      points: Number(row.points),
    }));
  });

  ipcMain.handle('tasks:save', async (_event, tasks: readonly TaskPayload[]): Promise<void> => {
    const d = requireDb();
    await replaceAll(d, 'tasks', tasks, (task) =>
      d.run(
        `INSERT INTO tasks (id, project_id, title, note, status, points) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, title = excluded.title,
         note = excluded.note, status = excluded.status, points = excluded.points`,
        task.id,
        task.projectId,
        task.title,
        task.note,
        task.status,
        task.points,
      ),
    );
  });

  ipcMain.handle('projects:load', async (): Promise<ProjectPayload[]> => {
    const rows = (await requireDb().all(
      `SELECT id, title, description, start_date AS startDate,
              end_date AS endDate, parent_id AS parentId,
              measurement, created_at AS createdAt FROM projects`,
    )) as unknown as ProjectRow[];

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      startDate: row.startDate ?? '',
      endDate: row.endDate,
      parentId: row.parentId ?? null,
      // Rows migrated from v2 read as points (HU-021).
      measurement: row.measurement ?? 'points',
      createdAt: row.createdAt,
    }));
  });

  ipcMain.handle(
    'projects:save',
    async (_event, projects: readonly ProjectPayload[]): Promise<void> => {
      const d = requireDb();
      // The FK on parent_id is enforced per statement, so parents go first.
      await replaceAll(d, 'projects', orderParentsFirst(projects), (project) =>
        d.run(
          `INSERT INTO projects (id, title, description, start_date, end_date, parent_id, measurement, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, description = excluded.description,
           start_date = excluded.start_date, end_date = excluded.end_date,
           parent_id = excluded.parent_id, measurement = excluded.measurement,
           created_at = excluded.created_at`,
          project.id,
          project.title,
          project.description,
          project.startDate,
          project.endDate,
          project.parentId ?? null,
          project.measurement ?? 'points',
          project.createdAt,
        ),
      );
      await pruneOrphanAttachments(d);
    },
  );

  ipcMain.handle(
    'projects:delete',
    async (_event, projectIds: readonly string[]): Promise<void> => {
      const d = requireDb();
      // One transaction: with PRAGMA foreign_keys = ON, removing the project
      // rows cascades into tasks, subtasks (and subtask_attachments via FK),
      // notes and activity. note_attachments has no FK by design, so its
      // orphans are pruned explicitly inside the same transaction.
      await d.transaction(async () => {
        for (const id of projectIds) {
          await d.run('DELETE FROM projects WHERE id = ?', id);
        }
        await pruneOrphanAttachments(d);
      });
    },
  );

  ipcMain.handle('subtasks:load', async (): Promise<SubtaskPayload[]> => {
    const rows = (await requireDb().all(
      `SELECT id, project_id AS projectId, task_id AS taskId, title, points,
              start_date AS startDate, end_date AS endDate, category, status, position,
              attachments, linked_note_ids AS linkedNoteIds, created_at AS createdAt
       FROM subtasks`,
    )) as unknown as SubtaskRow[];

    return rows.map((row) => ({
      id: String(row['id']),
      projectId: String(row['projectId']),
      taskId: String(row['taskId']),
      title: String(row['title']),
      points: Number(row['points']),
      startDate: (row['startDate'] as string | null) ?? null,
      endDate: (row['endDate'] as string | null) ?? null,
      category: String(row['category']),
      status: String(row['status']),
      position: Number(row['position']),
      attachments: JSON.parse(String(row['attachments'])) as SubtaskPayload['attachments'],
      linkedNoteIds: JSON.parse(String(row['linkedNoteIds'])) as readonly string[],
      createdAt: String(row['createdAt']),
    }));
  });

  ipcMain.handle(
    'subtasks:save',
    async (_event, subtasks: readonly SubtaskPayload[]): Promise<void> => {
      const d = requireDb();
      await replaceAll(d, 'subtasks', subtasks, (subtask) =>
        d.run(
          `INSERT INTO subtasks (id, project_id, task_id, title, points, start_date, end_date,
                                 category, status, position, attachments, linked_note_ids, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET title = excluded.title, points = excluded.points,
           start_date = excluded.start_date, end_date = excluded.end_date,
           category = excluded.category, status = excluded.status, position = excluded.position,
           attachments = excluded.attachments, linked_note_ids = excluded.linked_note_ids,
           created_at = excluded.created_at`,
          subtask.id,
          subtask.projectId,
          subtask.taskId,
          subtask.title,
          subtask.points,
          subtask.startDate,
          subtask.endDate,
          subtask.category,
          subtask.status,
          subtask.position,
          JSON.stringify(subtask.attachments),
          JSON.stringify(subtask.linkedNoteIds),
          subtask.createdAt,
        ),
      );
      await pruneOrphanAttachments(d);
    },
  );

  ipcMain.handle('task-results:load', async (): Promise<TaskResultPayload[]> => {
    const rows = (await requireDb().all(
      `SELECT id, project_id AS projectId, task_id AS taskId, body, created_at AS createdAt
       FROM task_results ORDER BY created_at DESC`,
    )) as unknown as TaskResultRow[];

    return rows.map((row) => ({
      id: String(row['id']),
      projectId: String(row['projectId']),
      taskId: String(row['taskId']),
      body: String(row['body']),
      createdAt: String(row['createdAt']),
    }));
  });

  ipcMain.handle(
    'task-results:save',
    async (_event, results: readonly TaskResultPayload[]): Promise<void> => {
      const d = requireDb();
      await replaceAll(d, 'task_results', results, (result) =>
        d.run(
          `INSERT INTO task_results (id, project_id, task_id, body, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id,
           task_id = excluded.task_id, body = excluded.body, created_at = excluded.created_at`,
          result.id,
          result.projectId,
          result.taskId,
          result.body,
          result.createdAt,
        ),
      );
    },
  );

  ipcMain.handle('notes:load', async (): Promise<NotePayload[]> => {
    const rows = (await requireDb().all(
      `SELECT id, project_id AS projectId, kind, title, body,
              file_name AS fileName, mime_type AS mimeType, size,
              created_at AS createdAt FROM notes`,
    )) as unknown as NoteRow[];

    return rows.map((row) => ({
      id: String(row['id']),
      projectId: String(row['projectId']),
      kind: String(row['kind']),
      title: String(row['title']),
      body: String(row['body']),
      attachment:
        typeof row['fileName'] === 'string'
          ? {
              fileName: row['fileName'],
              mimeType: String(row['mimeType']),
              size: Number(row['size']),
            }
          : null,
      createdAt: String(row['createdAt']),
    }));
  });

  ipcMain.handle('notes:save', async (_event, notes: readonly NotePayload[]): Promise<void> => {
    const d = requireDb();
    await replaceAll(d, 'notes', notes, (note) =>
      d.run(
        `INSERT INTO notes (id, project_id, kind, title, body, file_name, mime_type, size, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, body = excluded.body,
         file_name = excluded.file_name, mime_type = excluded.mime_type, size = excluded.size,
         created_at = excluded.created_at`,
        note.id,
        note.projectId,
        note.kind,
        note.title,
        note.body,
        note.attachment?.fileName ?? null,
        note.attachment?.mimeType ?? null,
        note.attachment?.size ?? null,
        note.createdAt,
      ),
    );
    await pruneOrphanAttachments(d);
  });

  ipcMain.handle('alerts:load', async (): Promise<AlertPayload[]> => {
    const rows = (await requireDb().all(
      `SELECT id, project_id AS projectId, title, note, start_date AS startDate,
              end_date AS endDate, remind_days_before AS remindDaysBefore, muted,
              snoozed_until AS snoozedUntil, last_notified_slot AS lastNotifiedSlot,
              created_at AS createdAt
       FROM project_alerts`,
    )) as unknown as AlertRow[];

    return rows.map((row) => ({
      id: String(row['id']),
      projectId: String(row['projectId']),
      title: String(row['title']),
      note: String(row['note']),
      startDate: String(row['startDate']),
      endDate: String(row['endDate']),
      remindDaysBefore: Number(row['remindDaysBefore']),
      muted: Number(row['muted']) === 1,
      snoozedUntil:
        typeof row['snoozedUntil'] === 'string' ? row['snoozedUntil'] : null,
      lastNotifiedSlot:
        typeof row['lastNotifiedSlot'] === 'string' ? row['lastNotifiedSlot'] : null,
      createdAt: String(row['createdAt']),
    }));
  });

  ipcMain.handle('alerts:save', async (_event, alerts: readonly AlertPayload[]): Promise<void> => {
    const d = requireDb();
    await replaceAll(d, 'project_alerts', alerts, (alert) =>
      d.run(
        `INSERT INTO project_alerts (id, project_id, title, note, start_date, end_date,
           remind_days_before, muted, snoozed_until, last_notified_slot, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id,
         title = excluded.title, note = excluded.note, start_date = excluded.start_date,
         end_date = excluded.end_date, remind_days_before = excluded.remind_days_before,
         muted = excluded.muted, snoozed_until = excluded.snoozed_until,
         last_notified_slot = excluded.last_notified_slot, created_at = excluded.created_at`,
        alert.id,
        alert.projectId,
        alert.title,
        alert.note,
        alert.startDate,
        alert.endDate,
        alert.remindDaysBefore,
        alert.muted ? 1 : 0,
        alert.snoozedUntil,
        alert.lastNotifiedSlot,
        alert.createdAt,
      ),
    );
  });

  ipcMain.handle(
    'alerts:notify',
    async (_event, notification: AlertNotificationPayload): Promise<void> => {
      showAlertNotification(notification);
    },
  );

  ipcMain.handle('activity:load', async (): Promise<ActivityEntryPayload[]> => {
    const rows = (await requireDb().all(
      `SELECT id, project_id AS projectId, type, at, subject, details FROM activity`,
    )) as unknown as ActivityRow[];

    return rows.map((row) => ({
      id: String(row['id']),
      projectId: String(row['projectId']),
      type: String(row['type']),
      at: String(row['at']),
      subject: String(row['subject']),
      details: JSON.parse(String(row['details'])) as ActivityEntryPayload['details'],
    }));
  });

  ipcMain.handle(
    'activity:save',
    async (_event, entries: readonly ActivityEntryPayload[]): Promise<void> => {
      const d = requireDb();
      await replaceAll(d, 'activity', entries, (entry) =>
        d.run(
          `INSERT INTO activity (id, project_id, type, at, subject, details)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET details = excluded.details`,
          entry.id,
          entry.projectId,
          entry.type,
          entry.at,
          entry.subject,
          JSON.stringify(entry.details),
        ),
      );
    },
  );

  ipcMain.handle('ai-settings:load', async (): Promise<AiSettingsPayload | null> => {
    const row = (await requireDb().get(
      'SELECT active, providers FROM ai_settings WHERE id = 1',
    )) as AiSettingsRow | undefined;
    const stored = parseStoredAiSettings(row);
    if (!stored) {
      return null;
    }

    // Stored keys never cross IPC: the renderer only learns whether one is
    // saved. The main process injects it when proxying provider requests.
    const providers: Record<string, ReturnType<typeof redactAiProvider>> = {};
    for (const [id, provider] of Object.entries(stored.providers)) {
      providers[id] = redactAiProvider(provider);
    }
    return { active: stored.active, providers };
  });

  ipcMain.handle('ai-settings:save', async (_event, settings: AiSettingsPayload): Promise<void> => {
    // An empty incoming key means "keep the saved one": the renderer never
    // receives the stored key, so it cannot echo it back on every save.
    const previous = parseStoredAiSettings(
      (await requireDb().get(
        'SELECT active, providers FROM ai_settings WHERE id = 1',
      )) as AiSettingsRow | undefined,
    );
    const merged: Record<string, { baseUrl: string; model: string; apiKey: string }> = {};
    const incoming = settings?.providers && typeof settings.providers === 'object'
      ? settings.providers
      : {};
    for (const [id, config] of Object.entries(incoming)) {
      if (!config || typeof config !== 'object') {
        continue;
      }
      const baseUrl = typeof config.baseUrl === 'string' ? config.baseUrl : '';
      const previousConfig = previous?.providers[id];
      const previousBaseUrl =
        typeof previousConfig?.baseUrl === 'string' ? previousConfig.baseUrl : '';
      merged[id] = {
        baseUrl,
        model: typeof config.model === 'string' ? config.model : '',
        apiKey: resolveSavedApiKey(
          baseUrl,
          typeof config.apiKey === 'string' ? config.apiKey : '',
          previousBaseUrl,
          storedProviderKey(previousConfig),
        ),
      };
    }
    await requireDb().run(
      `INSERT INTO ai_settings (id, active, providers) VALUES (1, ?, ?)
       ON CONFLICT(id) DO UPDATE SET active = excluded.active, providers = excluded.providers`,
      typeof settings?.active === 'string' ? settings.active : '',
      JSON.stringify(merged),
    );
  });

  ipcMain.handle(
    'ai-settings:list-opencode-models',
    async (_event, baseUrl: string, apiKey: string): Promise<readonly OpenCodeModelPayload[]> => {
      let key = typeof apiKey === 'string' ? apiKey.trim() : '';
      if (!key) {
        const stored = await loadStoredAiSettings();
        key = storedProviderKey(stored?.providers['opencode']);
      }
      return fetchOpenCodeModels(baseUrl, key);
    },
  );

  ipcMain.handle(
    'ai-settings:list-ollama-models',
    async (_event, baseUrl: string): Promise<{ ok: boolean; status: number; bodyText: string }> =>
      fetchOllamaTags(baseUrl),
  );

  // ---- AI provider proxy ---------------------------------------------------
  // Providers such as OpenAI, Anthropic or Zhipu never answer the browser
  // preflight, so a renderer fetch is CORS-rejected inside the shell. The
  // main process (Node) has no CORS: it performs the POST and returns the raw
  // status + body. Targets are restricted to the configured active provider's
  // base URL, and auth headers are injected here (renderer headers ignored);
  // `status: 0` reports an unreachable or rejected endpoint.

  ipcMain.handle(
    'request:postJson',
    async (
      _event,
      url: string,
      body: unknown,
      headers: Readonly<Record<string, string>>,
      timeoutMs: number,
    ): Promise<{ ok: boolean; status: number; bodyText: string }> => {
      const stored = await loadStoredAiSettings();
      const active = stored ? stored.providers[stored.active] : undefined;
      const baseUrl = active && typeof active.baseUrl === 'string' ? active.baseUrl : '';
      if (
        !stored ||
        !active ||
        typeof url !== 'string' ||
        !baseUrl ||
        !isAllowedAiTarget(url, baseUrl)
      ) {
        return { ok: false, status: 0, bodyText: '' };
      }

      const target = new URL(url);
      const safeHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...sanitizeAiForwardHeaders(headers),
        ...providerAuthHeaders(stored.active, storedProviderKey(active)),
      };

      const timeout = Math.min(Math.max(timeoutMs || 60_000, 1_000), 180_000);
      try {
        const response = await fetch(target.toString(), {
          method: 'POST',
          headers: safeHeaders,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeout),
        });
        return { ok: response.ok, status: response.status, bodyText: await response.text() };
      } catch {
        return { ok: false, status: 0, bodyText: '' };
      }
    },
  );

  // ---- Attachments -------------------------------------------------------
  // Keys mirror the web implementation: a note id, or `subtask:<sid>:<aid>`.

  ipcMain.handle(
    'attachments:save',
    async (_event, id: string, binary: AttachmentBinaryPayload): Promise<void> => {
      const d = requireDb();
      const subtaskId = parseSubtaskAttachmentKey(id);
      const data = Buffer.from(binary.data);

      if (subtaskId) {
        await d.run(
          `INSERT INTO subtask_attachments (id, subtask_id, file_name, mime_type, size, data)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET file_name = excluded.file_name,
           mime_type = excluded.mime_type, size = excluded.size, data = excluded.data`,
          id,
          subtaskId,
          binary.fileName,
          binary.mimeType,
          binary.size,
          data,
        );
        return;
      }

      await d.transaction(async () => {
        await d.run('DELETE FROM note_attachments WHERE note_id = ?', id);
        await d.run(
          `INSERT INTO note_attachments (note_id, file_name, mime_type, size, data)
           VALUES (?, ?, ?, ?, ?)`,
          id,
          binary.fileName,
          binary.mimeType,
          binary.size,
          data,
        );
      });
    },
  );

  ipcMain.handle(
    'attachments:load',
    async (_event, id: string): Promise<AttachmentBinaryPayload | null> => {
      const d = requireDb();
      const row = (
        parseSubtaskAttachmentKey(id)
          ? await d.get(
              `SELECT file_name AS fileName, mime_type AS mimeType, size, data
             FROM subtask_attachments WHERE id = ?`,
              id,
            )
          : await d.get(
              `SELECT file_name AS fileName, mime_type AS mimeType, size, data
             FROM note_attachments WHERE note_id = ? ORDER BY id DESC LIMIT 1`,
              id,
            )
      ) as AttachmentRow | undefined;

      if (!row) {
        return null;
      }

      return {
        fileName: String(row['fileName']),
        mimeType: String(row['mimeType']),
        size: Number(row['size']),
        data: new Uint8Array(row['data'] as Buffer),
      };
    },
  );

  ipcMain.handle('attachments:remove', async (_event, id: string): Promise<void> => {
    const d = requireDb();
    if (parseSubtaskAttachmentKey(id)) {
      await d.run('DELETE FROM subtask_attachments WHERE id = ?', id);
      return;
    }

    await d.run('DELETE FROM note_attachments WHERE note_id = ?', id);
  });

  ipcMain.handle('preferences:getActiveProjectId', async (): Promise<string | null> => {
    return getMeta(requireDb(), 'active_project_id');
  });

  ipcMain.handle(
    'preferences:setActiveProjectId',
    async (_event, projectId: string): Promise<void> => {
      await setMeta(requireDb(), 'active_project_id', projectId);
    },
  );

  ipcMain.handle('preferences:getTheme', async (): Promise<string> => {
    return (await getMeta(requireDb(), 'theme')) ?? 'system';
  });

  ipcMain.handle('preferences:setTheme', async (_event, mode: string): Promise<void> => {
    await setMeta(requireDb(), 'theme', mode);
  });

  ipcMain.handle('preferences:getCelebrations', async (): Promise<string> => {
    return (await getMeta(requireDb(), 'celebrations')) ?? '1';
  });

  ipcMain.handle('preferences:setCelebrations', async (_event, enabled: boolean): Promise<void> => {
    await setMeta(requireDb(), 'celebrations', enabled ? '1' : '0');
  });

  ipcMain.handle('preferences:getSound', async (): Promise<string> => {
    return (await getMeta(requireDb(), 'celebrations_sound')) ?? '1';
  });

  ipcMain.handle('preferences:setSound', async (_event, enabled: boolean): Promise<void> => {
    await setMeta(requireDb(), 'celebrations_sound', enabled ? '1' : '0');
  });

  ipcMain.handle('storage:isMigrated', async (): Promise<boolean> => {
    return (await getMeta(requireDb(), 'migrated')) === '1';
  });

  ipcMain.handle('storage:setMigrated', async (): Promise<void> => {
    await setMeta(requireDb(), 'migrated', '1');
    await setMeta(requireDb(), 'schema_version', SCHEMA_VERSION);
  });

  // ---- Cloud sync (HU-013) ------------------------------------------------
  // Failures are reported as status.error, never as bridge rejections.

  ipcMain.handle('sync:getStatus', async () => {
    try {
      return await requireSyncService().getStatus();
    } catch (error: unknown) {
      return unavailableStatus(error);
    }
  });

  ipcMain.handle('sync:start', async () => {
    try {
      return await requireSyncService().start();
    } catch (error: unknown) {
      return unavailableStatus(error);
    }
  });

  ipcMain.handle('sync:disconnect', async () => {
    try {
      return await requireSyncService().disconnect();
    } catch (error: unknown) {
      return unavailableStatus(error);
    }
  });

  ipcMain.handle('sync:resolveConflict', async (_event, choice: SyncConflictChoice) => {
    try {
      return await requireSyncService().resolveConflict(choice);
    } catch (error: unknown) {
      return unavailableStatus(error);
    }
  });

  // ---- Agent runner (HU-022 Fase 1) ---------------------------------------
  // Config is stored in the meta table (no schema change); runs spawn the CLI
  // with an argv array (never shell:true) inside the configured working dir.

  ipcMain.handle('agent:detect', async (_event, cli: string) => {
    return agentRunner.detect(cli === 'opencode' ? 'opencode' : 'claude');
  });

  ipcMain.handle('agent:run', async (event, request: AgentRunRequestPayload) => {
    // Defensive payload validation: unknown callers must not crash main.
    if (
      !request ||
      typeof request.runId !== 'string' ||
      typeof request.prompt !== 'string' ||
      typeof request.workingDir !== 'string'
    ) {
      return { ok: false, durationMs: 0, output: '', error: 'Invalid run request.' };
    }
    const cli = request.cli === 'opencode' ? 'opencode' : 'claude';
    const resumeSessionId =
      typeof request.resumeSessionId === 'string' && request.resumeSessionId
        ? request.resumeSessionId
        : null;
    return agentRunner.run(
      { ...request, cli, resumeSessionId },
      // Fase 3: stream complete stdout lines to the exact sender window.
      (line) => {
        if (!event.sender.isDestroyed()) {
          event.sender.send('agent:output', { runId: request.runId, line });
        }
      },
    );
  });

  ipcMain.handle('agent:cancel', async (_event, runId: string): Promise<void> => {
    if (typeof runId === 'string') {
      agentRunner.cancel(runId);
    }
  });

  ipcMain.handle(
    'agent:readFile',
    async (_event, workingDir: string, relativePath: string) =>
      agentRunner.readFile(workingDir, relativePath),
  );

  // Native folder chooser for the per-project working directory. Never throws
  // across IPC: a cancelled or failed dialog resolves to `null`.
  ipcMain.handle('agent:pickDirectory', async (): Promise<string | null> => {
    try {
      const result = await dialog.showOpenDialog({
        title: 'Select the agent working directory',
        properties: ['openDirectory', 'createDirectory'],
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    } catch {
      return null;
    }
  });

  ipcMain.handle(
    'agent-config:get',
    async (_event, projectId: string): Promise<AgentConfigPayload | null> => {
      if (typeof projectId !== 'string') {
        return null;
      }
      // The config is stored as a JSON string: parse it before validating,
      // otherwise the guard rejects the raw string and the saved config never
      // loads back (the UI then claims the project has no configuration).
      const raw = await getMeta(requireDb(), `agent_config:${projectId}`);
      if (!raw) {
        return null;
      }
      try {
        return toAgentConfigPayload(JSON.parse(raw));
      } catch {
        return null;
      }
    },
  );

  ipcMain.handle(
    'agent-config:save',
    async (_event, projectId: string, config: AgentConfigPayload): Promise<void> => {
      if (typeof projectId !== 'string' || !toAgentConfigPayload(config)) {
        throw new Error('Invalid agent configuration.');
      }
      await setMeta(requireDb(), `agent_config:${projectId}`, JSON.stringify(config));
    },
  );

  // ---- Workspace backup import (HU-010) ------------------------------------
  // The renderer validates the file (backup.model.validateBackup); the main
  // process applies it in ONE transaction: children are deleted first (the
  // FK cascade removes the rest), then everything is re-inserted parents-first
  // and the binaries are written back. Always returns dataReplaced semantics:
  // the renderer reloads after a successful import.

  ipcMain.handle(
    'backup:import',
    async (_event, backup: WorkspaceBackupPayload): Promise<BackupImportResult> => {
      try {
        if (!backup || backup.format !== 'track-work-backup' || backup.version !== 1) {
          return { ok: false, error: 'Invalid backup format.' };
        }

        const d = requireDb();
        const counts = {
          projects: backup.projects.length,
          tasks: backup.tasks.length,
          taskResults: backup.taskResults?.length ?? 0,
          subtasks: backup.subtasks.length,
          notes: backup.notes.length,
          alerts: backup.alerts?.length ?? 0,
        };

        await d.transaction(async () => {
          // Children without an FK first, then the cascade root.
          await d.run('DELETE FROM subtask_attachments');
          await d.run('DELETE FROM note_attachments');
          await d.run('DELETE FROM projects');

          for (const project of orderParentsFirst(backup.projects)) {
            await d.run(
              `INSERT INTO projects (id, title, description, start_date, end_date, parent_id, measurement, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              project.id,
              project.title,
              project.description,
              project.startDate,
              project.endDate,
              project.parentId ?? null,
              project.measurement ?? 'points',
              project.createdAt,
            );
          }

          for (const task of backup.tasks) {
            await d.run(
              `INSERT INTO tasks (id, project_id, title, note, status, points)
               VALUES (?, ?, ?, ?, ?, ?)`,
              task.id,
              task.projectId,
              task.title,
              task.note,
              task.status,
              task.points,
            );
          }

          for (const result of backup.taskResults ?? []) {
            await d.run(
              `INSERT INTO task_results (id, project_id, task_id, body, created_at)
               VALUES (?, ?, ?, ?, ?)`,
              result.id,
              result.projectId,
              result.taskId,
              result.body,
              result.createdAt,
            );
          }

          for (const subtask of backup.subtasks) {
            await d.run(
              `INSERT INTO subtasks (id, project_id, task_id, title, points, start_date, end_date,
                                     category, status, position, attachments, linked_note_ids, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              subtask.id,
              subtask.projectId,
              subtask.taskId,
              subtask.title,
              subtask.points,
              subtask.startDate,
              subtask.endDate,
              subtask.category,
              subtask.status,
              subtask.position,
              JSON.stringify(subtask.attachments),
              JSON.stringify(subtask.linkedNoteIds),
              subtask.createdAt,
            );
          }

          for (const note of backup.notes) {
            await d.run(
              `INSERT INTO notes (id, project_id, kind, title, body, file_name, mime_type, size, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              note.id,
              note.projectId,
              note.kind,
              note.title,
              note.body,
              note.attachment?.fileName ?? null,
              note.attachment?.mimeType ?? null,
              note.attachment?.size ?? null,
              note.createdAt,
            );
          }

          for (const alert of backup.alerts ?? []) {
            await d.run(
              `INSERT INTO project_alerts (id, project_id, title, note, start_date, end_date,
                 remind_days_before, muted, snoozed_until, last_notified_slot, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              alert.id,
              alert.projectId,
              alert.title,
              alert.note,
              alert.startDate,
              alert.endDate,
              alert.remindDaysBefore,
              alert.muted ? 1 : 0,
              alert.snoozedUntil,
              alert.lastNotifiedSlot,
              alert.createdAt,
            );
          }

          for (const entry of backup.activity) {
            await d.run(
              `INSERT INTO activity (id, project_id, type, at, subject, details)
               VALUES (?, ?, ?, ?, ?, ?)`,
              entry.id,
              entry.projectId,
              entry.type,
              entry.at,
              entry.subject,
              JSON.stringify(entry.details),
            );
          }

          if (backup.aiSettings && backup.aiSettings.active) {
            await d.run(
              `INSERT INTO ai_settings (id, active, providers) VALUES (1, ?, ?)
               ON CONFLICT(id) DO UPDATE SET active = excluded.active, providers = excluded.providers`,
              backup.aiSettings.active,
              JSON.stringify(backup.aiSettings.providers),
            );
          }

          for (const attachment of backup.attachments) {
            const data = Buffer.from(attachment.data, 'base64');
            const subtaskId = parseSubtaskAttachmentKey(attachment.key);
            if (subtaskId) {
              await d.run(
                `INSERT INTO subtask_attachments (id, subtask_id, file_name, mime_type, size, data)
                 VALUES (?, ?, ?, ?, ?, ?)`,
                attachment.key,
                subtaskId,
                attachment.fileName,
                attachment.mimeType,
                attachment.size,
                data,
              );
            } else {
              await d.run(
                `INSERT INTO note_attachments (note_id, file_name, mime_type, size, data)
                 VALUES (?, ?, ?, ?, ?)`,
                attachment.key,
                attachment.fileName,
                attachment.mimeType,
                attachment.size,
                data,
              );
            }
          }

          // Point the selection at the first root of the imported tree.
          const firstRoot = backup.projects.find((project) => !project.parentId)?.id ?? null;
          if (firstRoot) {
            await setMeta(d, 'active_project_id', firstRoot);
          } else {
            await d.run('DELETE FROM meta WHERE key = ?', 'active_project_id');
          }
        });

        return { ok: true, counts };
      } catch (error: unknown) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'Import failed.',
        };
      }
    },
  );

  // ---- Mini progress widget ------------------------------------------------

  ipcMain.handle('widget:close', (): void => {
    destroyWidgetWindow();
  });

  ipcMain.handle('widget:open-workspace', (_event, projectId: unknown): void => {
    openMainWindow(typeof projectId === 'string' && projectId ? projectId : null);
  });
}

/**
 * Fallback status when the sync service itself cannot even be created
 * (e.g. safeStorage unavailable): the renderer gets an actionable error
 * instead of an IPC rejection.
 */
function unavailableStatus(error: unknown) {
  return {
    available: true,
    configured: false,
    connected: false,
    accountEmail: null,
    lastSyncTime: null,
    conflictPending: false,
    conflictFile: null,
    inFlight: false,
    dataReplaced: false,
    error: error instanceof Error ? error.message : String(error),
  };
}

/**
 * Orders projects roots-first so every parent row exists before its children
 * are inserted (the foreign key is enforced per statement).
 */
function orderParentsFirst(projects: readonly ProjectPayload[]): readonly ProjectPayload[] {
  const result: ProjectPayload[] = [];
  const emitted = new Set<string>();
  const pending = [...projects];

  while (pending.length) {
    const readyIndex = pending.findIndex(
      (project) => !project.parentId || emitted.has(project.parentId),
    );
    // A cycle can never happen (the domain rejects it); fall back to the head.
    const index = readyIndex >= 0 ? readyIndex : 0;
    const [project] = pending.splice(index, 1);
    emitted.add(project.id);
    result.push(project);
  }

  return result;
}

/** Splits `subtask:<subtaskId>:<attachmentId>` keys used by subtask files. */
function parseSubtaskAttachmentKey(id: string): string | null {
  const prefix = 'subtask:';
  if (!id.startsWith(prefix)) {
    return null;
  }

  const rest = id.slice(prefix.length);
  const separator = rest.indexOf(':');
  return separator > 0 ? rest.slice(0, separator) : null;
}

/** Validates an unknown value into an agent config payload (or `null`). */
function toAgentConfigPayload(value: unknown): AgentConfigPayload | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const record = value as Record<string, unknown>;
  const workingDir = record['workingDir'];
  const cli = record['cli'];
  if (typeof workingDir !== 'string' || !workingDir.trim()) {
    return null;
  }
  return {
    workingDir: workingDir.trim(),
    cli: cli === 'opencode' ? 'opencode' : 'claude',
    autoApprove: record['autoApprove'] === true,
    allowCommands: record['allowCommands'] === true,
  };
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 480,
    minHeight: 600,
    backgroundColor: '#eef3ee',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow = window;

  // Hardening: block external navigation, child windows and webview injection.
  hardenWindow(window);

  // Mini progress widget: create on minimize, destroy on restore/show/close.
  window.on('minimize', () => createWidgetWindow());
  window.on('restore', () => destroyWidgetWindow());
  window.on('show', () => destroyWidgetWindow());
  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
    destroyWidgetWindow();
  });

  // No remote content: only the local build or the local dev server.
  loadRenderer(window);

  // Headless smoke probe (TRACKWORK_PROBE=1): captures what actually rendered
  // and exits, so CI/scripts can verify the packaged build without a display.
  if (process.env['TRACKWORK_PROBE']) {
    window.webContents.on('console-message', (_event, level, message) => {
      if (level >= 2) {
        console.log('[renderer-error]', String(message).slice(0, 200));
      }
    });
    window.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const text = await window.webContents.executeJavaScript(
            'document.body.innerText.slice(0, 300)',
          );
          console.log('[probe] visible text:', JSON.stringify(text));
          const shotPath = process.env['TRACKWORK_PROBE_SHOT'];
          if (shotPath) {
            const image = await window.webContents.capturePage();
            fs.writeFileSync(shotPath, image.toPNG());
            console.log('[probe] screenshot saved:', shotPath);
          }
        } catch (error) {
          console.log('[probe] failed:', error instanceof Error ? error.message : error);
        }
        app.exit(0);
      }, 6000);
    });
  }
}

app
  .whenReady()
  .then(async () => {
    installStrictContentSecurityPolicy();
    dbPassword = await resolveDatabasePassword();
    db = await openDatabase(path.join(app.getPath('userData'), DB_FILE), dbPassword);
    registerIpcHandlers();
    createWindow();
    // Windows needs the app id before the first notification is shown.
    if (process.platform === 'win32') {
      app.setAppUserModelId('com.trackwork.app');
    }
    startAlertTicker();

    const mcpAuthToken = resolveMcpAuthToken();
    startMcpServer({
      getDb: requireDb,
      getAppVersion: () => app.getVersion(),
      notifyWorkspaceChanged: (scopes) => broadcastWorkspaceChanged(scopes, 'mcp'),
      logMcpCall: appendMcpAudit,
      requiredAuthToken: mcpAuthToken ?? undefined,
      focusMainWindow: () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) {
            mainWindow.restore();
          }
          mainWindow.show();
          mainWindow.focus();
        }
      },
    })
      .then((handle) => {
        mcpServer = handle;
        console.log(
          `[mcp] trackwork-mcp listening on http://127.0.0.1:${handle.port}/mcp` +
            ` (auth: ${mcpAuthToken ? 'bearer' : 'none'})`,
        );
      })
      .catch((error: unknown) => {
        console.error('[mcp] failed to start, continuing without it:', error);
      });

    app.on('activate', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        openMainWindow();
      } else {
        createWindow();
      }
    });
  })
  .catch((error: unknown) => {
    dialog.showErrorBox(
      'TrackWork cannot open its database',
      error instanceof Error ? error.message : String(error),
    );
    app.quit();
  });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  agentRunner.killAll();
  void mcpServer?.close();
  void db?.close();
});
