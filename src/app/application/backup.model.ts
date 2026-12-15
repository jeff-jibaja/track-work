/**
 * Workspace backup format (HU-010).
 *
 * A backup is a single JSON file with the whole workspace: every entity plus
 * the binary attachments as base64. It is the user's portable copy of their
 * data and the counterpart of Google Drive sync (HU-013) for offline restore.
 *
 * The file is versioned so future shapes can be detected and rejected instead
 * of silently mis-imported.
 */

import { ActivityDetail, ActivityEntry, isActivityType } from '../domain/entities/activity.model';
import { AiSettings } from '../domain/entities/ai-settings.model';
import { ProjectNote } from '../domain/entities/project-note.model';
import { isIsoDay, ProjectAlert, toRemindDays } from '../domain/entities/project-alert.model';
import { Project, toMeasurement } from '../domain/entities/project.model';
import { Subtask } from '../domain/entities/subtask.model';
import { Task } from '../domain/entities/task.model';
import { TaskResult } from '../domain/entities/task-result.model';

export const BACKUP_FORMAT = 'track-work-backup';
export const BACKUP_VERSION = 1;

/** One binary attachment carried inside the backup file as base64. */
export interface BackupAttachment {
  /** `note:<id>` for note files, `subtask:<subtaskId>:<attachmentId>` otherwise. */
  readonly key: string;
  readonly fileName: string;
  readonly mimeType: string;
  readonly size: number;
  readonly data: string; // base64, without the `data:…;base64,` header
}

/** The complete workspace, serialisable to a single JSON file. */
export interface WorkspaceBackup {
  readonly format: typeof BACKUP_FORMAT;
  readonly version: typeof BACKUP_VERSION;
  readonly exportedAt: string; // ISO timestamp
  readonly projects: readonly Project[];
  readonly tasks: readonly Task[];
  readonly subtasks: readonly Subtask[];
  readonly taskResults: readonly TaskResult[];
  readonly notes: readonly ProjectNote[];
  readonly activity: readonly ActivityEntry[];
  /** Optional: backups written before alerts existed simply carry none. */
  readonly alerts?: readonly ProjectAlert[];
  readonly aiSettings: AiSettings;
  readonly attachments: readonly BackupAttachment[];
}

