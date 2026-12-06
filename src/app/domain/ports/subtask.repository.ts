import { Subtask } from '../entities/subtask.model';

/** Persistence port for every subtask of the workspace. */
export abstract class SubtaskRepository {
  abstract load(): readonly Subtask[];
  abstract save(subtasks: readonly Subtask[]): void;
}
