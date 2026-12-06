/**
 * Renderer-side CLI output parser for the agent runner (HU-022 Fases 2-3).
 *
 * DUPLICATED on purpose from `electron/agent-cli.ts`: the Electron tsconfig
 * has `rootDir: electron`, so `src/` cannot import from it and Electron
 * cannot import from `src/`. Keep both copies behaviourally identical — the
 * spec `agent-cli.spec.ts` pins the command lines and this file pins the
 * output contract.
 *
 * Protocol (verified per CLI):
 * - claude: `--output-format stream-json --verbose` emits JSONL events; the
 *   final `result` event carries the answer text and the `session_id`.
 * - opencode: `run --format json` emits JSONL events (`type: "text"` lines
 *   carry `part.text`; every line carries `sessionID`).
 *
 * If a CLI ever stops emitting JSON, `parseCliOutput` degrades gracefully to
 * treating the raw stdout as plain text (session id then stays `null` and
 * resume falls back to a fresh run that re-includes the blocker report).
 */

export type AgentCliName = 'claude' | 'opencode';

/** Result of parsing a CLI run's stdout (Fase 2). */
export interface ParsedCliOutput {
  /** The agent's answer text (JSON events flattened, or raw fallback). */
  readonly text: string;
  /** Session id for resume; `null` when the CLI did not report one. */
  readonly sessionId: string | null;
}

/**
 * Parses ONE JSON object defensively; returns `null` for anything that is not
 * a plain JSON object (non-JSON lines are expected in mixed stderr streams).
 */
function parseJsonObject(line: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(line);
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // Not JSON: tolerated (plain text or log noise).
  }
  return null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Flattens claude `assistant` events: text blocks inside `message.content`. */
function claudeAssistantText(event: Record<string, unknown>): string {
  const message = event['message'];
  if (!message || typeof message !== 'object') {
    return '';
  }
  const content = (message as Record<string, unknown>)['content'];
  if (!Array.isArray(content)) {
    return '';
  }
  return content
    .map((block) =>
      block && typeof block === 'object' && (block as Record<string, unknown>)['type'] === 'text'
        ? readString((block as Record<string, unknown>)['text']) ?? ''
        : '',
    )
    .filter((text) => text.length > 0)
    .join('\n');
}

/**
 * Parses a CLI run's stdout into answer text + session id. Tolerates mixed
 * stderr noise: only lines that parse as JSON objects contribute. When NO
 * line parses as JSON, the raw output is returned verbatim (text fallback).
 */
export function parseCliOutput(cli: AgentCliName, raw: string): ParsedCliOutput {
  let sessionId: string | null = null;
  const texts: string[] = [];
  let resultText: string | null = null;
  let sawJson = false;

  for (const line of raw.split('\n')) {
    const event = parseJsonObject(line.trim());
    if (!event) {
      continue;
    }
    sawJson = true;

    const reported =
      readString(event['session_id']) ?? readString(event['sessionID']) ?? readString(event['sessionId']);
    if (reported) {
      sessionId = reported;
    }

    if (cli === 'claude') {
      if (event['type'] === 'result') {
        resultText = readString(event['result']);
      } else if (event['type'] === 'assistant') {
        const text = claudeAssistantText(event);
        if (text) {
          texts.push(text);
        }
      }
    } else if (event['type'] === 'text') {
      const part = event['part'];
      const text =
        part && typeof part === 'object' ? readString((part as Record<string, unknown>)['text']) : null;
      if (text) {
        texts.push(text);
      }
    }
  }

  if (!sawJson) {
    // Legacy/plain text output (`--output-format text` or unexpected CLI).
    return { text: raw, sessionId: null };
  }

  const text = resultText ?? (texts.length ? texts.join('\n') : '');
  return { text, sessionId };
}
