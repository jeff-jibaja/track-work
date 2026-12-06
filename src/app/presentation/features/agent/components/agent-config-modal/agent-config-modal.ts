import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { AGENT_CLIS, AgentCli } from '../../../../../domain/ports/agent-config.repository';
import { AgentRunStore } from '../../../../../application/agent-run.store';
import { Project } from '../../../../../domain/entities/project.model';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { ModalComponent } from '../../../../shared/ui/modal/modal';

/**
 * HU-022 Fase 1: per-project agent configuration (working directory + CLI).
 * Reachable from the Run flow when config/detection is missing and from the
 * task detail modal header.
 */
@Component({
  selector: 'app-agent-config-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalComponent, ButtonComponent],
  styleUrl: './agent-config-modal.css',
  template: `
    <app-modal title="Agent settings" (closed)="closed.emit()">
      <p class="hint">
        Configure where the agent works for “{{ project().title }}”. The CLI runs headlessly in
        that directory; only the desktop app can launch it.
      </p>

      <label class="field">
        <span>Working directory</span>
        <input
          type="text"
          [value]="workingDir()"
          (input)="workingDir.set($any($event.target).value)"
          placeholder="/path/to/repo"
          spellcheck="false"
        />
      </label>

      <label class="field">
        <span>CLI agent</span>
        <select [value]="cli()" (change)="cli.set($any($event.target).value)">
          @for (name of clis; track name) {
            <option [value]="name">{{ name }}</option>
          }
        </select>
      </label>

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }

      <div class="actions">
        <button appButton variant="ghost" size="sm" type="button" (click)="closed.emit()">
          Cancel
        </button>
        <button appButton variant="dark" size="sm" type="button" (click)="save()">
          Save
        </button>
      </div>
    </app-modal>
  `,
})
export class AgentConfigModalComponent {
  readonly project = input.required<Project>();
  /** Pre-fills the form; set when opened from the Run flow. */
  readonly initial = input<{ workingDir: string; cli: AgentCli } | null>(null);

  readonly closed = output<void>();
  /** Emitted after a successful save so the Run flow can continue. */
  readonly saved = output<void>();

  private readonly agent = inject(AgentRunStore);

  protected readonly clis = AGENT_CLIS;
  protected readonly workingDir = signal(this.initial()?.workingDir ?? '');
  protected readonly cli = signal<AgentCli>(this.initial()?.cli ?? 'claude');
  protected readonly error = signal<string | null>(null);

  protected async save(): Promise<void> {
    const workingDir = this.workingDir().trim();
    if (!workingDir) {
      this.error.set('Enter the working directory the agent should operate in.');
      return;
    }

    await this.agent.saveConfig(this.project().id, { workingDir, cli: this.cli() });
    this.saved.emit();
    this.closed.emit();
  }
}
