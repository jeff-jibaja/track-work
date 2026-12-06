/**
 * HU-022 Fases 1-3: state machine for one agent run.
 *
 * idle → preparing (context + config validation) → running →
 * done / blocked / cancelled / error. Fase 2 adds the blocker/resume loop:
 * a finished run whose output reports `## Blockers` lands in `blocked` and
 * `resume()` continues the CLI session (or starts a fresh run that re-includes
 * the blocker report) with the user's answers, up to MAX_RESUME_ROUNDS rounds.
 * Fase 3 keeps a rolling log of the streamed stdout lines and derives the
 * current work phase from it. The runner is only available inside the desktop
 * shell: on web the token resolves to `null` and the whole feature is disabled.
 */
import { computed, inject, Injectable, signal } from '@angular/core';
import { AGENT_RUNNER } from '../infrastructure/desktop/agent-runner.token';
import { NotesStore } from './notes.store';
import { ActivityStore } from './activity.store';
import { IdGenerator } from '../domain/ports/id-generator.port';
import {
  AgentConfig,
  AgentConfigRepository,
} from '../domain/ports/agent-config.repository';
import { AgentDetectResult, AgentRunnerPort, AgentRunResult } from '../domain/ports/agent-runner.port';
import { ParsedAgentOutput, buildSummaryNoteBody, parseAgentOutput } from './agent/agent-output';
import { parseCliOutput } from '../../electron/agent-cli';
import { AgentWorkPhase, detectPhaseFromLog } from './agent/agent-phase';

export type AgentRunPhase =
  | 'idle'
  | 'preparing'
  | 'running'
  | 'blocked'
  | 'done'
  | 'cancelled'
  | 'error';

/** Enriched result held after a run finishes. */
export interface AgentRunOutcome {
  readonly raw: AgentRunResult;
  readonly parsed: ParsedAgentOutput;
}

/** Target of a run close-out (note + activity + status). */
export interface AgentRunImportTarget {
  readonly projectId: string;
  /** Task or subtask title; the note subject and title source. */
  readonly subject: string;
  readonly subtask: boolean;
}

/** 8 MB attachment cap, mirrored in the Electron main process. */
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

/** Fase 2: maximum blocker/resume rounds per run chain. */
export const MAX_RESUME_ROUNDS = 5;

/** Fase 3: rolling log cap (last lines kept for the live view). */
const MAX_LOG_LINES = 200;

@Injectable({ providedIn: 'root' })
export class AgentRunStore {
  /** Resolves to `null` on web; the feature is desktop-only (HU-022). */
  private readonly runner = inject<AgentRunnerPort | null>(AGENT_RUNNER, {
    optional: true,
  });
  private readonly configs = inject(AgentConfigRepository);
  private readonly notes = inject(NotesStore);
  private readonly activity = inject(ActivityStore);
  private readonly ids = inject(IdGenerator);

  private readonly phaseState = signal<AgentRunPhase>('idle');
  private readonly outcomeState = signal<AgentRunOutcome | null>(null);
  private readonly errorState = signal<string | null>(null);
  private readonly sessionIdState = signal<string | null>(null);
  private readonly roundState = signal(0);
  private readonly answersState = signal<readonly string[]>([]);
  private readonly logState = signal<readonly string[]>([]);

  /** Active run id, used by `cancel` while the run is in flight. */
  private activeRunId: string | null = null;

  readonly phase = this.phaseState.asReadonly();
  readonly outcome = this.outcomeState.asReadonly();
  readonly error = this.errorState.asReadonly();
  /** Fase 2: CLI session id of the run chain (for resume), when captured. */
  readonly sessionId = this.sessionIdState.asReadonly();
  /** Fase 2: completed blocker/resume rounds so far. */
  readonly round = this.roundState.asReadonly();
  /** Fase 2: answers given in each resume round (audit trail). */
  readonly answers = this.answersState.asReadonly();
  /** Fase 3: rolling last-N-lines log of the streamed stdout. */
  readonly log = this.logState.asReadonly();

