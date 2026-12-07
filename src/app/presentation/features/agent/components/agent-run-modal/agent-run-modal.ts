import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import {
  MAX_RESUME_ROUNDS,
  AgentRunRecord,
  AgentRunStore,
} from '../../../../../application/agent-run.store';
import {
  buildAgentPrompt,
  buildFollowUpPrompt,
} from '../../../../../application/agent/prompt-builder';
import { AgentWorkPhase } from '../../../../../application/agent/agent-phase';
import { AgentActivityKind } from '../../../../../application/agent/agent-activity';
import { taskStatusLabel } from '../../../../../application/describe-changes';
import { NotesStore } from '../../../../../application/notes.store';
import { ProjectsStore } from '../../../../../application/projects.store';
import { SubtasksStore } from '../../../../../application/subtasks.store';
import { BoardStore } from '../../../../../application/board.store';
import { ActivityStore } from '../../../../../application/activity.store';
import { CreatePlanSubtasksUseCase } from '../../../../../application/use-cases/create-plan-subtasks.use-case';
import {
  AgentCli,
  AgentConfig,
} from '../../../../../domain/ports/agent-config.repository';
import { Project } from '../../../../../domain/entities/project.model';
import { Subtask } from '../../../../../domain/entities/subtask.model';
import { Task } from '../../../../../domain/entities/task.model';
import { unitLabel } from '../../../../shared/unit';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { IconComponent, IconName } from '../../../../shared/ui/icon/icon';
import { ModalComponent } from '../../../../shared/ui/modal/modal';
import { AgentConfigModalComponent } from '../agent-config-modal/agent-config-modal';

const PHASE_LABELS: Record<AgentWorkPhase, string> = {
  analyzing: 'Analyzing the context…',
  planning: 'Planning the steps…',
  executing: 'Executing changes…',
  summarizing: 'Generating deliverables…',
};

const ACTIVITY_ICONS: Record<AgentActivityKind, IconName> = {
  think: 'sparkles',
  read: 'eye',
  edit: 'edit',
  search: 'search',
  command: 'terminal',
  plan: 'list',
  web: 'link',
  status: 'check',
  other: 'settings',
};

/**
 * HU-022 Fases 1-3 launch flow, HU-023 background runs.
 *
 * Shows the launch form for a new run, or the live/result view of an existing
 * run (input `runId`, e.g. reopened from the Agent activity dock). Runs keep
 * going when the modal is closed: "Continue in background" only detaches.
 *
 * While running it renders a friendly timeline of what the agent is doing
 * (reading/editing/running…) instead of raw JSONL; the technical log stays
 * behind an opt-in toggle.
 */
