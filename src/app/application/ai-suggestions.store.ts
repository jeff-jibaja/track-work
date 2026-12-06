import { computed, inject, Injectable, signal } from '@angular/core';
import { SubtaskSuggestionInput } from '../domain/ports/ai-suggestion.port';
import { SubtaskSuggestion } from '../domain/entities/subtask.model';
import { AiSettingsStore } from './ai-settings.store';
import { SuggestSubtasksUseCase } from './use-cases/suggest-subtasks.use-case';

const EMPTY: readonly SubtaskSuggestion[] = [];

/** Loading and error state of the AI suggestions panel. */
@Injectable({ providedIn: 'root' })
export class AiSuggestionsStore {
  private readonly useCase = inject(SuggestSubtasksUseCase);
  private readonly settings = inject(AiSettingsStore);

  private readonly state = signal<readonly SubtaskSuggestion[]>([]);
  private readonly loadingState = signal(false);
  private readonly errorState = signal<string | null>(null);

  readonly suggestions = this.state.asReadonly();
  readonly loading = this.loadingState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly configured = computed(() => this.settings.configured());

  async suggest(input: SubtaskSuggestionInput): Promise<void> {
    if (!this.settings.configured()) {
      this.errorState.set('Configure a model before asking for suggestions.');
      return;
    }

    this.loadingState.set(true);
    this.errorState.set(null);

    try {
      this.state.set(await this.useCase.execute(input, this.settings.settings()));
    } catch (error) {
      this.state.set(EMPTY);
      this.errorState.set(
        error instanceof Error ? error.message : 'The model could not propose subtasks.',
      );
    } finally {
      this.loadingState.set(false);
    }
  }

  clear(): void {
    this.state.set(EMPTY);
    this.errorState.set(null);
  }
}
