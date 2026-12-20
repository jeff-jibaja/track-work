/**
 * HU-022 Fases 1-3 + HU-023: state machine for agent runs.
 *
 * HU-023 turns the single-run store into a small registry: every launch owns a
 * record with its own phase, rolling log, friendly activity timeline and
 * outcome, so runs keep working when the modal is closed (background) and more
 * than one can be in flight. `focusedId` keeps the previous single-run API
 * (`phase()`, `outcome()`, `resume()`, `importRun()`…) pointing at the run the
 * UI is looking at, which keeps the launch flow unchanged.
 *
 * idle → preparing (context + config validation) → running →
 * done / blocked / cancelled / error. Fase 2 adds the blocker/resume loop:
 * a finished run whose output reports `## Blockers` lands in `blocked` and
 * `resume()` continues the CLI session (or starts a fresh run that re-includes
 * the blocker report) with the user's answers, up to MAX_RESUME_ROUNDS rounds.
 */
import { computed, inject, Injectable, signal } from '@angular/core';
import { AGENT_RUNNER } from '../infrastructure/desktop/agent-runner.token';
import { NotesStore } from './notes.store';
import { ActivityStore } from './activity.store';
import { IdGenerator } from '../domain/ports/id-generator.port';
import {
  AgentCli,
  AgentConfig,
  AgentConfigRepository,
} from '../domain/ports/agent-config.repository';
import { AgentDetectResult, AgentRunnerPort, AgentRunResult } from '../domain/ports/agent-runner.port';
import { ParsedAgentOutput, buildSummaryNoteBody, parseAgentOutput } from './agent/agent-output';
import { parseCliOutput } from './agent/cli-output';
import {
  AgentWorkPhase,
  detectPhaseFromActivity,
  detectPhaseFromLog,
} from './agent/agent-phase';
import {
  AgentActivityItem,
  appendActivity,
  parseActivityLine,
} from './agent/agent-activity';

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

/**
 * HU-023: who/where a run belongs to, captured at launch so the background
 * dock can show it and close it out without the modal being open.
 */
export interface AgentRunTarget {
  readonly projectId: string;
  readonly projectTitle: string;
  /** Task or subtask title (also the note subject). */
  readonly subject: string;
  readonly taskId: string | null;
  readonly subtaskId: string | null;
  readonly subtask: boolean;
  readonly workingDir: string;
  readonly cli: AgentCli;
}

/** Immutable snapshot of one run (HU-023: registry entry). */
export interface AgentRunRecord {
  readonly id: string;
  readonly target: AgentRunTarget;
  readonly phase: AgentRunPhase;
  readonly outcome: AgentRunOutcome | null;
  readonly error: string | null;
  readonly sessionId: string | null;
  readonly round: number;
  readonly answers: readonly string[];
  readonly log: readonly string[];
  readonly activity: readonly AgentActivityItem[];
  readonly startedAt: number;
  readonly finishedAt: number | null;
  /** True once the summary note was created (close-out done or in progress). */
  readonly imported: boolean;
}

/** 8 MB attachment cap, mirrored in the Electron main process. */
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

/** Fase 2: maximum blocker/resume rounds per run chain. */
export const MAX_RESUME_ROUNDS = 5;

/** Fase 3: rolling log cap (last lines kept for the live view). */
const MAX_LOG_LINES = 200;

/** Phases that still hold a live CLI process. */
const ACTIVE_PHASES: readonly AgentRunPhase[] = ['preparing', 'running'];

