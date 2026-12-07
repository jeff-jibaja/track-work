/**
 * HU-023: turns raw agent CLI stream lines into human-readable activity.
 *
 * The CLIs emit JSONL tool events (`assistant`/`tool_use` for claude, `tool`
 * for opencode). Showing that verbatim is unreadable, so this pure module maps
 * each event to a short, friendly step ("Editing button.ts", "Running npm
 * test") that the run UI can render as a timeline. The raw log is still kept
 * behind an opt-in "technical log" toggle.
 */

export type AgentActivityKind =
  | 'think'
  | 'read'
  | 'edit'
  | 'search'
  | 'command'
  | 'plan'
  | 'web'
  | 'status'
  | 'other';

/** One friendly step of the run timeline. */
export interface AgentActivityItem {
  /** Stable id for `@for` tracking (module counter keeps it unique). */
  readonly id: string;
  readonly kind: AgentActivityKind;
  readonly label: string;
  /** Extra context, e.g. the full path or command (single line). */
  readonly detail: string | null;
  /** Consecutive identical steps are merged and counted instead of repeated. */
  readonly count: number;
}

/** Activity draft produced by parsing one line (no id/count yet). */
export interface AgentActivityDraft {
  readonly kind: AgentActivityKind;
  readonly label: string;
  readonly detail?: string | null;
}

/** Timeline cap: the UI only ever shows the recent history. */
export const MAX_ACTIVITY_ITEMS = 120;

const MAX_LABEL = 160;
const MAX_DETAIL = 240;

let activitySeq = 0;

