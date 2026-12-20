import { contextBridge, ipcRenderer } from 'electron';
import type {
  AgentOutputPayload,
  AlertFocusPayload,
  TrackworkBridge,
  WorkspaceChangedPayload,
} from './bridge-model';

/**
 * Thin typed bridge: every method is a direct `ipcRenderer.invoke` with no
 * logic, so the renderer never touches Node or Electron APIs.
 */
const bridge: TrackworkBridge = {
  tasks: {
    load: () => ipcRenderer.invoke('tasks:load'),
    save: (tasks) => ipcRenderer.invoke('tasks:save', tasks),
  },
  projects: {
    load: () => ipcRenderer.invoke('projects:load'),
    save: (projects) => ipcRenderer.invoke('projects:save', projects),
    delete: (projectIds) => ipcRenderer.invoke('projects:delete', projectIds),
  },
  subtasks: {
    load: () => ipcRenderer.invoke('subtasks:load'),
    save: (subtasks) => ipcRenderer.invoke('subtasks:save', subtasks),
  },
  taskResults: {
    load: () => ipcRenderer.invoke('task-results:load'),
    save: (results) => ipcRenderer.invoke('task-results:save', results),
  },
  notes: {
    load: () => ipcRenderer.invoke('notes:load'),
    save: (notes) => ipcRenderer.invoke('notes:save', notes),
  },
  alerts: {
    load: () => ipcRenderer.invoke('alerts:load'),
    save: (alerts) => ipcRenderer.invoke('alerts:save', alerts),
    notify: (notification) => ipcRenderer.invoke('alerts:notify', notification),
    // Main-process heartbeat: a minimized window may throttle its own timers,
    // so the scheduler is woken up from here at least once a minute.
    onTick: (onTick) => {
      const handler = (): void => onTick();
      ipcRenderer.on('alerts:tick', handler);
      return () => {
        ipcRenderer.removeListener('alerts:tick', handler);
      };
    },
    onOpen: (onOpen) => {
      const handler = (_event: unknown, payload: AlertFocusPayload): void => {
        if (payload && typeof payload.projectId === 'string') {
          onOpen(payload);
        }
      };
      ipcRenderer.on('alerts:open', handler);
      return () => {
        ipcRenderer.removeListener('alerts:open', handler);
      };
    },
  },
  activity: {
    load: () => ipcRenderer.invoke('activity:load'),
    save: (entries) => ipcRenderer.invoke('activity:save', entries),
  },
  aiSettings: {
    load: () => ipcRenderer.invoke('ai-settings:load'),
    save: (settings) => ipcRenderer.invoke('ai-settings:save', settings),
    listOpenCodeModels: (baseUrl, apiKey) =>
      ipcRenderer.invoke('ai-settings:list-opencode-models', baseUrl, apiKey),
    listOllamaModels: (baseUrl) =>
      ipcRenderer.invoke('ai-settings:list-ollama-models', baseUrl),
  },
  preferences: {
    getActiveProjectId: () => ipcRenderer.invoke('preferences:getActiveProjectId'),
    setActiveProjectId: (projectId) =>
      ipcRenderer.invoke('preferences:setActiveProjectId', projectId),
    getTheme: () => ipcRenderer.invoke('preferences:getTheme'),
    setTheme: (mode) => ipcRenderer.invoke('preferences:setTheme', mode),
    getCelebrations: () => ipcRenderer.invoke('preferences:getCelebrations'),
    setCelebrations: (enabled) => ipcRenderer.invoke('preferences:setCelebrations', enabled),
    getSound: () => ipcRenderer.invoke('preferences:getSound'),
    setSound: (enabled) => ipcRenderer.invoke('preferences:setSound', enabled),
  },
  attachments: {
    save: (id, binary) => ipcRenderer.invoke('attachments:save', id, binary),
    load: (id) => ipcRenderer.invoke('attachments:load', id),
    remove: (id) => ipcRenderer.invoke('attachments:remove', id),
  },
  storage: {
    isMigrated: () => ipcRenderer.invoke('storage:isMigrated'),
    setMigrated: () => ipcRenderer.invoke('storage:setMigrated'),
  },
  sync: {
    getStatus: () => ipcRenderer.invoke('sync:getStatus'),
    start: () => ipcRenderer.invoke('sync:start'),
    disconnect: () => ipcRenderer.invoke('sync:disconnect'),
    resolveConflict: (choice) => ipcRenderer.invoke('sync:resolveConflict', choice),
  },
  backup: {
    import: (backup) => ipcRenderer.invoke('backup:import', backup),
  },
  request: {
    postJson: (url, body, headers, timeoutMs) =>
      ipcRenderer.invoke('request:postJson', url, body, headers, timeoutMs),
  },
  workspace: {
    // External writes (MCP tools) invalidate the renderer's cached rows.
    onChanged: (onChange) => {
      const handler = (_event: unknown, payload: WorkspaceChangedPayload): void => {
        if (payload && Array.isArray(payload.scopes)) {
          onChange(payload);
        }
      };
      ipcRenderer.on('workspace:changed', handler);
      return () => {
        ipcRenderer.removeListener('workspace:changed', handler);
      };
    },
  },
  agent: {
    detect: (cli) => ipcRenderer.invoke('agent:detect', cli),
    run: (request) => ipcRenderer.invoke('agent:run', request),
    cancel: (runId) => ipcRenderer.invoke('agent:cancel', runId),
    // Fase 3: one ipcRenderer.on per subscription; the returned unsubscribe
    // removes the exact listener (no leaked subscriptions across runs).
    onOutput: (runId, onLine) => {
      const handler = (_event: unknown, payload: AgentOutputPayload): void => {
        if (payload && payload.runId === runId && typeof payload.line === 'string') {
          onLine(payload.line);
        }
      };
      ipcRenderer.on('agent:output', handler);
      return () => {
        ipcRenderer.removeListener('agent:output', handler);
      };
    },
    readFile: (workingDir, relativePath) =>
      ipcRenderer.invoke('agent:readFile', workingDir, relativePath),
    pickDirectory: () => ipcRenderer.invoke('agent:pickDirectory'),
    getConfig: (projectId) => ipcRenderer.invoke('agent-config:get', projectId),
    saveConfig: (projectId, config) =>
      ipcRenderer.invoke('agent-config:save', projectId, config),
  },
  widget: {
    close: () => ipcRenderer.invoke('widget:close'),
    openWorkspace: (projectId) => ipcRenderer.invoke('widget:open-workspace', projectId ?? null),
    onOpenProject: (onOpen) => {
      const handler = (_event: unknown, projectId: unknown): void => {
        if (typeof projectId === 'string' && projectId) {
          onOpen(projectId);
        }
      };
      ipcRenderer.on('widget:open-project', handler);
      return () => {
        ipcRenderer.removeListener('widget:open-project', handler);
      };
    },
  },
};

contextBridge.exposeInMainWorld('trackwork', bridge);
