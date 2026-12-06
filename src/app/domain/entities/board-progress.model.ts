import { Subtask } from './subtask.model';
import { effectiveTask } from './task-progress.model';
import { TASK_STATUSES, Task, TaskStatus } from './task.model';

/**
 * Daily progress summary shown in the board hero.
 *
 * Progress is measured in points rather than in task count, so heavy tasks
 * move the needle more than small ones and the figure has a finer resolution.
 */
export interface BoardProgress {
  readonly total: number;
  readonly done: number;
  readonly percent: number;
  readonly totalPoints: number;
  readonly donePoints: number;
  readonly counts: Readonly<Record<TaskStatus, number>>;
  readonly points: Readonly<Record<TaskStatus, number>>;
}

export function summarizeProgress(tasks: readonly Task[]): BoardProgress {
  const counts = Object.fromEntries(
    TASK_STATUSES.map((status) => [status, 0]),
  ) as Record<TaskStatus, number>;

  const points = Object.fromEntries(
    TASK_STATUSES.map((status) => [status, 0]),
  ) as Record<TaskStatus, number>;

  for (const task of tasks) {
    counts[task.status] += 1;
    points[task.status] += task.points;
  }

  const total = tasks.length;
  const done = counts['done'];
  const totalPoints = TASK_STATUSES.reduce((sum, status) => sum + points[status], 0);
  const donePoints = points['done'];

  return {
    total,
    done,
    percent: totalPoints === 0 ? 0 : Math.round((donePoints / totalPoints) * 100),
    totalPoints,
    donePoints,
    counts,
    points,
  };
}

/**
 * Like `summarizeProgress`, but points come from the effective points of each
 * task: tasks with positive-point subtasks are measured by subtask progress,
 * the rest by column status. Task counts and per-column points stay
 * column-based.
 */
export function summarizeWorkspaceProgress(
  tasks: readonly Task[],
  subtasksByTask: ReadonlyMap<string, readonly Subtask[]>,
): BoardProgress {
  const counts = Object.fromEntries(
    TASK_STATUSES.map((status) => [status, 0]),
  ) as Record<TaskStatus, number>;

  const points = Object.fromEntries(
    TASK_STATUSES.map((status) => [status, 0]),
  ) as Record<TaskStatus, number>;

  let donePoints = 0;
  let totalPoints = 0;

  for (const task of tasks) {
    counts[task.status] += 1;
    points[task.status] += task.points;

    const effective = effectiveTask(task, subtasksByTask.get(task.id) ?? []);
    donePoints += effective.donePoints;
    totalPoints += effective.totalPoints;
  }

  const total = tasks.length;
  const done = counts['done'];

  return {
    total,
    done,
    percent: totalPoints === 0 ? 0 : Math.round((donePoints / totalPoints) * 100),
    totalPoints,
    donePoints,
    counts,
    points,
  };
}
