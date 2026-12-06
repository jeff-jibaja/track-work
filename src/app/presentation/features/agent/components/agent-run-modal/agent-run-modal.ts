import {
  ChangeDetectionStrategy,
  Component,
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
import { MAX_RESUME_ROUNDS, AgentRunStore } from '../../../../../application/agent-run.store';
import {
  buildAgentPrompt,
  buildFollowUpPrompt,
} from '../../../../../application/agent/prompt-builder';
import { AgentWorkPhase } from '../../../../../application/agent/agent-phase';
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
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { ModalComponent } from '../../../../shared/ui/modal/modal';
import { AgentConfigModalComponent } from '../agent-config-modal/agent-config-modal';

/**
 * HU-022 Fase 1 launch flow: shows the run state (preparing / running /
 * result), collects extra material and pre-answered clarifications, and on
 * success creates the summary note and offers "Mark as done".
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
      } @else if (!config()) {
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
        @switch (agent.phase()) {
          @case ('running') {
            <p class="hint">
              Running <strong>{{ config()!.cli }}</strong> in {{ config()!.workingDir }}…
              This can take up to 15 minutes.
            </p>
            @if (phaseLabel(); as label) {
              <p class="phase"><app-icon name="sparkles" [size]="11" /> {{ label }}</p>
            }
            @if (showLog()) {
              <pre #logEl class="log">{{ logText() }}</pre>
            }
            <div class="actions">
              <button appButton variant="ghost" size="sm" type="button" (click)="toggleLog()">
                {{ showLog() ? 'Hide log' : 'Show log' }}
              </button>
              <button appButton variant="ghost" size="sm" type="button" (click)="cancel()">
                Cancel run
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
            @if (importError()) {
              <p class="error" role="alert">{{ importError() }}</p>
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
                [disabled]="imported()"
                (click)="markDone()"
              >
                <app-icon name="check" [size]="11" />
                Mark as done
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
            @if (plan().length && !planCreated()) {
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
            @if (agent.canResume()) {
              <label class="field">
                <span>Your answers (round {{ agent.round() + 1 }} of {{ maxRounds }})</span>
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
              @if (agent.canResume()) {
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
                <button appButton variant="dark" size="sm" type="button" (click)="markDone()">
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
            <p class="error" role="alert">{{ agent.error() ?? 'The agent run failed.' }}</p>
            @if (detectError()) {
              <p class="hint">{{ detectError() }}</p>
            }
            <div class="actions">
              <button appButton variant="ghost" size="sm" type="button" (click)="close()">
                Close
              </button>
              <button appButton variant="dark" size="sm" type="button" (click)="run()">
                Retry
              </button>
            </div>
          }
          @default {
            <p class="hint">
              The agent will analyze, implement and summarize inside
              <strong>{{ config()!.workingDir }}</strong>, using the project context and the
              project's text notes (secrets are never sent).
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

  readonly closed = output<void>();

  protected readonly agent = inject(AgentRunStore);
  private readonly projectsStore = inject(ProjectsStore);
  private readonly notesStore = inject(NotesStore);
  private readonly subtasksStore = inject(SubtasksStore);
  private readonly boardStore = inject(BoardStore);
  private readonly activity = inject(ActivityStore);
  private readonly createPlanSubtasks = inject(CreatePlanSubtasksUseCase);

  protected readonly config = signal<AgentConfig | null>(null);
  protected readonly configLoading = signal(true);
  protected readonly configOpen = signal(false);
  protected readonly detecting = signal(false);
  protected readonly detectError = signal<string | null>(null);
  protected readonly extraMaterial = signal('');
  protected readonly question = signal('');
  protected readonly answer = signal('');
  protected readonly imported = signal(false);
  protected readonly importError = signal<string | null>(null);

  /** Fase 2: answer textarea for the next blocker/resume round. */
  protected readonly resumeAnswer = signal('');
  protected readonly maxRounds = MAX_RESUME_ROUNDS;
  /** Fase 3: live log visibility (collapsed by default). */
  protected readonly showLog = signal(false);
  protected readonly planCreated = signal(false);

  protected readonly subject = computed(() => this.subtask()?.title ?? this.task()?.title ?? '');
  protected readonly summary = computed(() => this.agent.outcome()?.parsed.summary ?? null);
  protected readonly blockers = computed(() => this.agent.outcome()?.parsed.blockers ?? null);
  protected readonly files = computed(() => [...(this.agent.outcome()?.parsed.filesTouched ?? [])]);
  /** Fase 3: plan checklist steps extracted from the output. */
  protected readonly plan = computed(() => [...(this.agent.outcome()?.parsed.plan ?? [])]);
  protected readonly logText = computed(() => this.agent.log().join('\n'));

  /** Fase 3: human label of the phase detected from the streamed log. */
  protected readonly phaseLabel = computed(() => {
    const labels: Record<AgentWorkPhase, string> = {
      analyzing: 'Analyzing the context…',
      planning: 'Planning the steps…',
      executing: 'Executing changes…',
      summarizing: 'Generating deliverables…',
    };
    const phase = this.agent.workPhase();
    return phase ? labels[phase] : null;
  });

  private readonly logEl = viewChild<ElementRef<HTMLPreElement>>('logEl');

  constructor() {
    // Fase 3: keep the live log pinned to the bottom while lines arrive.
    effect(() => {
      const element = this.logEl()?.nativeElement;
      if (element) {
        this.agent.log();
        element.scrollTop = element.scrollHeight;
      }
    });
  }

  async ngOnInit(): Promise<void> {
    const project = this.project();
    if (!project) {
      this.configLoading.set(false);
      return;
    }
    this.config.set(await this.agent.configFor(project.id));
    this.configLoading.set(false);
  }

  protected onConfigSaved(): void {
    void this.ngOnInit();
  }

  /** Detects the CLI, builds the full prompt from the app state and launches. */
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

    await this.agent.launch({ config, prompt: this.buildPrompt(config.cli, project, task) });
    if (this.agent.phase() === 'done') {
      await this.importSummary();
    }
  }

  protected async cancel(): Promise<void> {
    await this.agent.cancel();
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
    const task = this.task();
    const steps = this.plan();
    if (!project || !task || !steps.length || this.planCreated()) {
      return;
    }

    const result = this.createPlanSubtasks.execute({
      projectId: project.id,
      taskId: task.id,
      planSteps: steps,
      existingSubtasks: this.subtasksStore.forTask(task.id),
      measurement: project.measurement,
    });

    this.subtasksStore.appendMany(result.subtasks);
    if (result.subtasks.length) {
      this.activity.record({
        projectId: project.id,
        type: 'subtask.created',
        subject: task.title,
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
    const config = this.config();
    const project = this.project();
    const task = this.task();
    const answer = this.resumeAnswer().trim();
    if (!config || !project || !task || !answer || this.agent.phase() !== 'blocked') {
      return;
    }

    const followUp = buildFollowUpPrompt({
      blockers: this.blockers() ?? '',
      answers: answer,
      originalSummaryContext: this.summary() ?? '',
    });
    const prompt = this.agent.sessionId()
      ? followUp
      : `${this.buildPrompt(config.cli, project, task)}\n\n${followUp}`;

    this.resumeAnswer.set('');
    await this.agent.resume({ config, prompt, answer });
    if (this.agent.phase() === 'done') {
      await this.importSummary();
    }
  }

  /** Fase 2: imports the summary of a blocked run as it stands. */
  protected async importAnyway(): Promise<void> {
    await this.importSummary();
  }

  /** Creates the summary note + activity entry, then offers marking done. */
  protected async markDone(): Promise<void> {
    const task = this.task();
    const subtask = this.subtask();
    if (!this.imported()) {
      this.importError.set('Nothing to close yet.');
      return;
    }

    if (subtask) {
      this.subtasksStore.setStatus(subtask.id, 'done');
    } else if (task) {
      this.boardStore.moveTask(task.id, 'done', 0);
    }
    this.close();
  }

  protected close(): void {
    this.agent.reset();
    this.closed.emit();
  }

  private async importSummary(): Promise<void> {
    const project = this.project();
    const workingDir = this.config()?.workingDir;
    if (!project || !workingDir) {
      return;
    }

    const parsed = await this.agent.importRun(
      {
        projectId: project.id,
        subject: this.subject(),
        subtask: this.subtask() !== null,
      },
      { workingDir },
    );

    if (!parsed) {
      this.importError.set('The agent finished, but the summary note could not be created.');
      return;
    }
    this.imported.set(true);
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
