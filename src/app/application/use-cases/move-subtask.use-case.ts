import { Injectable } from '@angular/core';
import { sortSubtasks, Subtask } from '../../domain/entities/subtask.model';

/**
 * Moves a subtask to another position inside its task.
 * Positions are normalised afterwards (0, 1, 2...) so they stay dense.
 */
@Injectable({ providedIn: 'root' })
export class MoveSubtaskUseCase {
  execute(
    subtasks: readonly Subtask[],
    subtaskId: string,
    targetIndex: number,
  ): readonly Subtask[] {
    const subtask = subtasks.find((candidate) => candidate.id === subtaskId);
    if (!subtask) {
      return subtasks;
    }

    const siblings = sortSubtasks(subtasks.filter((item) => item.taskId === subtask.taskId));
    const currentIndex = siblings.findIndex((item) => item.id === subtaskId);
    const index = Math.max(0, Math.min(targetIndex, siblings.length - 1));

    if (currentIndex === index) {
      return subtasks;
    }

    const reordered = [...siblings];
    reordered.splice(currentIndex, 1);
    reordered.splice(index, 0, subtask);

    const positions = new Map(reordered.map((item, position) => [item.id, position]));

    return subtasks.map((item) =>
      item.taskId === subtask.taskId
        ? { ...item, position: positions.get(item.id) ?? item.position }
        : item,
    );
  }
}
