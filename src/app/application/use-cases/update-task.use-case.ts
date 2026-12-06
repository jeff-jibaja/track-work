import { Injectable } from '@angular/core';
import { Task, TaskDraft, applyDraft } from '../../domain/entities/task.model';
import { DEFAULT_MEASUREMENT, Measurement } from '../../domain/entities/project.model';

/** Renames a task and/or changes its note. A blank title is rejected. */
@Injectable({ providedIn: 'root' })
export class UpdateTaskUseCase {
  execute(
    tasks: readonly Task[],
    taskId: string,
    draft: TaskDraft,
    measurement: Measurement = DEFAULT_MEASUREMENT,
  ): readonly Task[] {
    if (!draft.title.trim()) {
      return tasks;
    }
    return tasks.map((task) => (task.id === taskId ? applyDraft(task, draft, measurement) : task));
  }
}
