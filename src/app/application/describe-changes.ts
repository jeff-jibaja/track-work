import diff from 'microdiff';
import { ActivityDetail } from '../domain/entities/activity.model';
import { BOARD_COLUMNS } from '../domain/entities/board-column.model';
import { NOTE_KIND_LABELS, ProjectNote } from '../domain/entities/project-note.model';
import { ProjectAlert, remindDaysLabel } from '../domain/entities/project-alert.model';
import { Project } from '../domain/entities/project.model';
import {
  Subtask,
  SubtaskCategory,
  subtaskCategoryLabel,
  SubtaskStatus,
  subtaskStatusLabel,
} from '../domain/entities/subtask.model';
import { formatPoints, Task, TaskStatus } from '../domain/entities/task.model';
import { formatIsoDate } from './format/format-date';
import { DeleteProjectImpact } from './use-cases/delete-project.use-case';

/** Short unit label used across the activity details: `pts` or `h` (HU-021). */
export type EstimateUnit = 'pts' | 'h';

/** Long unit word for labels: `Points` or `Hours`. */
export function estimateUnitWord(unit: EstimateUnit): string {
  return unit === 'h' ? 'Hours' : 'Points';
}

/** Long word of a measurement value, for the project's Measurement detail. */
function measurementLabel(value: unknown): string {
  return value === 'hours' ? 'Hours' : 'Points';
}

interface FieldDefinition {
  readonly label: string;
  readonly format?: (value: unknown) => string;
}

type FieldDefinitions = Readonly<Record<string, FieldDefinition>>;

/**
 * Snapshots are domain entities without an index signature, while `microdiff`
 * walks plain records. Spreading into a fresh object keeps the public API typed
 * with entities and confines the structural cast to this single place.
 */
function toSnapshot(value: object): Record<string, unknown> {
  return { ...value } as Record<string, unknown>;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }

  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }

  if (Array.isArray(value)) {
    return value.map((item) => formatValue(item)).join(', ');
  }

  if (typeof value === 'object') {
    return JSON.stringify(value);
  }

  return String(value);
}

function formatDate(value: unknown): string {
  return formatIsoDate(value) || 'No date';
}

function formatPointsValue(value: unknown): string {
  return formatPoints(Number(value));
}

/** Formats an estimate in the project's unit: `3 pts` / `2.5 h` (HU-021). */
function formatEstimateValue(value: unknown, unit: EstimateUnit): string {
  return unit === 'h' ? `${Number(value)} h` : formatPoints(Number(value));
}

/** Estimate field definition (`Points` / `Hours`) for the given unit. */
function estimateField(unit: EstimateUnit): FieldDefinition {
  return {
    label: estimateUnitWord(unit),
    format: (value) => formatEstimateValue(value, unit),
  };
}

/**
 * Turns two snapshots into labelled, human readable details for the timeline.
 *
 * Only the fields present in `fields` are reported, so technical keys such as
 * ids never leak into the UI. `microdiff` gives `oldValue`/`value` per key,
 * which is exactly what the activity log needs.
 */
export function describeChanges(
  before: object,
  after: object,
  fields: FieldDefinitions,
): readonly ActivityDetail[] {
  const details: ActivityDetail[] = [];

  for (const difference of diff(toSnapshot(before), toSnapshot(after))) {
    const key = difference.path[0];
    if (typeof key !== 'string') {
      continue;
    }

    const field = fields[key];
    if (!field) {
      continue;
    }

    const format = field.format ?? formatValue;

    details.push({
      label: field.label,
      from: difference.type === 'CREATE' ? '' : format(difference.oldValue),
      to: difference.type === 'REMOVE' ? '' : format(difference.value),
    });
  }

  return details;
}

export function taskStatusLabel(status: TaskStatus): string {
  return BOARD_COLUMNS.find((column) => column.id === status)?.label ?? status;
}

const TASK_FIELDS: FieldDefinitions = {
  title: { label: 'Title' },
  note: { label: 'Note' },
  points: { label: 'Points', format: formatPointsValue },
  status: { label: 'Status', format: (value) => taskStatusLabel(value as TaskStatus) },
};

