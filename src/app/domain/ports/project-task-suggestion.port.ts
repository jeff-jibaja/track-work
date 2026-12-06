import { AiSettings } from '../entities/ai-settings.model';
import { ChatMessage } from '../entities/project-task-suggestion.model';
import { Project } from '../entities/project.model';
import { ProjectNote } from '../entities/project-note.model';
import { Task } from '../entities/task.model';

/**
 * Everything the model needs to propose tasks for the active leaf project.
 * Secret notes are excluded before this context is ever assembled, and
 * `contextText` already carries note bodies plus usable attachment text.
 */
export interface ProjectTaskSuggestionContext {
  readonly project: Project;
  /** Chain above the active project: objectives and dates only. */
  readonly ancestors: readonly Project[];
  readonly existingTasks: readonly Task[];
  /** Non-secret notes of the consolidated scope (HU-012). */
  readonly notes: readonly ProjectNote[];
  readonly contextText: string;
  readonly today: string;
}

/**
 * Port for the conversation with the model behind HU-018. Unlike the subtask
 * port, it returns the raw answer: questions and tasks alternate across turns,
 * so parsing stays in a pure, unit-tested layer.
 */
export abstract class ProjectTaskSuggestionPort {
  abstract respond(
    settings: AiSettings,
    messages: readonly ChatMessage[],
  ): Promise<string>;
}
