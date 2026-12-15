/**
 * Domain entity: an entry of the project timeline.
 *
 * The log is append only. Each entry is a small, human readable record of what
 * changed, produced from the difference between two snapshots, so the history
 * never needs the full data to stay meaningful.
 */

export const ACTIVITY_TYPES = [
  'project.created',
  'project.updated',
  'project.deleted',
  'task.created',
  'task.updated',
  'task.moved',
  'task.deleted',
  'task.imported',
  'subtask.created',
  'subtask.updated',
  'subtask.moved',
  'subtask.completed',
  'subtask.deleted',
  'note.created',
  'note.updated',
  'note.deleted',
  'alert.created',
  'alert.updated',
  'alert.deleted',
  'task.agent-run',
  'subtask.agent-run',
] as const;

/** Hard cap for the local timeline, so storage never grows without bound. */
export const MAX_ACTIVITY_ENTRIES = 300;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export interface ActivityDetail {
  readonly label: string;
  /** Previous value; empty when the value did not exist. */
  readonly from: string;
  /** New value; empty when the value was removed. */
  readonly to: string;
}

export interface ActivityEntry {
  readonly id: string;
  readonly projectId: string;
  readonly type: ActivityType;
  readonly at: string;
  /** Task, project or note the entry refers to. */
  readonly subject: string;
  readonly details: readonly ActivityDetail[];
}

export function isActivityType(value: unknown): value is ActivityType {
  return typeof value === 'string' && (ACTIVITY_TYPES as readonly string[]).includes(value);
}