const PROJECT_FIELDS: FieldDefinitions = {
  title: { label: 'Title' },
  description: { label: 'Description' },
  startDate: { label: 'Start date', format: formatDate },
  endDate: { label: 'End date', format: formatDate },
  measurement: { label: 'Measurement', format: measurementLabel },
};

const SUBTASK_FIELDS: FieldDefinitions = {
  title: { label: 'Title' },
  points: { label: 'Points', format: formatPointsValue },
  startDate: { label: 'Start date', format: formatDate },
  endDate: { label: 'End date', format: formatDate },
  category: {
    label: 'Category',
    format: (value) => subtaskCategoryLabel(value as SubtaskCategory),
  },
  status: {
    label: 'Status',
    format: (value) => subtaskStatusLabel(value as SubtaskStatus),
  },
};

export function describeTaskCreated(task: Task, unit: EstimateUnit = 'pts'): readonly ActivityDetail[] {
  return describeChanges({}, task, {
    points: estimateField(unit),
    status: TASK_FIELDS['status'],
  });
}

export function describeTaskUpdated(
  before: Task,
  after: Task,
  unit: EstimateUnit = 'pts',
): readonly ActivityDetail[] {
  return describeChanges(before, after, {
    ...TASK_FIELDS,
    points: estimateField(unit),
  });
}

export function describeTaskDeleted(task: Task, unit: EstimateUnit = 'pts'): readonly ActivityDetail[] {
  return describeChanges(
    task,
    {},
    {
      points: estimateField(unit),
      status: TASK_FIELDS['status'],
    },
  );
}

export function describeTaskMoved(
  before: Task,
  after: Task,
  index: number,
): readonly ActivityDetail[] {
  if (before.status !== after.status) {
    return [
      {
        label: 'Status',
        from: taskStatusLabel(before.status),
        to: taskStatusLabel(after.status),
      },
    ];
  }

  return [{ label: 'Priority', from: '', to: `Position ${index + 1}` }];
}

export function describeProjectCreated(
  project: Project,
  projects?: readonly Project[],
): readonly ActivityDetail[] {
  const details = describeChanges({}, project, {
    description: PROJECT_FIELDS['description'],
    startDate: PROJECT_FIELDS['startDate'],
    endDate: PROJECT_FIELDS['endDate'],
  });

  if (!project.parentId) {
    return details;
  }

  const parent = projects?.find((candidate) => candidate.id === project.parentId);
  return [...details, { label: 'Parent', from: '', to: parent?.title ?? 'Unknown project' }];
}

export function describeProjectUpdated(
  before: Project,
  after: Project,
  projects?: readonly Project[],
): readonly ActivityDetail[] {
  const details = [...describeChanges(before, after, PROJECT_FIELDS)];
  if (before.parentId !== after.parentId) {
    const titleOf = (projectId: string | null): string => {
      if (!projectId) {
        return '';
      }
      return projects?.find((project) => project.id === projectId)?.title ?? 'Unknown project';
    };
    details.push({
      label: 'Parent',
      from: titleOf(before.parentId),
      to: titleOf(after.parentId),
    });
  }
  return details;
}

/** Cascade summary written to the surviving ancestor when a project is deleted. */
export function describeProjectDeleted(impact: DeleteProjectImpact): readonly ActivityDetail[] {
  return [
    { label: 'Subprojects', from: '', to: String(impact.subprojects) },
    { label: 'Tasks', from: '', to: String(impact.tasks) },
    { label: 'Subtasks', from: '', to: String(impact.subtasks) },
    { label: 'Notes', from: '', to: String(impact.notes) },
  ];
}

export function describeSubtaskCreated(
  subtask: Subtask,
  unit: EstimateUnit = 'pts',
): readonly ActivityDetail[] {
  return describeChanges({}, subtask, {
    points: estimateField(unit),
    category: SUBTASK_FIELDS['category'],
    startDate: SUBTASK_FIELDS['startDate'],
    endDate: SUBTASK_FIELDS['endDate'],
  });
}