/** Result of an import attempt. `dataReplaced` tells the UI to reload (desktop). */
export interface ImportResult {
  readonly ok: boolean;
  readonly error?: string;
  readonly counts?: {
    readonly projects: number;
    readonly tasks: number;
    readonly subtasks: number;
    readonly notes: number;
    readonly taskResults?: number;
    readonly alerts?: number;
  };
  /** True when local data was replaced (desktop: the window should reload). */
  readonly dataReplaced?: boolean;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isNonEmptyString(value: unknown): value is string {
    return isString(value) && value.length > 0;
}

function isPlainArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

/** ISO `YYYY-MM-DD` or full ISO timestamp, lenient about the time part. */
function isIsoish(value: unknown): value is string {
  return isString(value) && /\d{4}-\d{2}-\d{2}/.test(value);
}

function base64ByteLength(data: string): number {
  // Strip possible data-url header, then count real base64 chars.
  const clean = data.replace(/^data:[^;]+;base64,/, '');
  const padded = clean.length % 4 === 0 ? clean : clean + '='.repeat(4 - (clean.length % 4));
  return (padded.length / 4) * 3 - (padded.endsWith('==') ? 2 : padded.endsWith('=') ? 1 : 0);
}

/**
 * Validates an arbitrary parsed JSON value against the backup shape.
 *
 * Pure: no storage, no Angular, no Electron. Every rule that can be checked
 * without touching the current workspace is checked here so the import
 * dialogue can show a precise error before anything is overwritten.
 */
export function validateBackup(value: unknown): { ok: true; backup: WorkspaceBackup } | { ok: false; error: string } {
  if (!isRecord(value)) {
    return { ok: false, error: 'The backup file does not contain a JSON object.' };
  }

  if (value['format'] !== BACKUP_FORMAT) {
    return { ok: false, error: `Unknown backup format (expected "${BACKUP_FORMAT}").` };
  }

  if (value['version'] !== BACKUP_VERSION) {
    return { ok: false, error: `Unsupported backup version ${String(value['version'])} (expected ${BACKUP_VERSION}).` };
  }

  if (!isIsoish(value['exportedAt'])) {
    return { ok: false, error: 'The backup is missing a valid export date.' };
  }

  const requireArray = (key: string): readonly unknown[] | null =>
    isPlainArray(value[key]) ? (value[key] as readonly unknown[]) : null;

  const projectsRaw = requireArray('projects');
  const tasksRaw = requireArray('tasks');
  const subtasksRaw = requireArray('subtasks');
  // Results arrived after the first backups shipped: absent means "none",
  // so a file written by an older version still imports.
  const taskResultsRaw =
    value['taskResults'] === undefined ? [] : requireArray('taskResults');
  const notesRaw = requireArray('notes');
  const activityRaw = requireArray('activity');
  const attachmentsRaw = requireArray('attachments');
  if (projectsRaw === null || tasksRaw === null || subtasksRaw === null ||
      taskResultsRaw === null || notesRaw === null || activityRaw === null ||
      attachmentsRaw === null) {
    return { ok: false, error: 'The backup is missing one or more entity lists.' };
  }

  if (!isRecord(value['aiSettings'])) {
    return { ok: false, error: 'The backup is missing the AI settings.' };
  }

  // ---- projects --------------------------------------------------------
  const projectIds = new Set<string>();
  const projects: Project[] = [];
  for (const raw of projectsRaw) {
    if (!isRecord(raw)) {
      return { ok: false, error: 'A project entry is not an object.' };
    }
    if (!isNonEmptyString(raw['id']) || !isNonEmptyString(raw['title'])) {
      return { ok: false, error: 'Every project needs an id and a title.' };
    }
    if (projectIds.has(raw['id'])) {
      return { ok: false, error: `Duplicate project id "${raw['id']}".` };
    }
    if (!isString(raw['description'])) {
      return { ok: false, error: `Project "${raw['id']}" has an invalid description.` };
    }
    if (!isIsoish(raw['startDate'])) {
      return { ok: false, error: `Project "${raw['id']}" has an invalid start date.` };
    }
    if (raw['endDate'] !== null && raw['endDate'] !== undefined && !isIsoish(raw['endDate'])) {
      return { ok: false, error: `Project "${raw['id']}" has an invalid end date.` };
    }
    if (!isIsoish(raw['createdAt'])) {
      return { ok: false, error: `Project "${raw['id']}" has an invalid creation date.` };
    }
    const parentId = raw['parentId'];
    if (parentId !== null && parentId !== undefined && !isString(parentId)) {
      return { ok: false, error: `Project "${raw['id']}" has an invalid parent reference.` };
    }
    projectIds.add(raw['id']);
    projects.push({
      id: raw['id'],
      title: raw['title'],
      description: raw['description'],
      startDate: raw['startDate'],
      endDate: raw['endDate'] ?? null,
      createdAt: raw['createdAt'],
      parentId: parentId ?? null,
      // HU-021: legacy backups without `measurement` read as points.
      measurement: toMeasurement(raw['measurement']),
    } as Project);
  }

  // Acyclicity of the project tree.
  const parentOf = new Map(projects.map((p) => [p.id, p.parentId]));
  for (const project of projects) {
    if (!project.parentId) continue;
    if (!projectIds.has(project.parentId)) {
      return { ok: false, error: `Project "${project.id}" references unknown parent "${project.parentId}".` };
    }
    const visited = new Set<string>();
    let cursor: string | null = project.parentId;
    while (cursor) {
      if (cursor === project.id) {
        return { ok: false, error: `Project "${project.id}" would be its own ancestor.` };
      }
      if (visited.has(cursor)) {
        break; // already validated chain
      }
      visited.add(cursor);
      cursor = parentOf.get(cursor) ?? null;
    }
  }

  // ---- tasks -----------------------------------------------------------
  const taskIds = new Set<string>();
  const taskOf = new Map<string, string>(); // taskId -> projectId
  const tasks: Task[] = [];
  for (const raw of tasksRaw) {
    if (!isRecord(raw)) {
      return { ok: false, error: 'A task entry is not an object.' };
    }
    if (!isNonEmptyString(raw['id']) || !isNonEmptyString(raw['title'])) {
      return { ok: false, error: 'Every task needs an id and a title.' };
    }
    if (!isNonEmptyString(raw['projectId'])) {
      return { ok: false, error: 'Every task needs a project reference.' };
    }
    if (taskIds.has(raw['id'])) {
      return { ok: false, error: `Duplicate task id "${raw['id']}".` };
    }
    if (!projectIds.has(raw['projectId'])) {
      return { ok: false, error: `Task "${raw['id']}" references unknown project "${raw['projectId']}".` };
    }
    if (typeof raw['points'] !== 'number' || !Number.isFinite(raw['points']) || raw['points'] < 1) {
      return { ok: false, error: `Task "${raw['id']}" has invalid points.` };
    }
    taskIds.add(raw['id']);
    taskOf.set(raw['id'], raw['projectId']);
    tasks.push({
      id: raw['id'],
      projectId: raw['projectId'],
      title: raw['title'],
      note: isString(raw['note']) ? raw['note'] : '',
      status: raw['status'],
      points: Math.round(raw['points']),
    } as Task);
  }

  // ---- subtasks --------------------------------------------------------
  const SUBTASK_STATUSES = ['todo', 'in-progress', 'blocked', 'done'] as const;
  type BackupSubtaskStatus = (typeof SUBTASK_STATUSES)[number];
  const isSubtaskStatus = (value: unknown): value is BackupSubtaskStatus =>
    isString(value) && (SUBTASK_STATUSES as readonly string[]).includes(value);

  const subtaskIds = new Set<string>();
  const subtasks: Subtask[] = [];
  for (const raw of subtasksRaw) {
    if (!isRecord(raw)) {
      return { ok: false, error: 'A subtask entry is not an object.' };
    }
    if (!isNonEmptyString(raw['id']) || !isNonEmptyString(raw['title'])) {
      return { ok: false, error: 'Every subtask needs an id and a title.' };
    }
    if (subtaskIds.has(raw['id'])) {
      return { ok: false, error: `Duplicate subtask id "${raw['id']}".` };
    }
    if (!isNonEmptyString(raw['taskId'])) {
      return { ok: false, error: 'Every subtask needs a task reference.' };
    }
    if (!isNonEmptyString(raw['projectId'])) {
      return { ok: false, error: 'Every subtask needs a project reference.' };
    }
    if (!taskIds.has(raw['taskId'])) {
      return { ok: false, error: `Subtask "${raw['id']}" references unknown task "${raw['taskId']}".` };
    }
    if (!projectIds.has(raw['projectId'])) {
      return { ok: false, error: `Subtask "${raw['id']}" references unknown project "${raw['projectId']}".` };
    }
    if (raw['projectId'] !== taskOf.get(raw['taskId'])) {
      return { ok: false, error: `Subtask "${raw['id']}" does not belong to its task's project.` };
    }
    if (typeof raw['points'] !== 'number' || !Number.isFinite(raw['points']) || raw['points'] < 1) {
      return { ok: false, error: `Subtask "${raw['id']}" has invalid points.` };
    }
    if (typeof raw['position'] !== 'number' || !Number.isFinite(raw['position']) || raw['position'] < 0) {
      return { ok: false, error: `Subtask "${raw['id']}" has an invalid position.` };
    }
    if (!isSubtaskStatus(raw['status'])) {
      return { ok: false, error: `Subtask "${raw['id']}" has an invalid status.` };
    }
    if (!isPlainArray(raw['attachments'])) {
      return { ok: false, error: `Subtask "${raw['id']}" has invalid attachments.` };
    }
    const subtaskAttachments = isPlainArray(raw['attachments'])
      ? (raw['attachments'] as readonly unknown[]).map((entry) => {
          if (!isRecord(entry) || !isNonEmptyString(entry['id']) || !isNonEmptyString(entry['fileName']) ||
              !isNonEmptyString(entry['mimeType']) ||
              typeof entry['size'] !== 'number' || entry['size'] < 0) {
            return null;
          }
          return {
            id: entry['id'],
            fileName: entry['fileName'],
            mimeType: entry['mimeType'],
            size: entry['size'],
          };
        })
      : [];
    if (subtaskAttachments.some((entry) => entry === null)) {
      return { ok: false, error: `Subtask "${raw['id']}" has invalid attachment metadata.` };
    }
    const linkedNoteIds = isPlainArray(raw['linkedNoteIds'])
      ? raw['linkedNoteIds'].filter((id): id is string => isString(id))
      : [];
    subtaskIds.add(raw['id']);
    subtasks.push({
      id: raw['id'],
      projectId: raw['projectId'],
      taskId: raw['taskId'],
      title: raw['title'],
      points: Math.round(raw['points']),
      startDate: raw['startDate'] ?? null,
      endDate: raw['endDate'] ?? null,
      category: raw['category'],
      status: raw['status'],
      done: raw['done'] === true,
      position: Math.floor(raw['position']),
      attachments: subtaskAttachments,
      linkedNoteIds,
      createdAt: isIsoish(raw['createdAt']) ? raw['createdAt'] : new Date().toISOString(),
    } as unknown as Subtask);
  }

  // ---- task results ----------------------------------------------------
  const resultIds = new Set<string>();
  const taskResults: TaskResult[] = [];
  for (const raw of taskResultsRaw) {
    if (!isRecord(raw)) {
      return { ok: false, error: 'A task result entry is not an object.' };
    }
    if (!isNonEmptyString(raw['id']) || !isNonEmptyString(raw['taskId'])) {
      return { ok: false, error: 'Every task result needs an id and a task reference.' };
    }
    if (!isNonEmptyString(raw['projectId'])) {
      return { ok: false, error: 'Every task result needs a project reference.' };
    }
    if (resultIds.has(raw['id'])) {
      return { ok: false, error: `Duplicate task result id "${raw['id']}".` };
    }
    if (!taskIds.has(raw['taskId'])) {
      return { ok: false, error: `Task result "${raw['id']}" references unknown task "${raw['taskId']}".` };
    }
    if (!projectIds.has(raw['projectId'])) {
      return { ok: false, error: `Task result "${raw['id']}" references unknown project "${raw['projectId']}".` };
    }
    if (raw['projectId'] !== taskOf.get(raw['taskId'])) {
      return { ok: false, error: `Task result "${raw['id']}" does not belong to its task's project.` };
    }
    if (!isNonEmptyString(raw['body'])) {
      return { ok: false, error: `Task result "${raw['id']}" has an empty body.` };
    }
    if (!isIsoish(raw['createdAt'])) {
      return { ok: false, error: `Task result "${raw['id']}" has an invalid creation date.` };
    }
    resultIds.add(raw['id']);
    taskResults.push({
      id: raw['id'],
      projectId: raw['projectId'],
      taskId: raw['taskId'],
      body: raw['body'],
      createdAt: raw['createdAt'],
    });
  }

  const noteIds = new Set<string>();
  const notes: ProjectNote[] = [];
  for (const raw of notesRaw) {
    if (!isRecord(raw)) {
      return { ok: false, error: 'A note entry is not an object.' };
    }
    if (!isNonEmptyString(raw['id']) || !isNonEmptyString(raw['title'])) {
      return { ok: false, error: 'Every note needs an id and a title.' };
    }
    if (!isNonEmptyString(raw['projectId'])) {
      return { ok: false, error: 'Every note needs a project reference.' };
    }
    if (noteIds.has(raw['id'])) {
      return { ok: false, error: `Duplicate note id "${raw['id']}".` };
    }
    if (!projectIds.has(raw['projectId'])) {
      return { ok: false, error: `Note "${raw['id']}" references unknown project "${raw['projectId']}".` };
    }
    const kind = raw['kind'];
    if (kind !== 'text' && kind !== 'secret' && kind !== 'image' && kind !== 'document') {
      return { ok: false, error: `Note "${raw['id']}" has an invalid kind.` };
    }
    const attachment = raw['attachment'];
    if (attachment !== null && attachment !== undefined) {
      if (!isRecord(attachment) || !isNonEmptyString(attachment['fileName']) ||
          !isNonEmptyString(attachment['mimeType']) ||
          typeof attachment['size'] !== 'number' || attachment['size'] < 0) {
        return { ok: false, error: `Note "${raw['id']}" has invalid attachment metadata.` };
      }
    }
    noteIds.add(raw['id']);
    notes.push({
      id: raw['id'],
      projectId: raw['projectId'],
      kind: kind as 'text' | 'secret' | 'image' | 'document',
      title: raw['title'],
      body: isString(raw['body']) ? raw['body'] : '',
      attachment: attachment ?? null,
      createdAt: isIsoish(raw['createdAt']) ? raw['createdAt'] : new Date().toISOString(),
    } as ProjectNote);
  }

  // ---- activity --------------------------------------------------------
  const activity: ActivityEntry[] = [];
  for (const raw of activityRaw) {
    if (!isRecord(raw)) {
      return { ok: false, error: 'An activity entry is not an object.' };
    }
    if (!isNonEmptyString(raw['type']) || !isActivityType(raw['type'])) {
      return { ok: false, error: 'Every activity entry needs a valid type.' };
    }
    if (!isNonEmptyString(raw['id'])) {
      return { ok: false, error: 'Every activity entry needs an id.' };
    }
    if (!isNonEmptyString(raw['subject'])) {
      return { ok: false, error: 'Every activity entry needs a subject.' };
    }
    if (!isNonEmptyString(raw['projectId'])) {
      return { ok: false, error: 'Every activity entry needs a project reference.' };
    }
    if (!projectIds.has(raw['projectId'])) {
      return { ok: false, error: `Activity entry "${raw['id']}" references unknown project "${raw['projectId']}".` };
    }
    if (!isIsoish(raw['at'])) {
      return { ok: false, error: `Activity entry "${raw['id']}" has an invalid timestamp.` };
    }
    const detailsRaw = raw['details'];
    const details: ActivityDetail[] = isPlainArray(detailsRaw)
      ? detailsRaw.filter(isRecord).map((d) => ({
          label: isString(d['label']) ? d['label'] : '',
          from: isString(d['from']) ? d['from'] : '',
          to: isString(d['to']) ? d['to'] : '',
        }))
      : [];
    activity.push({
      id: raw['id'],
      projectId: raw['projectId'],
      type: raw['type'],
      at: raw['at'],
      subject: raw['subject'],
      details,
    } as ActivityEntry);
  }

  // ---- alerts (optional: older backups have none) ----------------------
  const alertsRaw =
    value['alerts'] === undefined ? [] : requireArray('alerts');
  if (alertsRaw === null) {
    return { ok: false, error: 'The backup alert list is not an array.' };
  }

  const alertIds = new Set<string>();
  const alerts: ProjectAlert[] = [];
  for (const raw of alertsRaw) {
    if (!isRecord(raw)) {
      return { ok: false, error: 'An alert entry is not an object.' };
    }
    if (!isNonEmptyString(raw['id']) || !isNonEmptyString(raw['title'])) {
      return { ok: false, error: 'Every alert needs an id and a title.' };
    }
    if (alertIds.has(raw['id'])) {
      return { ok: false, error: `Duplicate alert id "${raw['id']}".` };
    }
    if (!isNonEmptyString(raw['projectId']) || !projectIds.has(raw['projectId'])) {
      return { ok: false, error: `Alert "${raw['id']}" references an unknown project.` };
    }
    if (!isIsoDay(raw['startDate']) || !isIsoDay(raw['endDate'])) {
      return { ok: false, error: `Alert "${raw['id']}" has invalid dates.` };
    }
    if (raw['endDate'] < raw['startDate']) {
      return { ok: false, error: `Alert "${raw['id']}" ends before it starts.` };
    }
    if (raw['snoozedUntil'] !== null && raw['snoozedUntil'] !== undefined && !isIsoDay(raw['snoozedUntil'])) {
      return { ok: false, error: `Alert "${raw['id']}" has an invalid snooze date.` };
    }
    alertIds.add(raw['id']);
    alerts.push({
      id: raw['id'],
      projectId: raw['projectId'],
      title: raw['title'],
      note: isString(raw['note']) ? raw['note'] : '',
      startDate: raw['startDate'],
      endDate: raw['endDate'],
      remindDaysBefore: toRemindDays(raw['remindDaysBefore']),
      muted: raw['muted'] === true,
      snoozedUntil: isIsoDay(raw['snoozedUntil']) ? raw['snoozedUntil'] : null,
      lastNotifiedSlot:
        isString(raw['lastNotifiedSlot']) ? raw['lastNotifiedSlot'] : null,
      createdAt: isIsoish(raw['createdAt']) ? raw['createdAt'] : String(value['exportedAt']),
    });
  }

  // ---- AI settings -----------------------------------------------------
  const aiSettingsRaw = value['aiSettings'] as Record<string, unknown>;
  const active = aiSettingsRaw['active'];
  const providersRaw = aiSettingsRaw['providers'];
  if (!isRecord(providersRaw)) {
    return { ok: false, error: 'AI settings are missing the providers map.' };
  }
  const providers: Record<string, { readonly baseUrl: string; readonly model: string; readonly apiKey: string }> = {};
  for (const [providerId, raw] of Object.entries(providersRaw)) {
    if (!isRecord(raw)) {
      return { ok: false, error: `AI provider "${providerId}" is not an object.` };
    }
    if (!isNonEmptyString(raw['baseUrl']) || !isNonEmptyString(raw['model'])) {
      return { ok: false, error: `AI provider "${providerId}" needs a base URL and a model.` };
    }
    providers[providerId] = {
      baseUrl: raw['baseUrl'],
      model: raw['model'],
      apiKey: isString(raw['apiKey']) ? raw['apiKey'] : '',
    };
  }
  if (!isString(active) || !(active in providers)) {
    return { ok: false, error: 'AI settings reference an unknown active provider.' };
  }
  const aiSettings: AiSettings = { active: active as 'ollama' | 'opencode' | 'openai' | 'anthropic', providers } as AiSettings;

  // ---- attachments -----------------------------------------------------
  const attachmentKeys = new Set<string>();
  const attachments: BackupAttachment[] = [];
  for (const raw of attachmentsRaw) {
    if (!isRecord(raw)) {
      return { ok: false, error: 'An attachment entry is not an object.' };
    }
    if (!isNonEmptyString(raw['key'])) {
      return { ok: false, error: 'Every attachment needs a key.' };
    }
    if (attachmentKeys.has(raw['key'])) {
      return { ok: false, error: `Duplicate attachment key "${raw['key']}".` };
    }
    if (!isNonEmptyString(raw['fileName']) || !isNonEmptyString(raw['mimeType'])) {
      return { ok: false, error: `Attachment "${raw['key']}" has invalid metadata.` };
    }
    if (typeof raw['size'] !== 'number' || !Number.isFinite(raw['size']) || raw['size'] < 0) {
      return { ok: false, error: `Attachment "${raw['key']}" has an invalid size.` };
    }
    if (!isString(raw['data'])) {
      return { ok: false, error: `Attachment "${raw['key']}" is missing its data.` };
    }
    if (base64ByteLength(raw['data']) !== raw['size']) {
      return { ok: false, error: `Attachment "${raw['key']}" data does not match its size.` };
    }
    attachmentKeys.add(raw['key']);

    if (raw['key'].startsWith('subtask:')) {
      const subtaskId = raw['key'].slice('subtask:'.length).split(':')[0];
      const attachmentId = raw['key'].slice('subtask:'.length).split(':')[1];
      if (!subtaskIds.has(subtaskId)) {
        return { ok: false, error: `Attachment "${raw['key']}" references unknown subtask "${subtaskId}".` };
      }
      const subtask = subtasks.find((s) => s.id === subtaskId)!;
      if (!subtask.attachments.some((a) => a.id === attachmentId)) {
        return { ok: false, error: `Attachment "${raw['key']}" is not attached to subtask "${subtaskId}".` };
      }
    } else {
      if (!noteIds.has(raw['key'])) {
        return { ok: false, error: `Attachment "${raw['key']}" references unknown note.` };
      }
    }

    attachments.push({
      key: raw['key'],
      fileName: raw['fileName'],
      mimeType: raw['mimeType'],
      size: raw['size'],
      data: raw['data'],
    } as BackupAttachment);
  }

  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: value['exportedAt'],
      projects,
      tasks,
      subtasks,
      taskResults,
      notes,
      activity,
      alerts,
      aiSettings,
      attachments,
    },
  };
}

/**
 * Builds a backup from in-memory workspace data. Pure except for the
 * base64 conversion of attachment blobs, which the caller performs before
 * calling this function.
 */
export function assembleBackup(params: {
  readonly projects: readonly Project[];
  readonly tasks: readonly Task[];
  readonly subtasks: readonly Subtask[];
  readonly taskResults: readonly TaskResult[];
  readonly notes: readonly ProjectNote[];
  readonly activity: readonly ActivityEntry[];
  /** Optional for callers that predate alerts; the backup stores an empty list. */
  readonly alerts?: readonly ProjectAlert[];
  readonly aiSettings: AiSettings;
  readonly attachments: readonly BackupAttachment[];
}): WorkspaceBackup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    ...params,
    alerts: params.alerts ?? [],
  };
}
