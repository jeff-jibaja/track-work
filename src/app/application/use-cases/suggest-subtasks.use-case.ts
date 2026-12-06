import { inject, Injectable } from '@angular/core';
import { AiSettings } from '../../domain/entities/ai-settings.model';
import { SubtaskSuggestion } from '../../domain/entities/subtask.model';
import { AiSuggestionPort, SubtaskSuggestionInput } from '../../domain/ports/ai-suggestion.port';

/** Asks the model for subtasks and drops duplicates of existing ones. */
@Injectable({ providedIn: 'root' })
export class SuggestSubtasksUseCase {
  private readonly ai = inject(AiSuggestionPort);

  async execute(
    input: SubtaskSuggestionInput,
    settings: AiSettings,
  ): Promise<readonly SubtaskSuggestion[]> {
    const suggestions = await this.ai.suggest(settings, input);
    const existing = new Set(input.subtasks.map((subtask) => subtask.title.trim().toLowerCase()));

    return suggestions
      .filter((suggestion) => !existing.has(suggestion.title.trim().toLowerCase()))
      .slice(0, 8);
  }
}
