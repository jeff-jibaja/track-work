import { inject, Injectable } from '@angular/core';
import {
  createTask,
  Task,
  TaskDraft,
  TaskStatus,
} from '../../domain/entities/task.model';
import { DEFAULT_MEASUREMENT, Measurement } from '../../domain/entities/project.model';
import { IdGenerator } from '../../domain/ports/id-generator.port';

/** Adds a task to the end of the given column. A blank title is rejected. */
@Injectable({ providedIn: 'root' })
export class AddTaskUseCase {
  private readonly ids = inject(IdGenerator);

  execute(
    tasks: readonly Task[],
    projectId: string,
    status: TaskStatus,
    draft: TaskDraft,
    measurement: Measurement = DEFAULT_MEASUREMENT,
  ): readonly Task[] {
    if (!draft.title.trim()) {
      return tasks;
    }
    return [...tasks, createTask(this.ids.next(), projectId, status, draft, measurement)];
  }
}
