import { TaskResult } from '../entities/task-result.model';

/** Persistence port for every task result of the workspace. */
export abstract class TaskResultRepository {
  abstract load(): readonly TaskResult[];
  abstract save(results: readonly TaskResult[]): void;
}
