/**
 * HU-021: estimation rules per measurement unit.
 *
 * Points follow the existing Fibonacci-style options (see `normalizePoints`).
 * Hours are a free numeric field in 0.5 steps, clamped to [0.5, 500]. The
 * stored estimate field on tasks/subtasks stays `points`: the unit lives in
 * the project and only the labels and validation change.
 */

import { Measurement } from './project.model';
import { formatPoints, normalizePoints } from './task.model';

/** Allowed step of the hours estimate. */
export const HOURS_STEP = 0.5;

/** Hours bounds. */
export const MIN_HOURS = 0.5;
export const MAX_HOURS = 500;

/** Hours assigned to a new task when the user does not pick a value. */
export const DEFAULT_TASK_HOURS = 3;

/**
 * Clamps any incoming value to a usable amount of hours: a multiple of 0.5
 * inside [0.5, 500]. Invalid input falls back to `fallback`.
 */
export function normalizeHours(value: unknown, fallback = DEFAULT_TASK_HOURS): number {
  // Only numbers and numeric strings are estimates; anything else falls back.
  const hours =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value)
        : Number.NaN;

  if (!Number.isFinite(hours)) {
    return fallback;
  }

  const stepped = Math.round(hours / HOURS_STEP) * HOURS_STEP;
  return Math.min(MAX_HOURS, Math.max(MIN_HOURS, stepped));
}

/** Normalises an estimate according to the project's measurement. */
export function normalizeEstimate(value: unknown, measurement: Measurement): number {
  return measurement === 'hours' ? normalizeHours(value) : normalizePoints(value);
}

/** Formats an estimate in the unit of the project: `3 pts` / `2.5 h`. */
export function formatEstimate(value: number, measurement: Measurement): string {
  return measurement === 'hours' ? `${value} h` : formatPoints(value);
}
