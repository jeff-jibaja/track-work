import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import {
  AgentRunPhase,
  AgentRunRecord,
  AgentRunStore,
} from '../../../../../application/agent-run.store';
import { IconComponent, IconName } from '../../../../shared/ui/icon/icon';

const ACTIVE_PHASES: readonly AgentRunPhase[] = ['preparing', 'running'];
const REVIEW_PHASES: readonly AgentRunPhase[] = ['done', 'blocked', 'error'];

/**
 * HU-023: always-available dock for background agent runs.
 *
 * A compact chip shows how many runs are working or waiting for review; the
 * panel lists every run with its friendly status, lets the user stop an active
 * one and opens any run for its summary/close-out.
 */
@Component({
  selector: 'app-agent-activity-dock',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  styleUrl: './agent-activity-dock.css',
  template: `
    @if (runs().length) {
      <section class="dock" [class.dock--open]="open()" aria-label="Agent activity">
        @if (open()) {
          <div class="dock__panel">
            <header class="dock__header">
              <h2>Agent activity</h2>
              <button
                class="dock__close"
                type="button"
                aria-label="Close agent activity"
                (click)="open.set(false)"
              >
                <app-icon name="close" [size]="12" />
              </button>
            </header>

            <ul class="dock__list">
              @for (run of runs(); track run.id) {
                <li class="dock__item">
                  <button class="dock__main" type="button" (click)="select(run)">
                    <span
                      class="dock__dot"
                      [class.dock__dot--active]="isActive(run)"
                      [class.dock__dot--review]="needsReview(run)"
                      aria-hidden="true"
                    ></span>
                    <span class="dock__body">
                      <span class="dock__subject">
                        {{ run.target.subject || 'Agent run' }}
                      </span>
                      <span class="dock__meta">
                        {{ run.target.projectTitle || 'Project' }} · {{ statusLabel(run) }} ·
                        {{ elapsed(run) }}
                      </span>
                    </span>
                  </button>
                  @if (isActive(run)) {
                    <button
                      class="dock__action"
                      type="button"
                      [attr.aria-label]="'Stop ' + (run.target.subject || 'agent run')"
                      (click)="stop(run.id)"
                    >
                      Stop
                    </button>
                  } @else {
                    <button
                      class="dock__action"
                      type="button"
                      [attr.aria-label]="'Dismiss ' + (run.target.subject || 'agent run')"
                      (click)="dismiss(run.id)"
                    >
                      Dismiss
                    </button>
                  }
                </li>
              }
            </ul>
          </div>
        }

        <button
          class="dock__chip"
          [class.dock__chip--active]="anyActive()"
          type="button"
          [attr.aria-expanded]="open()"
          (click)="open.update((value) => !value)"
        >
          <span class="dock__chip-icon">
            <app-icon [name]="chipIcon()" [size]="13" />
          </span>
          <span>{{ summaryLabel() }}</span>
          @if (anyActive()) {
            <span class="dock__spinner" aria-hidden="true"></span>
          }
        </button>
      </section>
    }
  `,
})
export class AgentActivityDockComponent {
  private readonly agent = inject(AgentRunStore);

  /** Emits the run id to open in the run modal. */
  readonly openRun = output<string>();

  protected readonly open = signal(false);
  private readonly now = signal(Date.now());

  protected readonly runs = computed(() => [...this.agent.runs()].reverse());
  protected readonly anyActive = computed(() => this.agent.activeRunCount() > 0);

  protected readonly chipIcon = computed<IconName>(() =>
    this.anyActive() ? 'sparkles' : 'history',
  );

  protected readonly summaryLabel = computed(() => {
    const active = this.agent.activeRunCount();
    const review = this.agent.reviewRunCount();
    const activeLabel =
      active === 1 ? 'Agent working…' : `${active} agents working…`;
    const reviewLabel = review === 1 ? '1 run to review' : `${review} runs to review`;
    if (active && review) {
      return `${active} running · ${review} to review`;
    }
    if (active) {
      return activeLabel;
    }
    if (review) {
      return reviewLabel;
    }
    return 'Agent activity';
  });

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected isActive(run: AgentRunRecord): boolean {
    return ACTIVE_PHASES.includes(run.phase);
  }

  protected needsReview(run: AgentRunRecord): boolean {
    return REVIEW_PHASES.includes(run.phase) && !run.imported;
  }

  protected statusLabel(run: AgentRunRecord): string {
    switch (run.phase) {
      case 'preparing':
        return 'Starting…';
      case 'running':
        return this.phaseLabel(run);
      case 'done':
        return run.imported ? 'Done' : 'Done — review';
      case 'blocked':
        return 'Needs answers';
      case 'cancelled':
        return 'Cancelled';
      case 'error':
        return 'Failed';
      default:
        return 'Idle';
    }
  }

  protected elapsed(run: AgentRunRecord): string {
    const end = run.finishedAt ?? this.now();
    const total = Math.max(0, Math.floor((end - run.startedAt) / 1000));
    if (total < 60) {
      return `${total}s`;
    }
    return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`;
  }

  protected select(run: AgentRunRecord): void {
    this.open.set(false);
    this.agent.focus(run.id);
    this.openRun.emit(run.id);
  }

  protected stop(runId: string): void {
    void this.agent.cancel(runId);
  }

  protected dismiss(runId: string): void {
    this.agent.dismiss(runId);
  }

  private phaseLabel(run: AgentRunRecord): string {
    switch (this.agent.workPhaseOf(run)) {
      case 'analyzing':
        return 'Analyzing';
      case 'planning':
        return 'Planning';
      case 'executing':
        return 'Executing';
      case 'summarizing':
        return 'Summarizing';
      default:
        return 'Working…';
    }
  }
}
