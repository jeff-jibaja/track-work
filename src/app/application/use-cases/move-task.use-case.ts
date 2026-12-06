import { Injectable } from '@angular/core';
import { Task, TaskStatus, moveToStatus } from '../../domain/entities/task.model';

/**
 * Moves a task to another column and/or position inside its project.
 * `index` is the zero based position inside the destination column, ignoring the
 * dragged task itself. Out of range indexes append the task at the end.
 */
@Injectable({ providedIn: 'root' })
export class MoveTaskUseCase {
  execute(
    tasks: readonly Task[],
    projectId: string,
    taskId: string,
    status: TaskStatus,
    index: number,
  ): readonly Task[] {
    const task = tasks.find((candidate) => candidate.id === taskId);
    if (!task) {
      return tasks;
    }

    const siblings = tasks.filter(
      (candidate) =>
        candidate.projectId === projectId &&
        candidate.status === status &&
        candidate.id !== taskId,
    );
    const targetIndex = Math.max(0, Math.min(index, siblings.length));

    const currentIndex = tasks
      .filter((candidate) => candidate.projectId === projectId && candidate.status === status)
      .findIndex((candidate) => candidate.id === taskId);

    if (task.status === status && currentIndex === targetIndex) {
      return tasks;
    }

    const moved = moveToStatus(task, status);
    const others = tasks.filter((candidate) => candidate.id !== taskId);
    const anchor = siblings[targetIndex];

    if (!anchor) {
      return [...others, moved];
    }

    const insertAt = others.indexOf(anchor);
    return [...others.slice(0, insertAt), moved, ...others.slice(insertAt)];
  }
}