@Component({
  selector: 'app-agent-run-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalComponent, ButtonComponent, IconComponent, AgentConfigModalComponent],
  styleUrl: './agent-run-modal.css',
  template: `
    <app-modal [title]="subject()" (closed)="close()">
      @if (!agent.available()) {
        <p class="hint">
          The agent runner is only available in the desktop app. In the browser the feature is
          disabled.
        </p>
      } @else if (!run() && !config()) {
        @if (configLoading()) {
          <p class="hint">Checking configuration…</p>
        } @else {
          <p class="hint">
            This project has no agent configuration yet. Set the working directory (the local
            folder where the agent operates) and pick the CLI (Claude Code or OpenCode), which
            must be installed and logged in on this machine.
          </p>
          <div class="actions">
            <button appButton variant="dark" size="sm" type="button" (click)="configOpen.set(true)">
              <app-icon name="settings" [size]="11" />
              Configure agent
            </button>
          </div>
        }
      } @else {
        @switch (phase()) {
          @case ('running') {
            <div class="run-status">
              <span class="run-status__pulse" aria-hidden="true"></span>
              <div>
                <strong>{{ phaseLabel() ?? 'Working…' }}</strong>
                <p class="run-status__meta">
                  {{ cliLabel() }} · {{ elapsedLabel() }} · {{ workingDirLabel() }}
                </p>
              </div>
            </div>

            @if (recentActivity().length) {
              <ol #timelineEl class="timeline" aria-label="Agent activity" aria-live="polite">
                @for (item of recentActivity(); track item.id) {
                  <li class="timeline__item">
                    <span class="timeline__icon">
                      <app-icon [name]="iconFor(item.kind)" [size]="12" />
                    </span>
                    <span class="timeline__text">
                      {{ item.label }}
                      @if (item.count > 1) {
                        <span class="timeline__count">×{{ item.count }}</span>
                      }
                      @if (item.detail && item.detail !== item.label) {
                        <span class="timeline__detail">{{ item.detail }}</span>
                      }
                    </span>
                  </li>
                }
              </ol>
            } @else {
              <p class="hint">Waiting for the first step…</p>
            }

            @if (showLog()) {
              <pre #logEl class="log">{{ logText() }}</pre>
            }
            <div class="actions">
              <button appButton variant="ghost" size="sm" type="button" (click)="toggleLog()">
                {{ showLog() ? 'Hide technical log' : 'Technical log' }}
              </button>
              <button appButton variant="ghost" size="sm" type="button" (click)="close()">
                Continue in background
              </button>
              <button appButton variant="ghost" size="sm" type="button" (click)="cancel()">
                <app-icon name="stop" [size]="10" />
                Stop run
              </button>
            </div>
          }
          @case ('preparing') {
            <p class="hint">Preparing context…</p>
          }
          @case ('done') {
            @if (summary()) {
              <h4 class="section-title">Summary</h4>
              <pre class="summary">{{ summary() }}</pre>
            }
            @if (files().length) {
              <h4 class="section-title">Files ({{ files().length }})</h4>
              <ul class="files">
                @for (file of files(); track file) {
                  <li>{{ file }}</li>
                }
              </ul>
            }
            @if (plan().length) {
              <h4 class="section-title">Plan ({{ plan().length }})</h4>
              <ul class="files">
                @for (step of plan(); track step) {
                  <li>{{ step }}</li>
                }
              </ul>
              @if (task()) {
                @if (planCreated()) {
                  <p class="hint">The plan steps were created as subtasks.</p>
                } @else {
                  <div class="actions">
                    <button appButton variant="ghost" size="sm" type="button" (click)="createPlan()">
                      <app-icon name="check" [size]="11" />
                      Create as subtasks
                    </button>
                  </div>
                }
              }
            }
            @if (importError()) {
              <p class="error" role="alert">{{ importError() }}</p>
            }
            @if (!imported()) {
              <p class="hint">
                The summary has not been saved yet. Closing keeps the run in Agent activity so you
                can review it later.
              </p>
            }
            <div class="actions">
              <button appButton variant="ghost" size="sm" type="button" (click)="close()">
                Close
              </button>
              <button
                appButton
                variant="dark"
                size="sm"
                type="button"
                [disabled]="closing()"
                (click)="markDone()"
              >
                <app-icon name="check" [size]="11" />
                {{ imported() ? 'Mark as done' : 'Save summary & mark done' }}
              </button>
            </div>
          }
          @case ('blocked') {
            <p class="hint">
              The agent stopped with questions. Answer below and continue the session — the agent
              keeps what it already did.
            </p>
            @if (summary()) {
              <h4 class="section-title">Summary so far</h4>
              <pre class="summary">{{ summary() }}</pre>
            }
            @if (plan().length && !planCreated() && task()) {
              <h4 class="section-title">Plan ({{ plan().length }})</h4>
              <ul class="files">
                @for (step of plan(); track step) {
                  <li>{{ step }}</li>
                }
              </ul>
              <div class="actions">
                <button appButton variant="ghost" size="sm" type="button" (click)="createPlan()">
                  Create as subtasks
                </button>
              </div>
            }
            <h4 class="section-title">Blockers</h4>
            <pre class="summary">{{ blockers() }}</pre>
            @if (canResume()) {
              <label class="field">
                <span>Your answers (round {{ round() + 1 }} of {{ maxRounds }})</span>
                <textarea
                  rows="4"
                  [value]="resumeAnswer()"
                  (input)="resumeAnswer.set($any($event.target).value)"
                  placeholder="Answer each blocker so the agent can continue…"
                ></textarea>
              </label>
            } @else {
              <p class="hint">
                Maximum of {{ maxRounds }} clarification rounds reached. Import the summary as is,
                or run the agent again on the remaining work.
              </p>
            }
            @if (importError()) {
              <p class="error" role="alert">{{ importError() }}</p>
            }
            <div class="actions">
              <button appButton variant="ghost" size="sm" type="button" (click)="close()">
                Close
              </button>
              @if (canResume()) {
                <button
                  appButton
                  variant="ghost"
                  size="sm"
                  type="button"
                  [disabled]="!resumeAnswer().trim()"
                  (click)="continueAgent()"
                >
                  <app-icon name="sparkles" [size]="11" />
                  Continue agent
                </button>
              }
              @if (!imported()) {
                <button appButton variant="dark" size="sm" type="button" (click)="importAnyway()">
                  Import summary anyway
                </button>
              } @else {
                <button
                  appButton
                  variant="dark"
                  size="sm"
                  type="button"
                  [disabled]="closing()"
                  (click)="markDone()"
                >
                  <app-icon name="check" [size]="11" />
                  Mark as done
                </button>
              }
            </div>
          }
          @case ('cancelled') {
            <p class="hint">The run was cancelled. The task was left untouched.</p>
            <div class="actions">
              <button appButton variant="ghost" size="sm" type="button" (click)="close()">
                Close
              </button>
            </div>
          }
          @case ('error') {
            <p class="error" role="alert">{{ error() ?? 'The agent run failed.' }}</p>
            @if (detectError()) {
              <p class="hint">{{ detectError() }}</p>
            }
            <div class="actions">
              <button appButton variant="ghost" size="sm" type="button" (click)="close()">
                Close
              </button>
              @if (canRelaunch()) {
                <button appButton variant="dark" size="sm" type="button" (click)="run()">
                  Try again
                </button>
              }
            </div>
          }
          @default {
            <p class="hint">
              The agent will analyze, implement and summarize inside
              <strong>{{ config()!.workingDir }}</strong>, using the project context and the
              project's text notes (secrets are never sent). You can close this window while it
              runs: the run continues in the background.
            </p>

            <label class="field">
              <span>Extra material (optional)</span>
              <textarea
                rows="4"
                [value]="extraMaterial()"
                (input)="extraMaterial.set($any($event.target).value)"
                placeholder="Paste specs, logs or snippets the agent should consider…"
              ></textarea>
            </label>

            <label class="field">
              <span>Clarification (optional)</span>
              <input
                type="text"
                [value]="question()"
                (input)="question.set($any($event.target).value)"
                placeholder="Question you already know the answer to"
              />
            </label>
            <label class="field">
              <span>Answer</span>
              <input
                type="text"
                [value]="answer()"
                (input)="answer.set($any($event.target).value)"
                placeholder="Answer for the agent"
              />
            </label>

            @if (detectError()) {
              <p class="error" role="alert">{{ detectError() }}</p>
            }

            <div class="actions">
              <button appButton variant="ghost" size="sm" type="button" (click)="close()">
                Cancel
              </button>
              <button
                appButton
                variant="dark"
                size="sm"
                type="button"
                [disabled]="detecting()"
                (click)="run()"
              >
                <app-icon name="sparkles" [size]="11" />
                {{ detecting() ? 'Checking CLI…' : 'Run agent' }}
              </button>
            </div>
          }
        }
      }
    </app-modal>

    @if (configOpen() && project()) {
      <app-agent-config-modal
        [project]="project()!"
        [initial]="config()"
        (closed)="configOpen.set(false)"
        (saved)="onConfigSaved()"
      />
    }
  `,
})
export class AgentRunModalComponent implements OnInit {
  readonly project = input<Project | null>(null);
  readonly task = input<Task | null>(null);
  /** Set when the run targets a subtask instead of the whole task. */
  readonly subtask = input<Subtask | null>(null);
  /** HU-023: existing run to show (opened from the Agent activity dock). */
  readonly runId = input<string | null>(null);

