import { inject, Injectable } from '@angular/core';
import { ImportedTask } from '../task-import.model';
import { createSubtask, Subtask } from '../../domain/entities/subtask.model';
import { createTask, Task } from '../../domain/entities/task.model';
import { DEFAULT_MEASUREMENT, Measurement } from '../../domain/entities/project.model';
import { Clock } from '../../domain/ports/clock.port';
import { IdGenerator } from '../../domain/ports/id-generator.port';

export interface ImportTasksInput {
  readonly tasks: readonly Task[];
  readonly subtasks: readonly Subtask[];
  readonly projectId: string;
  readonly imported: readonly ImportedTask[];
  /** HU-021: unit of the destination project; defaults to points. */
  readonly measurement?: Measurement;
}

export interface ImportTasksOutput {
  /** Full task array including the imported ones (in arrival order). */
  readonly tasks: readonly Task[];
  /** Full subtask array including the imported ones. */
  readonly subtasks: readonly Subtask[];
  readonly taskCount: number;
  readonly subtaskCount: number;
}

/**
 * HU-020: appends validated imported tasks (and their subtasks) to the
 * workspace arrays without touching existing rows. Positions of the imported
 * subtasks are dense per new task, starting at 0; their status is `todo`.
 */
@Injectable({ providedIn: 'root' })
export class ImportTasksUseCase {
  private readonly ids = inject(IdGenerator);
  private readonly clock = inject(Clock);

  execute(input: ImportTasksInput): ImportTasksOutput {
    const now = this.clock.nowIso();
    const measurement = input.measurement ?? DEFAULT_MEASUREMENT;
    const tasks = [...input.tasks];
    const subtasks = [...input.subtasks];
    let subtaskCount = 0;

    for (const imported of input.imported) {
      const task = createTask(this.ids.next(), input.projectId, imported.status, imported, measurement);
      tasks.push(task);

      imported.subtasks.forEach((draft, position) => {
        subtasks.push(
          createSubtask(
            this.ids.next(),
            input.projectId,
            task.id,
            position,
            { ...draft, startDate: null, endDate: null },
            now,
            measurement,
          ),
        );
        subtaskCount++;
      });
    }

    return {
      tasks,
      subtasks,
      taskCount: input.imported.length,
      subtaskCount,
    };
  }
}