/** Collapses whitespace and truncates a text to one readable line. */
function oneLine(value: string, max = MAX_LABEL): string {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** Keeps the last two path segments (`src/components/button.ts`). */
function shortPath(path: string): string {
  const parts = path.split(/[/\\]/).filter(Boolean);
  return parts.slice(-2).join('/') || path;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

/** First non-empty string among the given keys of a tool input. */
function firstInput(input: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = readString(input[key]);
    if (value) {
      return value;
    }
  }
  return null;
}

/** Maps a tool invocation (name + input) to a friendly step. */
function toolActivity(name: string, input: Record<string, unknown>): AgentActivityDraft {
  const tool = name.toLowerCase();
  const path = firstInput(input, ['file_path', 'filePath', 'path', 'file']);
  const pattern = firstInput(input, ['pattern', 'query', 'glob']);
  const command = firstInput(input, ['command', 'cmd']);
  const description = firstInput(input, ['description', 'prompt', 'subagent_type']);

  switch (tool) {
    case 'read':
    case 'readfile':
      return {
        kind: 'read',
        label: `Reading ${path ? shortPath(path) : 'a file'}`,
        detail: path ?? null,
      };
    case 'edit':
    case 'multiedit':
    case 'patch':
      return {
        kind: 'edit',
        label: `Editing ${path ? shortPath(path) : 'a file'}`,
        detail: path ?? null,
      };
    case 'write':
    case 'writefile':
    case 'notebookedit':
      return {
        kind: 'edit',
        label: `Writing ${path ? shortPath(path) : 'a file'}`,
        detail: path ?? null,
      };
    case 'grep':
    case 'grepsearch':
      return {
        kind: 'search',
        label: `Searching for ${pattern ? `“${oneLine(pattern, 60)}”` : 'text'}`,
        detail: pattern ?? null,
      };
    case 'glob':
    case 'list':
    case 'ls':
      return {
        kind: 'search',
        label: `Looking for ${pattern ? `“${oneLine(pattern, 60)}”` : 'files'}`,
        detail: pattern ?? null,
      };
    case 'bash':
    case 'shell':
    case 'execute':
      return {
        kind: 'command',
        label: `Running ${command ? oneLine(command, 90) : 'a command'}`,
        detail: command ?? null,
      };
    case 'todowrite':
    case 'todoread':
    case 'todo':
      return { kind: 'plan', label: 'Updating the plan', detail: null };
    case 'webfetch':
    case 'websearch':
      return {
        kind: 'web',
        label: 'Looking something up online',
        detail: firstInput(input, ['url', 'query']),
      };
    case 'task':
    case 'agent':
      return {
        kind: 'other',
        label: `Delegating ${description ? `“${oneLine(description, 80)}”` : 'a sub-task'}`,
        detail: description ?? null,
      };
    default:
      return {
        kind: 'other',
        label: `Using ${name || 'a tool'}`,
        detail: path ?? command ?? pattern ?? null,
      };
  }
}

/** Friendly step for one claude `assistant` message content block. */
function claudeBlockActivity(block: Record<string, unknown>): AgentActivityDraft | null {
  if (block['type'] === 'text') {
    const text = readString(block['text']);
    return text ? { kind: 'think', label: oneLine(text), detail: null } : null;
  }
  if (block['type'] === 'tool_use') {
    const name = readString(block['name']) ?? '';
    const input = asRecord(block['input']) ?? {};
    return toolActivity(name, input);
  }
  return null;
}

/** Parses one opencode `tool` event part. */
function opencodeToolActivity(part: Record<string, unknown>): AgentActivityDraft | null {
  const state = asRecord(part['state']) ?? {};
  // Completed events repeat the same tool: only the start is interesting.
  const status = readString(state['status']);
  if (status === 'completed' || status === 'error') {
    return null;
  }
  const name = readString(part['tool']) ?? readString(part['name']) ?? '';
  const input = asRecord(state['input']) ?? asRecord(part['input']) ?? {};
  return toolActivity(name, input);
}

/**
 * Parses ONE streamed line into a friendly step, or `null` for events that
 * carry no user-facing meaning (hooks, tool results, empty lines).
 */
export function parseActivityLine(line: string): AgentActivityDraft | null {
  const trimmed = line.trim();
  if (!trimmed) {
    return null;
  }

  let event: Record<string, unknown> | null = null;
  try {
    event = asRecord(JSON.parse(trimmed));
  } catch {
    event = null;
  }

  if (!event) {
    // Plain-text fallback (legacy output): still better than showing nothing.
    return { kind: 'status', label: oneLine(trimmed), detail: null };
  }

  const type = readString(event['type']) ?? '';

  if (type === 'assistant') {
    const message = asRecord(event['message']);
    const content = message?.['content'];
    if (!Array.isArray(content)) {
      return null;
    }
    const drafts = content
      .map((block) => {
        const record = asRecord(block);
        return record ? claudeBlockActivity(record) : null;
      })
      .filter((draft): draft is AgentActivityDraft => draft !== null);
    // One line may hold text + tool calls; the store appends one draft per line,
    // so keep the most specific (the last tool call) and let text go first.
    return drafts.length ? drafts[drafts.length - 1] : null;
  }

  if (type === 'tool') {
    const part = asRecord(event['part']) ?? event;
    return opencodeToolActivity(part);
  }

  if (type === 'text') {
    const part = asRecord(event['part']) ?? event;
    const text = readString(part['text']);
    return text ? { kind: 'think', label: oneLine(text), detail: null } : null;
  }

  if (type === 'result') {
    return { kind: 'status', label: 'Run finished', detail: null };
  }

  if (type === 'system' && event['subtype'] === 'init') {
    return { kind: 'status', label: 'Session started', detail: null };
  }

  // Hooks, tool results, step boundaries and unknown events: no UI value.
  return null;
}

/** Exports the path shortener for the timeline detail rows. */
export { shortPath };

/**
 * Appends a draft to the timeline, merging consecutive identical steps into a
 * single counted row and capping the history at `max` items.
 */
export function appendActivity(
  items: readonly AgentActivityItem[],
  draft: AgentActivityDraft | null,
  max = MAX_ACTIVITY_ITEMS,
): readonly AgentActivityItem[] {
  if (!draft) {
    return items;
  }

  const label = oneLine(draft.label);
  const detail = draft.detail ? oneLine(draft.detail, MAX_DETAIL) : null;
  const last = items[items.length - 1];

  if (last && last.kind === draft.kind && last.label === label && last.detail === detail) {
    return [...items.slice(0, -1), { ...last, count: last.count + 1 }];
  }

  activitySeq += 1;
  const next: AgentActivityItem = {
    id: `activity-${activitySeq}`,
    kind: draft.kind,
    label,
    detail,
    count: 1,
  };
  const appended = [...items, next];
  return appended.length > max ? appended.slice(appended.length - max) : appended;
}
