import { Injectable } from '@angular/core';
import { Subtask, SubtaskStatus } from '../../domain/entities/subtask.model';

/** Sets the status of one subtask explicitly. No cycling: it is a direct set. */
@Injectable({ providedIn: 'root' })
export class SetSubtaskStatusUseCase {
  execute(
    subtasks: readonly Subtask[],
    subtaskId: string,
    status: SubtaskStatus,
  ): readonly Subtask[] {
    const target = subtasks.find((subtask) => subtask.id === subtaskId);
    if (!target || target.status === status) {
      return subtasks;
    }

    return subtasks.map((subtask) =>
      subtask.id === subtaskId ? { ...subtask, status } : subtask,
    );
  }
}