  readonly closed = output<void>();
  /**
   * HU-023: emitted when the run is left in the background. The parent detail
   * modal closes too, otherwise the dock (not in the dialog top layer) would
   * stay hidden behind it.
   */
  readonly detached = output<void>();

  protected readonly agent = inject(AgentRunStore);
  private readonly projectsStore = inject(ProjectsStore);
  private readonly notesStore = inject(NotesStore);
  private readonly subtasksStore = inject(SubtasksStore);
  private readonly boardStore = inject(BoardStore);
  private readonly activity = inject(ActivityStore);
  private readonly createPlanSubtasks = inject(CreatePlanSubtasksUseCase);

  /** Run this modal is showing; `null` while composing a brand-new run. */
  protected readonly runKey = signal<string | null>(null);
  protected readonly config = signal<AgentConfig | null>(null);
  protected readonly configLoading = signal(true);
  protected readonly configOpen = signal(false);
  protected readonly detecting = signal(false);
  protected readonly detectError = signal<string | null>(null);
  protected readonly extraMaterial = signal('');
  protected readonly question = signal('');
  protected readonly answer = signal('');
  protected readonly closing = signal(false);
  protected readonly importError = signal<string | null>(null);

  /** Fase 2: answer textarea for the next blocker/resume round. */
  protected readonly resumeAnswer = signal('');
  protected readonly maxRounds = MAX_RESUME_ROUNDS;
  /** Fase 3: live log visibility (collapsed by default). */
  protected readonly showLog = signal(false);
  protected readonly planCreated = signal(false);

