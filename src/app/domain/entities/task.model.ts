/**
 * Domain entity: a task of the workspace board.
 *
 * The domain layer is framework agnostic: it only describes business rules and
 * never imports Angular, the browser or any persistence detail.
 */

import {
  DEFAULT_MEASUREMENT,
  Measurement,
} from './project.model';
import { normalizeEstimate } from './estimate.model';

export const TASK_STATUSES = ['todo', 'progress', 'done'] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Point values offered when weighting a task. */
export const POINT_OPTIONS = [1, 2, 3, 5, 8, 13] as const;

/** Points assigned to a new task when the user does not pick a value. */
export const DEFAULT_TASK_POINTS = 3;

const MAX_TASK_POINTS = 100;

export interface Task {
  readonly id: string;
  /** Project that owns the task. */
  readonly projectId: string;
  readonly title: string;
  readonly note: string;
  readonly status: TaskStatus;
  /**
   * Stored effort estimate. HU-021: the field is NOT renamed; its unit is the
   * owning project's `measurement` (points, or hours in 0.5 steps).
   */
  readonly points: number;
}

/** Editable part of a task, as provided by the user. */
export interface TaskDraft {
  readonly title: string;
  readonly note: string;
  readonly points: number;
}

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value);
}

/** Clamps any incoming value to a usable, whole amount of points. */
export function normalizePoints(value: unknown, fallback = DEFAULT_TASK_POINTS): number {
  const points = typeof value === 'number' ? value : Number(value);

  if (!Number.isFinite(points) || points < 1) {
    return fallback;
  }

  return Math.min(MAX_TASK_POINTS, Math.round(points));
}

/** Formats a number of points as `1 pt` / `3 pts`. */
export function formatPoints(points: number): string {
  return points === 1 ? '1 pt' : `${points} pts`;
}

/** Builds a valid task, normalising user input in the project's unit. */
export function createTask(
  id: string,
  projectId: string,
  status: TaskStatus,
  draft: TaskDraft,
  measurement: Measurement = DEFAULT_MEASUREMENT,
): Task {
  return {
    id,
    projectId,
    status,
    title: draft.title.trim(),
    note: draft.note.trim(),
    points: normalizeEstimate(draft.points, measurement),
  };
}

/** Returns a copy of the task with its editable fields replaced. */
export function applyDraft(
  task: Task,
  draft: TaskDraft,
  measurement: Measurement = DEFAULT_MEASUREMENT,
): Task {
  return {
    ...task,
    title: draft.title.trim(),
    note: draft.note.trim(),
    points: normalizeEstimate(draft.points, measurement),
  };
}

/** Returns a copy of the task placed in another column. */
export function moveToStatus(task: Task, status: TaskStatus): Task {
  return task.status === status ? task : { ...task, status };
}
