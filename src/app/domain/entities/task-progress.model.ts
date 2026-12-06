/**
 * Domain helper: the effective effort of a task once its subtasks are known.
 *
 * When a task has subtasks whose points add up to something positive, the task
 * counts by subtask progress instead of its column status. Otherwise the plain
 * column rule applies: a done task counts its full points, anything else
 * counts none.
 */

import { Subtask } from './subtask.model';
import { Task } from './task.model';

export interface EffectiveTaskPoints {
  readonly donePoints: number;
  readonly totalPoints: number;
}

export function effectiveTask(
  task: Task,
  subtasks: readonly Subtask[],
): EffectiveTaskPoints {
  const totalPoints = subtasks.reduce((sum, subtask) => sum + subtask.points, 0);

  if (totalPoints > 0) {
    const donePoints = subtasks.reduce(
      (sum, subtask) => (subtask.status === 'done' ? sum + subtask.points : sum),
      0,
    );
    return { donePoints, totalPoints };
  }

  return {
    donePoints: task.status === 'done' ? task.points : 0,
    totalPoints: task.points,
  };
}
