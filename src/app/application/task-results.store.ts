import { computed, inject, Injectable, signal } from '@angular/core';
import {
  isBlankTaskResult,
  normalizeTaskResultBody,
  sortTaskResults,
  TaskResult,
  TaskResultDraft,
} from '../domain/entities/task-result.model';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { TaskResultRepository } from '../domain/ports/task-result.repository';

const NO_RESULTS: readonly TaskResult[] = [];

/**
 * Results of every task: an append-only log of what was done on each card.
 * Entries are grouped per task and shown newest first, so the latest progress
 * is the first thing the user (or an agent) reads.
 */
@Injectable({ providedIn: 'root' })
export class TaskResultsStore {
  private readonly repository = inject(TaskResultRepository);
  private readonly ids = inject(IdGenerator);
  private readonly clock = inject(Clock);

  private readonly state = signal<readonly TaskResult[]>([]);

  readonly results = this.state.asReadonly();

  private readonly grouped = computed<ReadonlyMap<string, readonly TaskResult[]>>(() => {
    const grouped = new Map<string, TaskResult[]>();

    for (const result of this.state()) {
      const list = grouped.get(result.taskId);
      if (list) {
        list.push(result);
      } else {
        grouped.set(result.taskId, [result]);
      }
    }

    for (const [taskId, list] of grouped) {
      grouped.set(taskId, sortTaskResults(list));
    }

    return grouped;
  });

  hydrate(): void {
    this.state.set(this.repository.load());
  }

  /** Results of one task, newest first. */
  forTask(taskId: string): readonly TaskResult[] {
    return this.grouped().get(taskId) ?? NO_RESULTS;
  }

  count(taskId: string): number {
    return this.grouped().get(taskId)?.length ?? 0;
  }

  add(projectId: string, taskId: string, draft: TaskResultDraft): TaskResult | null {
    if (isBlankTaskResult(draft)) {
      return null;
    }

    const result: TaskResult = {
      id: this.ids.next(),
      projectId,
      taskId,
      body: normalizeTaskResultBody(draft.body),
      createdAt: this.clock.nowIso(),
    };

    this.commit([...this.state(), result]);
    return result;
  }

  remove(resultId: string): boolean {
    const next = this.state().filter((result) => result.id !== resultId);
    if (next.length === this.state().length) {
      return false;
    }

    this.commit(next);
    return true;
  }

  /** Called when the parent task is deleted. */
  removeForTask(taskId: string): void {
    this.removeForTasks([taskId]);
  }

  /** Batch variant used by the task and project cascades. */
  removeForTasks(taskIds: readonly string[]): void {
    const ids = new Set(taskIds);
    const next = this.state().filter((result) => !ids.has(result.taskId));
    if (next.length !== this.state().length) {
      this.commit(next);
    }
  }

  /** Keeps the denormalised project reference in sync after a task move. */
  reassignProject(taskIds: readonly string[], projectId: string): void {
    const ids = new Set(taskIds);
    const affected = this.state().some(
      (result) => ids.has(result.taskId) && result.projectId !== projectId,
    );
    if (!affected) {
      return;
    }

    this.commit(
      this.state().map((result) =>
        ids.has(result.taskId) ? { ...result, projectId } : result,
      ),
    );
  }

  private commit(results: readonly TaskResult[]): void {
    this.state.set(results);
    this.repository.save(results);
  }
}