export function describeSubtaskUpdated(
  before: Subtask,
  after: Subtask,
  unit: EstimateUnit = 'pts',
): readonly ActivityDetail[] {
  return describeChanges(before, after, {
    ...SUBTASK_FIELDS,
    points: estimateField(unit),
  });
}

export function describeSubtaskDeleted(
  subtask: Subtask,
  unit: EstimateUnit = 'pts',
): readonly ActivityDetail[] {
  return describeChanges(
    subtask,
    {},
    {
      points: estimateField(unit),
      category: SUBTASK_FIELDS['category'],
    },
  );
}

export function describeSubtaskMoved(before: Subtask, after: Subtask): readonly ActivityDetail[] {
  return [{ label: 'Priority', from: `#${before.position + 1}`, to: `#${after.position + 1}` }];
}

export function describeSubtaskCompleted(
  before: Subtask,
  after: Subtask,
): readonly ActivityDetail[] {
  return describeChanges(before, after, { status: SUBTASK_FIELDS['status'] });
}

export function describeNoteCreated(note: ProjectNote): readonly ActivityDetail[] {
  return [{ label: 'Type', from: '', to: NOTE_KIND_LABELS[note.kind] }];
}

export function describeNoteDeleted(note: ProjectNote): readonly ActivityDetail[] {
  return [{ label: 'Type', from: NOTE_KIND_LABELS[note.kind], to: '' }];
}

export function describeNoteUpdated(
  before: ProjectNote,
  after: ProjectNote,
  attachmentReplaced = false,
): readonly ActivityDetail[] {
  const details = [...describeChanges(before, after, { title: { label: 'Title' } })];

  if (before.body !== after.body) {
    const secret = before.kind === 'secret';
    details.push({
      label: secret ? 'Secret value' : 'Markdown',
      from: secret ? '••••' : 'Previous content',
      to: secret ? '••••' : 'Updated content',
    });
  }

  const attachmentChanged =
    attachmentReplaced ||
    before.attachment?.fileName !== after.attachment?.fileName ||
    before.attachment?.size !== after.attachment?.size ||
    before.attachment?.mimeType !== after.attachment?.mimeType;
  if (attachmentChanged) {
    const beforeName = before.attachment?.fileName ?? 'No file';
    const afterName = after.attachment?.fileName ?? 'No file';
    details.push({
      label: 'Attachment',
      from: beforeName,
      to: attachmentReplaced && beforeName === afterName ? `${afterName} (replaced)` : afterName,
    });
  }

  return details;
}

const ALERT_FIELDS: FieldDefinitions = {
  title: { label: 'Title' },
  note: { label: 'Note' },
  startDate: { label: 'Start date', format: formatDate },
  endDate: { label: 'End date', format: formatDate },
  remindDaysBefore: {
    label: 'Remind',
    format: (value) => remindDaysLabel(Number(value)),
  },
};

export function describeAlertCreated(alert: ProjectAlert): readonly ActivityDetail[] {
  return describeChanges({}, alert, {
    endDate: { label: 'End date', format: formatDate },
    remindDaysBefore: { label: 'Remind', format: (value) => remindDaysLabel(Number(value)) },
  });
}

export function describeAlertUpdated(
  before: ProjectAlert,
  after: ProjectAlert,
): readonly ActivityDetail[] {
  const details: ActivityDetail[] = [...describeChanges(before, after, ALERT_FIELDS)];

  // Mute and snooze are actions, not data: they read better as one line.
  if (before.muted !== after.muted) {
    details.push({
      label: 'Muted',
      from: before.muted ? 'Yes' : 'No',
      to: after.muted ? 'Yes' : 'No',
    });
  }
  if (before.snoozedUntil !== after.snoozedUntil && after.snoozedUntil !== null) {
    details.push({ label: 'Snoozed until', from: '', to: formatDate(after.snoozedUntil) });
  }

  return details;
}

export function describeAlertDeleted(alert: ProjectAlert): readonly ActivityDetail[] {
  return [{ label: 'End date', from: formatDate(alert.endDate), to: '' }];
}