/** Phases that need the user to look at the run before dismissing it. */
const REVIEW_PHASES: readonly AgentRunPhase[] = ['done', 'blocked', 'error'];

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

  /** All known runs, oldest first. */
  private readonly runsState = signal<readonly AgentRunRecord[]>([]);
  /** Run the single-run API points at. */
  private readonly focusedIdState = signal<string | null>(null);
  /** record id → CLI run id of the live process (for cancel). */
  private readonly activeProcesses = new Map<string, string>();

  readonly runs = this.runsState.asReadonly();
  readonly focusedId = this.focusedIdState.asReadonly();

  /** HU-023: runs currently executing (drives the dock spinner). */
  readonly activeRuns = computed(() =>
    this.runsState().filter((run) => ACTIVE_PHASES.includes(run.phase)),
  );
  readonly activeRunCount = computed(() => this.activeRuns().length);
  /** Runs waiting for review (done/blocked/error, not yet imported). */
  readonly reviewRuns = computed(() =>
    this.runsState().filter(
      (run) => REVIEW_PHASES.includes(run.phase) && !run.imported,
    ),
  );
  readonly reviewRunCount = computed(() => this.reviewRuns().length);

  /** Run the single-run API points at (newest launched unless focused). */
  readonly focused = computed(() => {
    const id = this.focusedIdState();
    return id ? (this.runsState().find((run) => run.id === id) ?? null) : null;
  });

  readonly phase = computed<AgentRunPhase>(() => this.focused()?.phase ?? 'idle');
  readonly outcome = computed(() => this.focused()?.outcome ?? null);
  readonly error = computed(() => this.focused()?.error ?? null);
  /** Fase 2: CLI session id of the run chain (for resume), when captured. */
  readonly sessionId = computed(() => this.focused()?.sessionId ?? null);
  /** Fase 2: completed blocker/resume rounds so far. */
  readonly round = computed(() => this.focused()?.round ?? 0);
  /** Fase 2: answers given in each resume round (audit trail). */
  readonly answers = computed(() => this.focused()?.answers ?? []);
  /** Fase 3: rolling last-N-lines log of the streamed stdout. */
  readonly log = computed(() => this.focused()?.log ?? []);
  /** HU-023: friendly step timeline of the focused run. */
  readonly activityTimeline = computed(() => this.focused()?.activity ?? []);

  /** True inside the desktop shell; the run button explains otherwise. */
  readonly available = computed(() => this.runner !== null);

  /** Blocker report of the finished run, when it stopped with questions. */
  readonly blockers = computed(() => this.outcome()?.parsed.blockers?.trim() || null);

  /** Fase 3: current work phase derived from the activity/log. */
  readonly workPhase = computed<AgentWorkPhase | null>(() => {
    const run = this.focused();
    return run ? this.workPhaseOf(run) : null;
  });

  /** Fase 2: whether another blocker/resume round is still allowed. */
  readonly canResume = computed(() => this.round() < MAX_RESUME_ROUNDS);

  /** True when a run finished WITHOUT unresolved blockers (import allowed). */
  readonly canImport = computed(() => this.phase() === 'done');

  /** Snapshot of one run, or `null` when it was dismissed. */
  run(runId: string): AgentRunRecord | null {
    return this.runsState().find((run) => run.id === runId) ?? null;
  }

  /** Points the single-run API at an existing run. */
  focus(runId: string | null): void {
    if (runId === null || this.run(runId)) {
      this.focusedIdState.set(runId);
    }
  }

  workPhaseOf(run: AgentRunRecord): AgentWorkPhase | null {
    return detectPhaseFromActivity(run.activity) ?? detectPhaseFromLog(run.log);
  }

  async configFor(projectId: string): Promise<AgentConfig | null> {
    return this.configs.get(projectId);
  }

  async saveConfig(projectId: string, config: AgentConfig): Promise<void> {
    await this.configs.save(projectId, config);
  }

  /** Opens the native folder chooser; `null` on web, cancel or failure. */
  async pickDirectory(): Promise<string | null> {
    if (!this.runner) {
      return null;
    }
    return this.runner.pickDirectory();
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
   * Returns the new run id (or `null` on web).
   */
  async launch(request: {
    config: AgentConfig;
    prompt: string;
    timeoutMs?: number;
    /** HU-023: run ownership for the background dock / close-out. */
    target?: Partial<Omit<AgentRunTarget, 'workingDir' | 'cli'>>;
  }): Promise<string | null> {
    const { id, done } = this.start(request);
    await done;
    return id;
  }

  /**
   * HU-023: same as `launch` but returns the run id synchronously, so the UI
   * can render the live run (and the dock) while it is still in flight.
   */
  start(request: {
    config: AgentConfig;
    prompt: string;
    timeoutMs?: number;
    target?: Partial<Omit<AgentRunTarget, 'workingDir' | 'cli'>>;
  }): { id: string | null; done: Promise<void> } {
    if (!this.runner) {
      return { id: null, done: Promise.resolve() };
    }

    const id = this.ids.next();
    const target: AgentRunTarget = {
      projectId: request.target?.projectId ?? '',
      projectTitle: request.target?.projectTitle ?? '',
      subject: request.target?.subject ?? '',
      taskId: request.target?.taskId ?? null,
      subtaskId: request.target?.subtaskId ?? null,
      subtask: request.target?.subtask ?? false,
      workingDir: request.config.workingDir.trim(),
      cli: request.config.cli,
    };

    const record: AgentRunRecord = {
      id,
      target,
      phase: 'idle',
      outcome: null,
      error: null,
      sessionId: null,
      round: 0,
      answers: [],
      log: [],
      activity: [],
      startedAt: Date.now(),
      finishedAt: null,
      imported: false,
    };
    this.runsState.update((runs) => [...runs, record]);
    this.focusedIdState.set(id);

    const done = this.executeRun(id, request.config, request.prompt, request.timeoutMs, {
      freshRun: true,
    });
    return { id, done };
  }

  /**
   * Fase 2: continues a run that stopped on blockers with the user's answers.
   * When the CLI session id was captured the SAME session is resumed; when it
   * was not (plain-text fallback), a fresh run is started and the follow-up
   * prompt must re-include the blocker report (prompt-builder handles that).
   */
  async resume(request: {
    config: AgentConfig;
    prompt: string;
    answer: string;
    runId?: string;
  }): Promise<void> {
    const runId = request.runId ?? this.focusedIdState();
    const record = runId ? this.run(runId) : null;
    if (!record || record.phase !== 'blocked' || record.round >= MAX_RESUME_ROUNDS) {
      return;
    }

    this.patch(record.id, {
      round: record.round + 1,
      answers: [...record.answers, request.answer],
    });
    this.focusedIdState.set(record.id);

    await this.executeRun(record.id, request.config, request.prompt, undefined, {
      freshRun: false,
    });
  }

  /** Kills the running CLI process; the run resolves as cancelled. */
  async cancel(runId?: string): Promise<void> {
    const id = runId ?? this.focusedIdState();
    if (!id || !this.runner) {
      return;
    }
    const cliRunId = this.activeProcesses.get(id);
    if (cliRunId) {
      await this.runner.cancel(cliRunId);
    }
  }

  /** HU-023: removes a finished run from the dock. Active runs are kept. */
  dismiss(runId?: string): void {
    const id = runId ?? this.focusedIdState();
    if (!id) {
      return;
    }
    const record = this.run(id);
    if (!record || ACTIVE_PHASES.includes(record.phase)) {
      return;
    }
    this.activeProcesses.delete(id);
    this.runsState.update((runs) => runs.filter((run) => run.id !== id));
    if (this.focusedIdState() === id) {
      const remaining = this.runsState();
      this.focusedIdState.set(remaining.length ? remaining[remaining.length - 1].id : null);
    }
  }

  /** Clears the focused run (used by the legacy single-run flow). */
  reset(): void {
    this.dismiss(this.focusedIdState() ?? undefined);
  }

  /**
   * Close-out of a finished run (HU-022): creates ONE `Agent summary — …`
   * Markdown note in the task's project, attaches the first deliverable ≤ 8 MB
   * read from disk (the rest stay listed in the body), and records exactly one
   * activity entry. Returns the parsed output, or `null` when the note could
   * not be created.
   */
  async importRun(
    target: AgentRunImportTarget,
    context: { workingDir: string },
    runId?: string,
  ): Promise<ParsedAgentOutput | null> {
    const id = runId ?? this.focusedIdState();
    const record = id ? this.run(id) : null;
    const outcome = record?.outcome;
    if (!record || !outcome) {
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
          ? { fileName: file.name, mimeType: file.type, size: file.size }
          : null,
      },
      file,
    );
    if (!note) {
      return null;
    }

    const durationLabel = `${Math.max(1, Math.round(raw.durationMs / 1000))}s`;
    const resultLabel = raw.cancelled ? 'cancelled' : raw.ok ? 'ok' : 'failed';
    const roundLabel = record.round > 0 ? ` · rounds: ${record.round + 1}` : '';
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

    this.patch(record.id, { imported: true });
    return parsed;
  }

  /**
   * Shared runner for launch + resume: spawns the CLI, streams its stdout
   * lines into the rolling log and friendly timeline, captures the session id
   * and lands in `done` / `blocked` / `cancelled` / `error`.
   */
  private async executeRun(
    recordId: string,
    config: AgentConfig,
    prompt: string,
    timeoutMs: number | undefined,
    options: { freshRun: boolean },
  ): Promise<void> {
    const runner = this.runner;
    const record = this.run(recordId);
    if (
      !runner ||
      !record ||
      record.phase === 'running' ||
      record.phase === 'preparing'
    ) {
      return;
    }

    const workingDir = config.workingDir.trim();
    if (!workingDir) {
      this.patch(recordId, {
        phase: 'error',
        error: 'Configure a working directory for this project first.',
        finishedAt: Date.now(),
      });
      return;
    }

    const fresh = options.freshRun
      ? {
          outcome: null,
          log: [],
          activity: appendActivity([], {
            kind: 'status',
            label: `Starting ${config.cli}`,
            detail: workingDir,
          }),
          sessionId: null,
          round: 0,
          answers: [],
          startedAt: Date.now(),
          finishedAt: null,
          imported: false,
        }
      : {};
    this.patch(recordId, {
      ...fresh,
      phase: 'preparing',
      error: null,
      target: { ...record.target, workingDir, cli: config.cli },
    });

    const cliRunId = this.ids.next();
    this.activeProcesses.set(recordId, cliRunId);
    this.patch(recordId, { phase: 'running' });

    const unsubscribe = runner.onOutput(cliRunId, (line) => {
      this.patch(recordId, (current) => ({
        log: [...current.log.slice(-(MAX_LOG_LINES - 1)), line],
        activity: appendActivity(current.activity, parseActivityLine(line)),
      }));
    });

    const raw = await runner.run({
      runId: cliRunId,
      cli: config.cli,
      prompt,
      workingDir,
      timeoutMs,
      // Fase 2: resume the captured session when continuing a blocked run.
      resumeSessionId: options.freshRun ? null : record.sessionId,
      // The executor must be able to write: headless CLIs cannot answer
      // permission prompts (only an explicit `true` in the config enables it).
      autoApprove: config.autoApprove === true,
      allowCommands: config.allowCommands === true,
    });

    unsubscribe();
    this.activeProcesses.delete(recordId);

    // Fase 2: flatten the CLI JSONL output and capture the session id.
    const cliOutput = parseCliOutput(config.cli, raw.output);
    const parsed = parseAgentOutput(cliOutput.text);
    const blocked = raw.ok && (parsed.blockers?.trim().length ?? 0) > 0;
    const phase: AgentRunPhase = raw.cancelled
      ? 'cancelled'
      : blocked
        ? 'blocked'
        : raw.ok
          ? 'done'
          : 'error';

    const finishedLabel = raw.cancelled
      ? 'Run cancelled'
      : raw.ok
        ? 'Run finished'
        : 'Run failed';

    this.patch(recordId, (current) => {
      const last = current.activity[current.activity.length - 1];
      return {
        phase,
        outcome: { raw, parsed },
        sessionId: cliOutput.sessionId ?? current.sessionId,
        error: !raw.ok && !raw.cancelled ? (raw.error ?? 'The agent run failed.') : null,
        finishedAt: Date.now(),
        activity:
          last?.label === finishedLabel
            ? current.activity
            : appendActivity(current.activity, { kind: 'status', label: finishedLabel }),
      };
    });
  }

  private patch(
    runId: string,
    change:
      | Partial<AgentRunRecord>
      | ((record: AgentRunRecord) => Partial<AgentRunRecord>),
  ): void {
    this.runsState.update((runs) =>
      runs.map((run) =>
        run.id === runId
          ? { ...run, ...(typeof change === 'function' ? change(run) : change) }
          : run,
      ),
    );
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