  /** True inside the desktop shell; the run button explains otherwise. */
  readonly available = computed(() => this.runner !== null);

  /** Blocker report of the finished run, when it stopped with questions. */
  readonly blockers = computed(() => this.outcome()?.parsed.blockers?.trim() || null);

  /** Fase 3: current work phase derived from the rolling log. */
  readonly workPhase = computed<AgentWorkPhase | null>(() => detectPhaseFromLog(this.log()));

  /** Fase 2: whether another blocker/resume round is still allowed. */
  readonly canResume = computed(() => this.roundState() < MAX_RESUME_ROUNDS);

  /** True when a run finished WITHOUT unresolved blockers (import allowed). */
  readonly canImport = computed(() => this.phaseState() === 'done');

  async configFor(projectId: string): Promise<AgentConfig | null> {
    return this.configs.get(projectId);
  }

  async saveConfig(projectId: string, config: AgentConfig): Promise<void> {
    await this.configs.save(projectId, config);
  }

  /** Probes the configured CLI so the UI can show install instructions. */
  async detect(cli: AgentConfig['cli']): Promise<AgentDetectResult> {
    if (!this.runner) {
      return { installed: false, version: null, error: 'Desktop-only feature.' };
    }
    return this.runner.detect(cli);
  }

  /**
   * Prepares and runs the agent headlessly. `prompt` is already built by the
   * caller (prompt-builder); this store only drives the state machine.
   */
  async launch(request: {
    config: AgentConfig;
    prompt: string;
    timeoutMs?: number;
  }): Promise<void> {
    await this.executeRun(request.config, request.prompt, request.timeoutMs, {
      freshRun: true,
    });
  }

  /**
   * Fase 2: continues a run that stopped on blockers with the user's answers.
   * When the CLI session id was captured the SAME session is resumed; when it
   * was not (plain-text fallback), a fresh run is started and the follow-up
   * prompt must re-include the blocker report (prompt-builder handles that).
   */
  async resume(request: { config: AgentConfig; prompt: string; answer: string }): Promise<void> {
    if (this.phaseState() !== 'blocked' || !this.canResume()) {
      return;
    }

    const round = this.roundState() + 1;
    this.roundState.set(round);
    this.answersState.set([...this.answers(), request.answer]);

    await this.executeRun(request.config, request.prompt, undefined, {
      freshRun: false,
    });
  }

  /** Kills the running CLI process; the run resolves as cancelled. */
  async cancel(): Promise<void> {
    if (this.activeRunId && this.runner) {
      await this.runner.cancel(this.activeRunId);
    }
  }

  reset(): void {
    this.phaseState.set('idle');
    this.outcomeState.set(null);
    this.errorState.set(null);
    this.sessionIdState.set(null);
    this.roundState.set(0);
    this.answersState.set([]);
    this.logState.set([]);
    this.activeRunId = null;
  }

