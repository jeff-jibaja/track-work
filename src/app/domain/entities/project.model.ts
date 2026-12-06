/**
 * Domain entity: a project groups tasks, notes and a change history.
 * Dates are stored as `YYYY-MM-DD`; `createdAt` is a full ISO timestamp.
 */

export const DEFAULT_PROJECT_ID = 'default';

/** HU-021: how the project measures effort. Exclusive per project. */
export const MEASUREMENTS = ['points', 'hours'] as const;

export type Measurement = (typeof MEASUREMENTS)[number];

export const DEFAULT_MEASUREMENT: Measurement = 'points';

export interface Project {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly startDate: string;
  readonly endDate: string | null;
  /** Parent project id, or `null` for a root project. */
  readonly parentId: string | null;
  /** HU-021 measurement mode; existing projects read as `points`. */
  readonly measurement: Measurement;
  readonly createdAt: string;
}

export interface ProjectDraft {
  readonly title: string;
  readonly description: string;
  readonly startDate: string;
  readonly endDate: string | null;
  /** Set when the draft creates a subproject; validated against the parent. */
  readonly parentId?: string | null;
  /** HU-021: absent or invalid values keep the project in points. */
  readonly measurement?: Measurement;
}

/** Type guard for persisted measurement values. */
export function isValidMeasurement(value: unknown): value is Measurement {
  return typeof value === 'string' && (MEASUREMENTS as readonly string[]).includes(value);
}

/** Short unit label of the project's measurement: `pts` or `h`. */
export function projectUnit(project: Project): 'pts' | 'h' {
  return project.measurement === 'hours' ? 'h' : 'pts';
}

/** Normalises an unknown value into a usable measurement. */
export function toMeasurement(value: unknown): Measurement {
  return isValidMeasurement(value) ? value : DEFAULT_MEASUREMENT;
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** An empty start date means "not scheduled"; an empty end date means "open". */
export function isValidDateRange(startDate: string, endDate: string | null): boolean {
  if (startDate && !isIsoDate(startDate)) {
    return false;
  }

  if (!endDate) {
    return true;
  }

  return isIsoDate(endDate) && (!startDate || endDate >= startDate);
}

/**
 * A subproject is a timebox: both dates are required, end >= start, and the
 * whole window must fit inside the parent's window.
 */
export function isValidSubprojectWindow(parent: Project, draft: ProjectDraft): boolean {
  if (!isIsoDate(draft.startDate) || !draft.endDate || !isIsoDate(draft.endDate)) {
    return false;
  }

  if (draft.endDate < draft.startDate) {
    return false;
  }

  if (draft.startDate < parent.startDate) {
    return false;
  }

  return !parent.endDate || draft.endDate <= parent.endDate;
}

export function createProject(
  id: string,
  draft: ProjectDraft,
  createdAt: string,
  parentId: string | null = draft.parentId ?? null,
): Project {
  return {
    id,
    title: draft.title.trim(),
    description: draft.description.trim(),
    startDate: draft.startDate,
    endDate: draft.endDate || null,
    parentId,
    measurement: toMeasurement(draft.measurement),
    createdAt,
  };
}

export function applyProjectDraft(project: Project, draft: ProjectDraft): Project {
  return {
    ...project,
    title: draft.title.trim(),
    description: draft.description.trim(),
    startDate: draft.startDate,
    endDate: draft.endDate || null,
    parentId: draft.parentId !== undefined ? draft.parentId : project.parentId,
    // HU-021: switching the unit never converts stored numbers, only labels.
    measurement: draft.measurement !== undefined ? toMeasurement(draft.measurement) : project.measurement,
  };
}