  /** Ticks the "elapsed" label while a run is open. */
  private readonly now = signal(Date.now());

  protected readonly currentRun = computed<AgentRunRecord | null>(() => {
    const id = this.runKey();
    return id ? this.agent.run(id) : null;
  });

  protected readonly phase = computed(() => this.currentRun()?.phase ?? 'idle');
  protected readonly subject = computed(
    () =>
      this.currentRun()?.target.subject ||
      this.subtask()?.title ||
      this.task()?.title ||
      '',
  );
  protected readonly summary = computed(() => this.currentRun()?.outcome?.parsed.summary ?? null);
  protected readonly blockers = computed(() => this.currentRun()?.outcome?.parsed.blockers ?? null);
  protected readonly files = computed(() => [
    ...(this.currentRun()?.outcome?.parsed.filesTouched ?? []),
  ]);
  protected readonly plan = computed(() => [...(this.currentRun()?.outcome?.parsed.plan ?? [])]);
  protected readonly logText = computed(() => (this.currentRun()?.log ?? []).join('\n'));
  protected readonly imported = computed(() => this.currentRun()?.imported ?? false);
  protected readonly error = computed(() => this.currentRun()?.error ?? null);
  protected readonly round = computed(() => this.currentRun()?.round ?? 0);
  protected readonly canResume = computed(() => this.round() < MAX_RESUME_ROUNDS);
  protected readonly canImport = computed(() => this.phase() === 'done');
  /** A failed run can only be relaunched when its launch context is present. */
  protected readonly canRelaunch = computed(
    () => this.config() !== null && this.project() !== null && this.task() !== null,
  );

  /** HU-023: newest activity rows, chronological, capped for the live view. */
  protected readonly recentActivity = computed(() => (this.currentRun()?.activity ?? []).slice(-8));

  protected readonly phaseLabel = computed(() => {
    const run = this.currentRun();
    const phase = run ? this.agent.workPhaseOf(run) : null;
    return phase ? PHASE_LABELS[phase] : null;
  });

  protected readonly cliLabel = computed(
    () => this.currentRun()?.target.cli ?? this.config()?.cli ?? 'agent',
  );
  protected readonly workingDirLabel = computed(
    () => this.currentRun()?.target.workingDir ?? this.config()?.workingDir ?? '',
  );

