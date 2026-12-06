import { Task } from '../entities/task.model';

/**
 * Port that the application layer uses to load and persist the board.
 * The implementation lives in the infrastructure layer, so persistence can be
 * swapped (local storage, HTTP API, database…) without touching the business rules.
 */
export abstract class TaskRepository {
  abstract load(): readonly Task[];
  abstract save(tasks: readonly Task[]): void;
}
