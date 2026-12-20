/**
 * CLI-specific command construction and output parsing for the agent runner
 * (HU-022 Fase 1 + Fases 2-3).
 *
 * Pure module: no Node APIs, so the renderer test suite can import it and
 * pin the exact command lines built per agent. ALL flag knowledge lives here.
 *
 * Fase 2 protocol (verified per CLI):
 * - claude: `claude --print --output-format stream-json --verbose "<prompt>"`.
 *   `stream-json` (JSONL events) requires `--verbose`; the final `result`
 *   event carries the answer text and the `session_id`. A session is
 *   continued with `--resume <session_id>` (also in `--print` mode).
 * - opencode: `opencode run --format json "<prompt>"`. Verified against the
 *   CLI help: `--format json` emits JSONL events (`type: "text"` lines carry
 *   `part.text`; every line carries `sessionID`), and `--session <id>`
 *   continues that session (or creates it if it does not exist).
 *
 * If a CLI ever stops emitting JSON, `parseCliOutput` degrades gracefully to
 * treating the raw stdout as plain text (session id then stays `null` and
 * resume falls back to a fresh run that re-includes the blocker report).
 *
 * Permission defaults (opt-in, never auto-granted):
 * - autoApprove defaults to `false`: without it the agent is read-only.
 * - allowCommands defaults to `false`: Bash/shell only when the user
 *   explicitly enables it (requires autoApprove as a prerequisite).
 * - claude: `--permission-mode acceptEdits` + `--allowedTools` gate behind
 *   autoApprove; Bash tool only with allowCommands.
 * - opencode: `--auto` flag (approves edits AND shell) only with
 *   allowCommands; without it the CLI uses its project-level permissions
 *   (opencode.json) and can still edit if configured there.
 *
 * The prompt travels as a single argv entry (no shell interpolation ever).
 */
export type AgentCliName = 'claude' | 'opencode';

export interface AgentCommand {
  readonly command: string;
  readonly args: readonly string[];
  /**
   * The prompt is written to the child's stdin instead of argv. Required for
   * claude: `--allowedTools` is a VARIADIC option that swallows every argument
   * after it (including a trailing prompt), and the CLI then fails with
   * "Input must be provided either through stdin or as a prompt argument".
   * Stdin also sidesteps ARG_MAX and quoting issues for very long prompts.
   */
  readonly promptViaStdin: boolean;
}

/** Options for a headless run (Fase 2: session resume). */
export interface AgentRunOptions {
  /** When set, the CLI continues that session instead of creating a new one. */
  readonly resumeSessionId?: string | null;
  /**
   * Let the CLI edit files without asking. Headless runs cannot answer
   * permission prompts, so without this the agent can only READ: claude
   * silently denies Write/Edit/Bash and still claims success. Defaults to
   * `false` (only an explicit `true` enables it).
   */
  readonly autoApprove?: boolean;
  /**
   * Opt-in flag to allow shell commands (Bash). Only has an effect when
   * autoApprove is also `true`; defaults to `false`.
   */
  readonly allowCommands?: boolean;
}

/** `claude --version` / `opencode --version`, used to detect the binary. */
export function buildAgentVersionCommand(cli: AgentCliName): AgentCommand {
  return { command: cli, args: ['--version'], promptViaStdin: false };
}

/**
 * Headless run command. JSONL output is requested from both CLIs so the
 * session id can be captured (Fase 2) and stdout lines stream as events
 * (Fase 3). For claude the prompt travels via stdin (see `promptViaStdin`).
 */
export function buildAgentRunCommand(
  cli: AgentCliName,
  prompt: string,
  options: AgentRunOptions = {},
): AgentCommand {
  const resume = options.resumeSessionId ?? null;
  const autoApprove = options.autoApprove === true;
  const allowCommands = autoApprove && options.allowCommands === true;
  switch (cli) {
    case 'claude': {
      // stream-json needs --verbose; each event is one JSON line on stdout.
      const args = ['--print', '--output-format', 'stream-json', '--verbose'];
      if (autoApprove) {
        // Headless runs cannot answer prompts: without these, Write/Edit/Bash
        // are silently denied and the agent only reads.
        const tools = allowCommands
          ? 'Bash,Read,Edit,Write,Glob,Grep'
          : 'Read,Edit,Write,Glob,Grep';
        args.push('--permission-mode', 'acceptEdits', '--allowedTools', tools);
      }
      if (resume) {
        args.push('--resume', resume);
      }
      return { command: 'claude', args, promptViaStdin: true };
    }
    case 'opencode': {
      const args = ['run', '--format', 'json'];
      if (allowCommands) {
        // --auto approves edits AND shell commands (Bash).
        args.push('--auto');
      }
      if (resume) {
        args.push('--session', resume);
      }
      args.push(prompt);
      return { command: 'opencode', args, promptViaStdin: false };
    }
  }
}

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
      const text = part && typeof part === 'object' ? readString((part as Record<string, unknown>)['text']) : null;
      if (text) {
        texts.push(text);
      }
    }
  }

  if (!sawJson) {
    // Legacy/plain text output (`--output-format text` or unexpected CLI).
    return { text: raw, sessionId: null };
  }

  const text =
    resultText ??
    (texts.length ? texts.join('\n') : '');
  return { text, sessionId };
}