  protected readonly elapsedLabel = computed(() => {
    const run = this.currentRun();
    if (!run) {
      return '';
    }
    const end = run.finishedAt ?? this.now();
    const total = Math.max(0, Math.floor((end - run.startedAt) / 1000));
    if (total < 60) {
      return `${total}s`;
    }
    return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`;
  });

  private readonly timelineEl = viewChild<ElementRef<HTMLElement>>('timelineEl');
  private readonly logEl = viewChild<ElementRef<HTMLPreElement>>('logEl');

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));

    // Keep the newest activity/log line in view while the run streams.
    effect(() => {
      this.currentRun()?.activity;
      const element = this.timelineEl()?.nativeElement;
      if (element) {
        element.scrollTop = element.scrollHeight;
      }
    });
    effect(() => {
      this.currentRun()?.log;
      const element = this.logEl()?.nativeElement;
      if (element) {
        element.scrollTop = element.scrollHeight;
      }
    });
  }

  async ngOnInit(): Promise<void> {
    const runId = this.runId();
    if (runId) {
      this.runKey.set(runId);
      this.agent.focus(runId);
    }

    const project = this.project();
    if (project) {
      this.config.set(await this.agent.configFor(project.id));
    }
    this.configLoading.set(false);
  }

  protected onConfigSaved(): void {
    const project = this.project();
    if (!project) {
      return;
    }
    void this.agent.configFor(project.id).then((config) => {
      this.config.set(config);
      this.configLoading.set(false);
    });
  }

  protected iconFor(kind: AgentActivityKind): IconName {
    return ACTIVITY_ICONS[kind] ?? 'sparkles';
  }

  /**
   * Detects the CLI, builds the full prompt from the app state and launches.
   * The run id is captured immediately so the live view renders while the
   * agent works, and the run keeps going if the modal is closed.
   */
  protected async run(): Promise<void> {
    const config = this.config();
    const project = this.project();
    const task = this.task();
    if (!config || !project || !task || this.detecting()) {
      return;
    }

    this.detecting.set(true);
    this.detectError.set(null);
    const detection = await this.agent.detect(config.cli);
    this.detecting.set(false);

    if (!detection.installed) {
      this.detectError.set(
        `${config.cli} was not found${detection.version ? ` (${detection.version})` : ''}. ` +
          (detection.error ?? 'Install it and make sure it is on PATH and logged in.'),
      );
      return;
    }

    const subtask = this.subtask();
    const started = this.agent.start({
      config,
      prompt: this.buildPrompt(config.cli, project, task),
      target: {
        projectId: project.id,
        projectTitle: project.title,
        subject: subtask?.title ?? task.title,
        taskId: task.id,
        subtaskId: subtask?.id ?? null,
        subtask: subtask !== null,
      },
    });
    this.runKey.set(started.id);
    this.importError.set(null);

    await started.done;
    const finished = started.id ? this.agent.run(started.id) : null;
    if (finished?.phase === 'done') {
      await this.importSummary();
    }
  }

  protected async cancel(): Promise<void> {
    await this.agent.cancel(this.currentRun()?.id);
  }

  /** Fase 3: show/hide the live CLI log. */
  protected toggleLog(): void {
    this.showLog.update((open) => !open);
  }

  /**
   * Fase 3: converts the agent's `## Plan` checklist into real subtasks of
   * the parent task (duplicates skipped, capped, dense positions) and records
   * ONE summary activity entry for the batch.
   */
  protected createPlan(): void {
    const project = this.project();
    const taskId = this.currentRun()?.target.taskId ?? this.task()?.id ?? null;
    const steps = this.plan();
    if (!project || !taskId || !steps.length || this.planCreated()) {
      return;
    }

    const result = this.createPlanSubtasks.execute({
      projectId: project.id,
      taskId,
      planSteps: steps,
      existingSubtasks: this.subtasksStore.forTask(taskId),
      measurement: project.measurement,
    });

    this.subtasksStore.appendMany(result.subtasks);
    if (result.subtasks.length) {
      this.activity.record({
        projectId: project.id,
        type: 'subtask.created',
        subject: this.subject(),
        details: [{ label: 'Plan', from: '', to: `${result.subtasks.length} subtasks` }],
      });
    }
    this.planCreated.set(true);
  }

  /**
   * Fase 2: continues a blocked run with the user's answers. When the CLI
   * session was captured the follow-up prompt is just the answers (the session
   * holds the full history); otherwise the whole context is rebuilt and the
   * blocker report + answers are re-included.
   */
  protected async continueAgent(): Promise<void> {
    const run = this.currentRun();
    const config = this.config();
    const project = this.project();
    const task = this.task();
    const answer = this.resumeAnswer().trim();
    if (!run || !config || !project || !task || !answer || run.phase !== 'blocked') {
      return;
    }

    const followUp = buildFollowUpPrompt({
      blockers: this.blockers() ?? '',
      answers: answer,
      originalSummaryContext: this.summary() ?? '',
    });
    const prompt = run.sessionId
      ? followUp
      : `${this.buildPrompt(config.cli, project, task)}\n\n${followUp}`;

    this.resumeAnswer.set('');
    await this.agent.resume({ config, prompt, answer, runId: run.id });
    if (this.agent.run(run.id)?.phase === 'done') {
      await this.importSummary();
    }
  }

  /** Fase 2: imports the summary of a blocked run as it stands. */
  protected async importAnyway(): Promise<void> {
    await this.importSummary();
  }

  /** Creates the summary note + activity entry, then offers marking done. */
  protected async markDone(): Promise<void> {
    const run = this.currentRun();
    if (!run || run.phase !== 'done' || this.closing()) {
      return;
    }

    if (!run.imported) {
      await this.importSummary();
      if (!this.agent.run(run.id)?.imported) {
        return;
      }
    }

    this.closing.set(true);
    const target = run.target;
    if (target.subtaskId) {
      this.subtasksStore.setStatus(target.subtaskId, 'done');
    } else if (target.taskId) {
      this.boardStore.moveTask(target.taskId, 'done', 0);
    }
    this.agent.dismiss(run.id);
    this.closed.emit();
  }

  /**
   * Closes the modal WITHOUT touching the run. A running agent keeps working
   * in the background (HU-023) and a finished run stays in the dock for
   * review until it is imported or dismissed.
   */
  protected close(): void {
    if (this.phase() === 'running' || this.phase() === 'preparing') {
      // The dock lives outside the dialog top layer: tell the parent to close
      // so the user can actually see/use the run in the background.
      this.detached.emit();
    }
    this.closed.emit();
  }

  private async importSummary(): Promise<void> {
    const run = this.currentRun();
    const project = this.project();
    const workingDir = run?.target.workingDir ?? this.config()?.workingDir;
    const projectId = run?.target.projectId || project?.id;
    const subject = run?.target.subject || this.subject();

    if (!run || !workingDir || !projectId) {
      this.importError.set('The agent finished, but the working directory is unknown.');
      return;
    }

    const parsed = await this.agent.importRun(
      {
        projectId,
        subject,
        subtask: run.target.subtask,
      },
      { workingDir },
      run.id,
    );

    if (!parsed) {
      this.importError.set('The agent finished, but the summary note could not be created.');
      return;
    }
    this.importError.set(null);
  }

  /** Assembles the full context (never secrets) into the headless prompt. */
  private buildPrompt(cli: AgentCli, project: Project, task: Task): string {
    const subtask = this.subtask();
    const ancestors = this.projectsStore.ancestorsOf(project.id);
    const scope = [project.id, ...ancestors.map((ancestor) => ancestor.id)];

    const qaPairs = this.question().trim()
      ? [{ question: this.question().trim(), answer: this.answer().trim() }]
      : [];

    const siblings = subtask
      ? this.subtasksStore
          .forTask(subtask.taskId)
          .filter((candidate) => candidate.id !== subtask.id)
          .map((candidate) => ({ title: candidate.title, status: candidate.status }))
      : [];

    return buildAgentPrompt({
      workingDir: this.config()?.workingDir ?? '',
      task: {
        title: subtask?.title ?? task.title,
        note: subtask ? `${task.title}\n${task.note}`.trim() : task.note,
        status: subtask?.status ?? taskStatusLabel(task.status),
        estimateLabel: `${subtask?.points ?? task.points} ${unitLabel(project)}`,
      },
      projects: [project, ...ancestors].map((entry) => ({
        title: entry.title,
        description: entry.description,
        startDate: entry.startDate,
        endDate: entry.endDate,
      })),
      siblings,
      notes: this.notesStore
        .notesForScope(scope)
        .filter((note) => note.kind === 'text')
        .map((note) => ({ title: note.title, body: note.body })),
      qaPairs,
      extraMaterial: this.extraMaterial(),
    });
  }
}
