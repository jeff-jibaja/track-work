import { inject, Injectable } from '@angular/core';
import {
  createSubtask,
  isValidSubtaskDraft,
  Subtask,
  SubtaskDraft,
} from '../../domain/entities/subtask.model';
import { Clock } from '../../domain/ports/clock.port';
import { IdGenerator } from '../../domain/ports/id-generator.port';
import { DEFAULT_MEASUREMENT, Measurement } from '../../domain/entities/project.model';

export interface AddSubtaskResult {
  readonly subtasks: readonly Subtask[];
  readonly subtask: Subtask;
}

/** Adds a subtask at the end of the priority list of its task. */
@Injectable({ providedIn: 'root' })
export class AddSubtaskUseCase {
  private readonly ids = inject(IdGenerator);
  private readonly clock = inject(Clock);

  execute(
    subtasks: readonly Subtask[],
    projectId: string,
    taskId: string,
    draft: SubtaskDraft,
    measurement: Measurement = DEFAULT_MEASUREMENT,
  ): AddSubtaskResult | null {
    if (!isValidSubtaskDraft(draft)) {
      return null;
    }

    const position =
      subtasks
        .filter((subtask) => subtask.taskId === taskId)
        .reduce((max, subtask) => Math.max(max, subtask.position), -1) + 1;

    const subtask = createSubtask(
      this.ids.next(),
      projectId,
      taskId,
      position,
      draft,
      this.clock.nowIso(),
      measurement,
    );

    return { subtasks: [...subtasks, subtask], subtask };
  }
}
