/**
 * Domain entity: a subtask breaks a task into smaller, schedulable pieces.
 *
 * A subtask owns its estimate and dates, can carry its own files, and can also
 * reference files that already live in the project notes. Categories are kept as
 * identifiers; colours belong to the presentation layer.
 */

import { isIsoDate, isValidDateRange } from './project.model';
import { DEFAULT_MEASUREMENT, Measurement } from './project.model';
import { normalizeEstimate } from './estimate.model';

export const SUBTASK_CATEGORIES = [
  'analysis',
  'development',
  'qa',
  'implementation',
  'design',
  'ops',
] as const;

export type SubtaskCategory = (typeof SUBTASK_CATEGORIES)[number];

export interface SubtaskCategoryDefinition {
  readonly id: SubtaskCategory;
  readonly label: string;
  readonly color: string;
}

export const SUBTASK_CATEGORY_DEFINITIONS: readonly SubtaskCategoryDefinition[] = [
  { id: 'analysis', label: 'Analysis', color: '#3b82f6' },
  { id: 'development', label: 'Development', color: '#0f9d58' },
  { id: 'qa', label: 'QA', color: '#f59e0b' },
  { id: 'implementation', label: 'Implementation', color: '#8b5cf6' },
  { id: 'design', label: 'Design', color: '#ec4899' },
  { id: 'ops', label: 'Ops', color: '#64748b' },
];

export const DEFAULT_SUBTASK_CATEGORY: SubtaskCategory = 'development';

export const SUBTASK_STATUSES = ['todo', 'in-progress', 'blocked', 'done'] as const;

export type SubtaskStatus = (typeof SUBTASK_STATUSES)[number];

export interface SubtaskStatusDefinition {
  readonly id: SubtaskStatus;
  readonly label: string;
}

export const SUBTASK_STATUS_DEFINITIONS: readonly SubtaskStatusDefinition[] = [
  { id: 'todo', label: 'To do' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'done', label: 'Done' },
];

export const DEFAULT_SUBTASK_STATUS: SubtaskStatus = 'todo';

export function isSubtaskStatus(value: unknown): value is SubtaskStatus {
  return typeof value === 'string' && (SUBTASK_STATUSES as readonly string[]).includes(value);
}

export function subtaskStatusLabel(status: SubtaskStatus): string {
  return (
    SUBTASK_STATUS_DEFINITIONS.find((definition) => definition.id === status)?.label ?? status
  );
}

export interface SubtaskAttachment {
  readonly id: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly size: number;
}

export interface Subtask {
  readonly id: string;
  /** Project of the parent task. Kept here so the timeline can be filtered. */
  readonly projectId: string;
  readonly taskId: string;
  readonly title: string;
  /**
   * Stored effort estimate. HU-021: the field is NOT renamed; its unit is the
   * owning project's `measurement` (points, or hours in 0.5 steps).
   */
  readonly points: number;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly category: SubtaskCategory;
  readonly status: SubtaskStatus;
  /** Zero based priority inside the task; lower comes first. */
  readonly position: number;
  readonly attachments: readonly SubtaskAttachment[];
  /** Project note ids used as references instead of duplicating a file. */
  readonly linkedNoteIds: readonly string[];
  readonly createdAt: string;
}

/** Editable part of a subtask, as provided by the user. */
export interface SubtaskDraft {
  readonly title: string;
  readonly points: number;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly category: SubtaskCategory;
}

/** Proposal returned by an AI model, before the user accepts it. */
export interface SubtaskSuggestion {
  readonly title: string;
  readonly points: number;
  readonly category: SubtaskCategory;
  readonly startDate: string | null;
  readonly endDate: string | null;
}

export function isSubtaskCategory(value: unknown): value is SubtaskCategory {
  return typeof value === 'string' && (SUBTASK_CATEGORIES as readonly string[]).includes(value);
}

export function subtaskCategoryColor(category: SubtaskCategory): string {
  return (
    SUBTASK_CATEGORY_DEFINITIONS.find((definition) => definition.id === category)?.color ??
    '#64748b'
  );
}

export function subtaskCategoryLabel(category: SubtaskCategory): string {
  return (
    SUBTASK_CATEGORY_DEFINITIONS.find((definition) => definition.id === category)?.label ??
    'Other'
  );
}

/** Key used to store the binary of a subtask file in the attachment repository. */
export function subtaskAttachmentKey(subtaskId: string, attachmentId: string): string {
  return `subtask:${subtaskId}:${attachmentId}`;
}

/** Sorts a task's subtasks by priority. Never mutates the input. */
export function sortSubtasks(subtasks: readonly Subtask[]): readonly Subtask[] {
  return [...subtasks].sort((a, b) => a.position - b.position);
}

export function createSubtask(
  id: string,
  projectId: string,
  taskId: string,
  position: number,
  draft: SubtaskDraft,
  createdAt: string,
  measurement: Measurement = DEFAULT_MEASUREMENT,
): Subtask {
  return {
    id,
    projectId,
    taskId,
    position,
    createdAt,
    title: draft.title.trim(),
    points: normalizeEstimate(draft.points, measurement),
    startDate: isIsoDate(draft.startDate) ? draft.startDate : null,
    endDate: isIsoDate(draft.endDate) ? draft.endDate : null,
    category: isSubtaskCategory(draft.category) ? draft.category : DEFAULT_SUBTASK_CATEGORY,
    status: DEFAULT_SUBTASK_STATUS,
    attachments: [],
    linkedNoteIds: [],
  };
}

export function applySubtaskDraft(
  subtask: Subtask,
  draft: SubtaskDraft,
  measurement: Measurement = DEFAULT_MEASUREMENT,
): Subtask {
  return {
    ...subtask,
    title: draft.title.trim(),
    points: normalizeEstimate(draft.points, measurement),
    startDate: isIsoDate(draft.startDate) ? draft.startDate : null,
    endDate: isIsoDate(draft.endDate) ? draft.endDate : null,
    category: isSubtaskCategory(draft.category) ? draft.category : DEFAULT_SUBTASK_CATEGORY,
  };
}

export function isValidSubtaskDraft(draft: SubtaskDraft): boolean {
  return (
    draft.title.trim().length > 0 &&
    isValidDateRange(draft.startDate ?? '', draft.endDate)
  );
}
