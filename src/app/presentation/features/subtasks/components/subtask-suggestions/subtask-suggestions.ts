import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { SubtaskSuggestion } from '../../../../../domain/entities/subtask.model';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { IconComponent } from '../../../../shared/ui/icon/icon';

/**
 * Review panel for model proposals: nothing is added until the user picks the
 * suggestions they want. HU-021: estimates are labelled in the project's unit.
 */
@Component({
  selector: 'app-subtask-suggestions',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, IconComponent],
  styleUrl: './subtask-suggestions.css',
  template: `
    <section class="suggestions" aria-label="AI subtask suggestions">
      <header class="suggestions__header">
        <span class="suggestions__badge">
          <app-icon name="sparkles" [size]="12" />
        </span>
        <div class="suggestions__heading">
          <p class="suggestions__title">AI suggestions</p>
          <p class="suggestions__subtitle">Pick the ones that make sense. Nothing is saved yet.</p>
        </div>
      </header>

      @if (loading()) {
        <p class="suggestions__status">Asking the model for a first draft…</p>
      } @else if (error()) {
        <p class="suggestions__error" role="alert">{{ error() }}</p>
      } @else if (!configured()) {
        <p class="suggestions__status">
          No model is configured yet. Add an Ollama, OpenCode, OpenAI or Anthropic model.
        </p>
      } @else {
        <ul class="suggestions__list">
          @for (suggestion of suggestions(); track suggestion.title; let i = $index) {
            <li>
              <label class="suggestion">
                <input
                  type="checkbox"
                  class="suggestion__check"
                  [checked]="isSelected(i)"
                  (change)="toggle(i)"
                />
                <span class="suggestion__body">
                  <span class="suggestion__name">{{ suggestion.title }}</span>
                  <span class="suggestion__meta">
                    {{ suggestion.points }} {{ unit() }} · {{ suggestion.category }}
                    @if (suggestion.startDate || suggestion.endDate) {
                      · {{ suggestion.startDate || '…' }} → {{ suggestion.endDate || '…' }}
                    }
                  </span>
                </span>
              </label>
            </li>
          } @empty {
            <li class="suggestions__status">
              The model did not propose new subtasks. Try again or add them by hand.
            </li>
          }
        </ul>
      }

      <footer class="suggestions__actions">
        <button appButton variant="ghost" size="sm" type="button" (click)="dismissed.emit()">
          Dismiss
        </button>
        <div class="suggestions__primary">
          <button
            appButton
            variant="ghost"
            size="sm"
            type="button"
            (click)="configureRequested.emit()"
          >
            <app-icon name="settings" [size]="11" />
            Configure
          </button>
          <button
            appButton
            variant="dark"
            size="sm"
            type="button"
            [disabled]="selected().length === 0"
            (click)="accept()"
          >
            Add selected ({{ selected().length }})
          </button>
        </div>
      </footer>
    </section>
  `,
})
export class SubtaskSuggestionsComponent {
  readonly suggestions = input.required<readonly SubtaskSuggestion[]>();
  readonly loading = input(false);
  readonly error = input<string | null>(null);
  readonly configured = input(true);
  /** HU-021: unit of the owning project (`pts` / `h`). */
  readonly unit = input<'pts' | 'h'>('pts');

  readonly accepted = output<readonly SubtaskSuggestion[]>();
  readonly configureRequested = output<void>();
  readonly dismissed = output<void>();

  protected readonly selected = signal<readonly number[]>([]);

  constructor() {
    effect(() => {
      this.suggestions();
      this.selected.set([]);
    });
  }

  protected isSelected(index: number): boolean {
    return this.selected().includes(index);
  }

  protected toggle(index: number): void {
    const selected = this.selected();
    this.selected.set(
      selected.includes(index)
        ? selected.filter((candidate) => candidate !== index)
        : [...selected, index],
    );
  }

  protected accept(): void {
    const selected = new Set(this.selected());
    const picked = this.suggestions().filter((_, index) => selected.has(index));
    if (picked.length) {
      this.accepted.emit(picked);
      this.selected.set([]);
    }
  }
}
