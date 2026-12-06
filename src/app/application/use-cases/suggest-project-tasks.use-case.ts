import { inject, Injectable } from '@angular/core';
import { AiSettings } from '../../domain/entities/ai-settings.model';
import { ChatMessage, ProjectTaskReply } from '../../domain/entities/project-task-suggestion.model';
import { ProjectTaskSuggestionContext, ProjectTaskSuggestionPort } from '../../domain/ports/project-task-suggestion.port';
import { buildProjectTaskMessages } from '../../infrastructure/ai/build-project-task-prompt';
import { parseProjectTaskReply } from '../../infrastructure/ai/parse-project-task-suggestions';

/**
 * One round of the HU-018 conversation: builds the messages (context, history
 * and, when the round cap is reached, the forced-task instruction), asks the
 * model and parses the raw answer into questions or deduplicated tasks.
 */
@Injectable({ providedIn: 'root' })
export class SuggestProjectTasksUseCase {
  private readonly ai = inject(ProjectTaskSuggestionPort);

  async execute(
    context: ProjectTaskSuggestionContext,
    history: readonly ChatMessage[],
    settings: AiSettings,
  ): Promise<ProjectTaskReply> {
    const messages = buildProjectTaskMessages(context, history);
    const content = await this.ai.respond(settings, messages);
    return parseProjectTaskReply(
      content,
      context.existingTasks.map((task) => task.title),
      context.project.measurement,
    );
  }
}
