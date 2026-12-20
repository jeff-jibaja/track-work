import { AgentCli } from './agent-config.repository';

/** Result of probing whether a CLI agent is installed on the machine. */
export interface AgentDetectResult {
  readonly installed: boolean;
  readonly version: string | null;
  readonly error?: string;
}

/** Request to run an agent headlessly (HU-022 Fase 1). */
export interface AgentRunRequest {
  /** Generated renderer-side, so `cancel` can address a pending run. */
  readonly runId: string;
  readonly cli: AgentCli;
  readonly prompt: string;
  readonly workingDir: string;
  /** Optional override of the default timeout (milliseconds). */
  readonly timeoutMs?: number;
  /** Fase 2: continue this CLI session (blocker/resume loop). */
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

/** Raw run outcome. Output parsing happens renderer-side (pure module). */
export interface AgentRunResult {
  readonly ok: boolean;
  readonly durationMs: number;
  readonly output: string;
  readonly error?: string;
  readonly cancelled?: boolean;
}

/** Binary of a file inside the working directory, ready to attach to a note. */
export interface AgentFile {
  readonly fileName: string;
  readonly size: number;
  readonly data: Uint8Array;
}

/**
 * Port to the desktop agent runner. Only the Electron main process can spawn
 * CLIs, so the web app has no implementation (feature disabled there).
 */
export abstract class AgentRunnerPort {
  abstract detect(cli: AgentCli): Promise<AgentDetectResult>;
  abstract run(request: AgentRunRequest): Promise<AgentRunResult>;
  abstract cancel(runId: string): Promise<void>;
  /**
   * Reads a file inside `workingDir` (path traversal guarded) so it can be
   * attached to the summary note. Returns `null` when missing or too large.
   */
  abstract readFile(workingDir: string, relativePath: string): Promise<AgentFile | null>;
  /**
   * Opens the OS folder chooser so the user can pick the working directory.
   * Returns `null` when the user cancels or the desktop shell is unavailable.
   */
  abstract pickDirectory(): Promise<string | null>;
  /**
   * Fase 3: live stdout lines of the given run (run id filtered). Returns an
   * unsubscribe; the default is a no-op so fakes only override what they use.
   */
  onOutput(_runId: string, _onLine: (line: string) => void): () => void {
    return () => {};
  }
}
