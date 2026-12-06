import { AiSettings } from '../entities/ai-settings.model';
import { Project } from '../entities/project.model';
import { Subtask, SubtaskSuggestion } from '../entities/subtask.model';
import { Task } from '../entities/task.model';

/** Everything the model needs to propose meaningful subtasks. */
export interface SubtaskSuggestionInput {
  readonly project: Project;
  readonly task: Task;
  readonly subtasks: readonly Subtask[];
  /** Local calendar day, used to keep proposed dates in the future. */
  readonly today: string;
}

/** Port for the model that proposes subtasks. */
export abstract class AiSuggestionPort {
  abstract suggest(
    settings: AiSettings,
    input: SubtaskSuggestionInput,
  ): Promise<readonly SubtaskSuggestion[]>;
}
