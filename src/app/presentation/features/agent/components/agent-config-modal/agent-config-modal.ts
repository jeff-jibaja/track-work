import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { AGENT_CLIS, AgentCli, AgentConfig } from '../../../../../domain/ports/agent-config.repository';
import { AgentRunStore } from '../../../../../application/agent-run.store';
import { Project } from '../../../../../domain/entities/project.model';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { ModalComponent } from '../../../../shared/ui/modal/modal';

/**
 * HU-022 Fase 1: per-project agent configuration (working directory + CLI).
 * Reachable from the Run flow when config/detection is missing and from the
 * task detail modal header.
 */
@Component({
  selector: 'app-agent-config-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalComponent, ButtonComponent, IconComponent],
  styleUrl: './agent-config-modal.css',
  template: `
    <app-modal title="Agent settings" (closed)="closed.emit()">
      <div class="agent-form">
        <p class="hint">
          Configure where the agent works for “{{ project().title }}”. The CLI runs headlessly in
          that directory; only the desktop app can launch it.
        </p>

        <div class="field">
          <label class="field__label" for="agent-working-dir">Working directory</label>
          <div class="field__row">
            <input
              id="agent-working-dir"
              class="field__input"
              type="text"
              [value]="workingDir()"
              (input)="workingDir.set($any($event.target).value)"
              placeholder="/path/to/repo"
              spellcheck="false"
            />
            @if (desktopAvailable()) {
              <button
                appButton
                variant="ghost"
                size="sm"
                type="button"
                class="field__browse"
                [disabled]="picking()"
                (click)="browse()"
              >
                <app-icon name="file" [size]="13" />
                {{ picking() ? 'Choosing…' : 'Browse…' }}
              </button>
            }
          </div>
          @if (!desktopAvailable()) {
            <p class="field__hint">
              Browsing for a folder needs the desktop app. You can still type the path.
            </p>
          }
        </div>

        <div class="field">
          <label class="field__label" for="agent-cli">CLI agent</label>
          <select
            id="agent-cli"
            class="field__input field__select"
            [value]="cli()"
            (change)="cli.set($any($event.target).value)"
          >
            @for (name of clis; track name) {
              <option [value]="name">{{ name }}</option>
            }
          </select>
        </div>

        <label class="field field--check">
          <input
            class="field__check"
            type="checkbox"
            [checked]="autoApprove()"
            (change)="autoApprove.set($any($event.target).checked)"
          />
          <span class="field__check-text">
            Let the agent create and edit files in the working directory. Headless runs cannot
            answer permission prompts; off means read-only.
          </span>
        </label>

        <label class="field field--check">
          <input
            class="field__check"
            type="checkbox"
            [checked]="allowCommands()"
            [disabled]="!autoApprove()"
            (change)="allowCommands.set($any($event.target).checked)"
          />
          <span class="field__check-text">
            Allow the agent to run shell commands (Bash). Only enable this if you trust the task
            content; off keeps it to read/edit files.
          </span>
        </label>

        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }

        <div class="actions">
          <button appButton variant="ghost" size="sm" type="button" (click)="closed.emit()">
            Cancel
          </button>
          <button
            appButton
            variant="dark"
            size="sm"
            type="button"
            [disabled]="picking()"
            (click)="save()"
          >
            Save
          </button>
        </div>
      </div>
    </app-modal>
  `,
})
export class AgentConfigModalComponent {
  readonly project = input.required<Project>();
  /** Pre-fills the form; set when opened from the Run flow. */
  readonly initial = input<AgentConfig | null>(null);

  readonly closed = output<void>();
  /** Emitted after a successful save so the Run flow can continue. */
  readonly saved = output<void>();

  private readonly agent = inject(AgentRunStore);

  protected readonly clis = AGENT_CLIS;
  protected readonly workingDir = signal(this.initial()?.workingDir ?? '');
  protected readonly cli = signal<AgentCli>(this.initial()?.cli ?? 'claude');
  protected readonly autoApprove = signal(this.initial()?.autoApprove === true);
  protected readonly allowCommands = signal(this.initial()?.allowCommands === true);
  protected readonly error = signal<string | null>(null);
  protected readonly desktopAvailable = this.agent.available;
  protected readonly picking = signal(false);

  /** Opens the native folder chooser (desktop only) and fills the input. */
  protected async browse(): Promise<void> {
    if (this.picking()) {
      return;
    }
    this.picking.set(true);
    try {
      const path = await this.agent.pickDirectory();
      if (path) {
        this.workingDir.set(path);
        this.error.set(null);
      }
    } finally {
      this.picking.set(false);
    }
  }

  protected async save(): Promise<void> {
    const workingDir = this.workingDir().trim();
    if (!workingDir) {
      this.error.set('Enter the working directory the agent should operate in.');
      return;
    }

    await this.agent.saveConfig(this.project().id, {
      workingDir,
      cli: this.cli(),
      autoApprove: this.autoApprove(),
      allowCommands: this.autoApprove() && this.allowCommands(),
    });
    this.saved.emit();
    this.closed.emit();
  }
}