  /**
   * Close-out of a finished run (HU-022): creates ONE `Agent summary — …`
   * Markdown note in the task's project, attaches the first deliverable ≤ 8 MB
   * read from disk (the rest stay listed in the body), and records exactly one
   * activity entry. Returns the parsed output for display, or `null` when the
   * note could not be created. Only valid without unresolved blockers (phase
   * `done`); the UI offers an explicit "import anyway" for blocked runs by
   * temporarily treating the run as closed.
   */
  async importRun(
    target: AgentRunImportTarget,
    context: { workingDir: string },
  ): Promise<ParsedAgentOutput | null> {
    const outcome = this.outcomeState();
    if (!outcome) {
      return null;
    }

    const { raw, parsed } = outcome;
    const body = buildSummaryNoteBody(parsed, raw);

    // First eligible deliverable becomes the note's document attachment.
    let file: File | null = null;
    for (const relativePath of parsed.filesTouched) {
      const loaded = await this.safeReadFile(context.workingDir, relativePath);
      if (loaded && loaded.size <= MAX_ATTACHMENT_BYTES) {
        file = new File([loaded.data as unknown as BlobPart], loaded.fileName, {
          type: 'application/octet-stream',
        });
        break;
      }
    }

    const note = await this.notes.create(
      target.projectId,
      {
        kind: file ? 'document' : 'text',
        title: `Agent summary — ${target.subject}`,
        body,
        attachment: file
          ? {
              fileName: file.name,
              mimeType: file.type,
              size: file.size,
            }
          : null,
      },
      file,
    );
    if (!note) {
      return null;
    }

    const durationLabel = `${Math.max(1, Math.round(raw.durationMs / 1000))}s`;
    const resultLabel = raw.cancelled ? 'cancelled' : raw.ok ? 'ok' : 'failed';
    const roundLabel = this.roundState() > 0 ? ` · rounds: ${this.roundState() + 1}` : '';
    this.activity.record({
      projectId: target.projectId,
      type: target.subtask ? 'subtask.agent-run' : 'task.agent-run',
      subject: target.subject,
      details: [
        { label: 'Duration', from: '', to: durationLabel },
        { label: 'Files', from: '', to: String(parsed.filesTouched.length) },
        { label: 'Result', from: '', to: resultLabel + roundLabel },
      ],
    });

    return parsed;
  }

  /**
   * Shared runner for launch + resume: spawns the CLI, streams its stdout
   * lines into the rolling log, captures the session id and lands in
   * `done` / `blocked` / `cancelled` / `error`.
   */
  private async executeRun(
    config: AgentConfig,
    prompt: string,
    timeoutMs: number | undefined,
    options: { freshRun: boolean },
  ): Promise<void> {
    if (!this.runner || this.phaseState() === 'running' || this.phaseState() === 'preparing') {
      return;
    }

    const workingDir = config.workingDir.trim();
    if (!workingDir) {
      this.errorState.set('Configure a working directory for this project first.');
      this.phaseState.set('error');
      return;
    }

    this.errorState.set(null);
    this.phaseState.set('preparing');

    if (options.freshRun) {
      this.outcomeState.set(null);
      this.logState.set([]);
      this.sessionIdState.set(null);
      this.roundState.set(0);
      this.answersState.set([]);
    }

    const runId = this.ids.next();
    this.activeRunId = runId;
    this.phaseState.set('running');

    // Fase 3: rolling last-N-lines log fed by the streamed stdout lines.
    const unsubscribe = this.runner.onOutput(runId, (line) => {
      this.logState.set([...this.logState().slice(-(MAX_LOG_LINES - 1)), line]);
    });

    const raw = await this.runner.run({
      runId,
      cli: config.cli,
      prompt,
      workingDir,
      timeoutMs,
      // Fase 2: resume the captured session when continuing a blocked run.
      resumeSessionId: options.freshRun ? null : this.sessionIdState(),
    });

    unsubscribe();
    this.activeRunId = null;

    // Fase 2: flatten the CLI JSONL output and capture the session id.
    const cliOutput = parseCliOutput(config.cli, raw.output);
    if (cliOutput.sessionId) {
      this.sessionIdState.set(cliOutput.sessionId);
    }
    const parsed = parseAgentOutput(cliOutput.text);
    this.outcomeState.set({ raw, parsed });

    const blocked = raw.ok && (parsed.blockers?.trim().length ?? 0) > 0;
    this.phaseState.set(raw.cancelled ? 'cancelled' : blocked ? 'blocked' : raw.ok ? 'done' : 'error');
    if (!raw.ok && !raw.cancelled) {
      this.errorState.set(raw.error ?? 'The agent run failed.');
    }
  }

  private async safeReadFile(
    workingDir: string,
    relativePath: string,
  ): Promise<{ fileName: string; size: number; data: Uint8Array } | null> {
    if (!this.runner) {
      return null;
    }
    try {
      return await this.runner.readFile(workingDir, relativePath);
    } catch {
      return null;
    }
  }
}
