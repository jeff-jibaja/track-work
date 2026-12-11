/**
 * Domain entity: one result entry of a task.
 *
 * A result is an append-only note of what was actually done on a task — what
 * changed, what was touched, what is left — so the task keeps its own work log
 * instead of relying on the user's memory. Entries are never edited in place;
 * a correction is a new entry.
 *
 * The domain layer is framework agnostic: no Angular, no browser, no storage.
 */

/** Longest body accepted; longer pastes are clamped instead of rejected. */
export const MAX_TASK_RESULT_LENGTH = 2000;

export interface TaskResult {
  readonly id: string;
  /** Project that owns the task, denormalised so the entry can be scoped. */
  readonly projectId: string;
  readonly taskId: string;
  readonly body: string;
  /** Full ISO timestamp of when the result was logged. */
  readonly createdAt: string;
}

/** Editable part of a result, as typed by the user or an agent. */
export interface TaskResultDraft {
  readonly body: string;
}

/**
 * Normalises a typed body: unifies line endings, trims the outer whitespace
 * and clamps the length. Returns an empty string when there is nothing to log.
 */
export function normalizeTaskResultBody(value: string): string {
  return value.replace(/\r\n?/g, '\n').trim().slice(0, MAX_TASK_RESULT_LENGTH);
}

export function isBlankTaskResult(draft: TaskResultDraft): boolean {
  return normalizeTaskResultBody(draft.body).length === 0;
}

/** Newest first, so the most recent result is the first thing shown. */
export function sortTaskResults(results: readonly TaskResult[]): TaskResult[] {
  return [...results].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id),
  );
}
