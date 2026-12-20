import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  AgentDetectResultPayload,
  AgentFilePayload,
  AgentRunRequestPayload,
  AgentRunResultPayload,
} from './bridge-model';
import { buildAgentRunCommand, buildAgentVersionCommand } from './agent-cli';

/** Streaming callback: one complete stdout line per call (Fase 3). */
export type AgentOutputEmitter = (line: string) => void;

/** Default wall-clock budget for one agent run (15 minutes). */
export const DEFAULT_AGENT_TIMEOUT_MS = 15 * 60 * 1000;

/** Attachment cap mirrored from the renderer (8 MB per note attachment). */
export const MAX_AGENT_FILE_BYTES = 8 * 1024 * 1024;

/** Detection probe budget; `--version` must answer almost immediately. */
const DETECT_TIMEOUT_MS = 8_000;

interface RunningAgent {
  readonly process: ChildProcess;
  cancelled: boolean;
}

/**
 * Owns the spawned CLI processes: detection probes, headless runs with a
 * timeout, explicit cancellation and the traversal-guarded file reader used
 * to attach deliverables to the summary note.
 */
export class AgentRunnerService {
  private readonly runs = new Map<string, RunningAgent>();

  /** Spawns `<cli> --version` with a short timeout and reports the version. */
  async detect(cli: string): Promise<AgentDetectResultPayload> {
    const { command, args } = buildAgentVersionCommand(
      cli === 'opencode' ? 'opencode' : 'claude',
    );

    return new Promise((resolve) => {
      let child: ChildProcess;
      try {
        child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (error: unknown) {
        resolve({ installed: false, version: null, error: messageOf(error) });
        return;
      }

      let stdout = '';
      let settled = false;
      const timer = setTimeout(() => {
        settled = true;
        child.kill('SIGKILL');
        resolve({ installed: false, version: null, error: 'Detection timed out.' });
      }, DETECT_TIMEOUT_MS);

      child.stdout?.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.on('error', (error) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        // ENOENT here means the binary is not on PATH (the usual case).
        resolve({ installed: false, version: null, error: messageOf(error) });
      });
      child.on('close', (code) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (code !== 0) {
          resolve({
            installed: false,
            version: null,
            error: `${command} exited with code ${code}. Is it installed and logged in?`,
          });
          return;
        }
        resolve({ installed: true, version: firstLine(stdout) });
      });
    });
  }

  /**
   * Headless run: spawn the CLI in the working dir, collect output, timeout.
   * Complete stdout lines are forwarded to `emit` while the run is in flight
   * (Fase 3 streaming); the full combined output still comes back at the end.
   */
  async run(
    request: AgentRunRequestPayload,
    emit?: AgentOutputEmitter,
  ): Promise<AgentRunResultPayload> {
    const workingDir = String(request.workingDir ?? '');
    if (!workingDir || !fs.existsSync(workingDir)) {
      return { ok: false, durationMs: 0, output: '', error: 'Working directory not found.' };
    }

    const { command, args, promptViaStdin } = buildAgentRunCommand(
      request.cli === 'opencode' ? 'opencode' : 'claude',
      String(request.prompt ?? ''),
      {
        resumeSessionId: request.resumeSessionId ?? null,
        autoApprove: request.autoApprove === true,
        allowCommands: request.allowCommands === true,
      },
    );
    const timeoutMs =
      typeof request.timeoutMs === 'number' && request.timeoutMs > 0
        ? request.timeoutMs
        : DEFAULT_AGENT_TIMEOUT_MS;

    const startedAt = Date.now();
    return new Promise((resolve) => {
      let child: ChildProcess;
      try {
        // args array, never shell:true: the prompt is never re-interpreted.
        // detached on POSIX makes the child a group leader so a timeout or a
        // cancel can kill the whole tree with a single negative-pid signal.
        child = spawn(command, args, {
          cwd: workingDir,
          stdio: [promptViaStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
          detached: process.platform !== 'win32',
        });
      } catch (error: unknown) {
        resolve({
          ok: false,
          durationMs: 0,
          output: '',
          error: messageOf(error),
        });
        return;
      }

      this.runs.set(request.runId, { process: child, cancelled: false });

      if (promptViaStdin) {
        // The prompt goes through stdin (see agent-cli promptViaStdin). An
        // EPIPE here only means the CLI exited before reading it.
        child.stdin?.on('error', () => undefined);
        child.stdin?.end(String(request.prompt ?? ''));
      }

      let output = '';
      let lineBuffer = '';
      let timedOut = false;
      // stdout arrives as JSONL events: forward every COMPLETE line live
      // (Fase 3); the trailing partial line is flushed on close.
      const appendStdout = (chunk: Buffer) => {
        const text = chunk.toString();
        output += text;
        lineBuffer += text;
        const lines = lineBuffer.split('\n');
        lineBuffer = lines.pop() ?? '';
        for (const line of lines) {
          emit?.(line);
        }
      };
      // stderr is not part of the JSONL protocol; only kept for error context.
      const appendStderr = (chunk: Buffer) => {
        output += chunk.toString();
      };
      child.stdout?.on('data', appendStdout);
      child.stderr?.on('data', appendStderr);

      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child);
      }, timeoutMs);

      const finish = (result: Omit<AgentRunResultPayload, 'durationMs'>): void => {
        clearTimeout(timer);
        this.runs.delete(request.runId);
        resolve({ ...result, durationMs: Date.now() - startedAt });
      };

      child.on('error', (error) => {
        finish({ ok: false, output, error: messageOf(error) });
      });
      child.on('close', (code) => {
        const entry = this.runs.get(request.runId);
        if (lineBuffer && emit) {
          emit(lineBuffer);
        }
        lineBuffer = '';
        if (timedOut) {
          finish({ ok: false, output, error: 'timeout' });
          return;
        }
        if (entry?.cancelled) {
          finish({ ok: false, output, cancelled: true, error: 'cancelled' });
          return;
        }
        if (code !== 0) {
          finish({
            ok: false,
            output,
            error: `${command} exited with code ${code}`,
          });
          return;
        }
        finish({ ok: true, output });
      });
    });
  }

  /** Kills a running agent process; the run resolves as cancelled. */
  cancel(runId: string): void {
    const entry = this.runs.get(runId);
    if (!entry) {
      return;
    }
    entry.cancelled = true;
    killTree(entry.process);
  }

  /** Terminates any zombie before the app quits. */
  killAll(): void {
    for (const entry of this.runs.values()) {
      entry.cancelled = true;
      killTree(entry.process);
    }
    this.runs.clear();
  }

  /**
   * Reads a deliverable from the working directory. Path traversal guard:
   * the resolved path MUST stay inside `workingDir`, and the file must fit
   * the 8 MB attachment cap.
   */
  readFile(workingDir: string, relativePath: string): AgentFilePayload | null {
    const base = path.resolve(String(workingDir ?? ''));
    if (!base || !fs.existsSync(base)) {
      return null;
    }

    const resolved = path.resolve(base, String(relativePath ?? ''));
    if (resolved !== base && !resolved.startsWith(base + path.sep)) {
      return null;
    }

    let stats: fs.Stats;
    try {
      stats = fs.statSync(resolved);
    } catch {
      return null;
    }
    if (!stats.isFile() || stats.size > MAX_AGENT_FILE_BYTES) {
      return null;
    }

    return {
      fileName: path.basename(resolved),
      size: stats.size,
      data: new Uint8Array(fs.readFileSync(resolved)),
    };
  }
}

/** Kills the process and, best effort, its direct children. */
function killTree(child: ChildProcess): void {
  try {
    if (process.platform !== 'win32' && child.pid) {
      // Negative pid targets the whole group (spawned children included).
      process.kill(-child.pid, 'SIGKILL');
      return;
    }
  } catch {
    // Fall through to the direct kill.
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Already gone.
  }
}

function firstLine(text: string): string | null {
  const line = text.trim().split('\n')[0]?.trim();
  return line ? line.slice(0, 100) : null;
}

function messageOf(error: unknown): string {
  // ENOENT surfaces as "spawn claude ENOENT": translate to actionable text.
  const text = error instanceof Error ? error.message : String(error);
  return /ENOENT/.test(text) ? `${text} — is the CLI installed and on PATH?` : text;
}
