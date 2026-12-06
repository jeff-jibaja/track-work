import { Injectable } from '@angular/core';
import { isIsoDate } from '../../domain/entities/project.model';
import {
  DEFAULT_SUBTASK_CATEGORY,
  DEFAULT_SUBTASK_STATUS,
  isSubtaskCategory,
  isSubtaskStatus,
  Subtask,
  SubtaskAttachment,
  SubtaskStatus,
} from '../../domain/entities/subtask.model';
import { normalizePoints } from '../../domain/entities/task.model';
import { SubtaskRepository } from '../../domain/ports/subtask.repository';
import { createId } from '../id/create-id';

const STORAGE_KEY = 'track-work-subtasks-v1';

/**
 * Normalises a persisted status. Version 1 records only carried a boolean
 * `done`; anything unknown maps to 'todo'.
 */
function toSubtaskStatus(value: unknown): SubtaskStatus {
  if (value === true || value === 'done') {
    return 'done';
  }

  return isSubtaskStatus(value) ? value : DEFAULT_SUBTASK_STATUS;
}

@Injectable({ providedIn: 'root' })
export class LocalStorageSubtaskRepository extends SubtaskRepository {
  load(): readonly Subtask[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return [];
      }

      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed) || !Array.isArray(parsed['subtasks'])) {
        return [];
      }

      return parsed['subtasks']
        .map((value) => toSubtask(value))
        .filter((subtask): subtask is Subtask => subtask !== null);
    } catch {
      return [];
    }
  }

  save(subtasks: readonly Subtask[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 2, subtasks }));
    } catch {
      // Storage can be unavailable or full: the session keeps working in memory.
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toSubtask(value: unknown): Subtask | null {
  if (!isRecord(value)) {
    return null;
  }

  const title = typeof value['title'] === 'string' ? value['title'].trim() : '';
  const taskId = typeof value['taskId'] === 'string' ? value['taskId'] : '';
  const projectId = typeof value['projectId'] === 'string' ? value['projectId'] : '';
  if (!title || !taskId || !projectId) {
    return null;
  }

  return {
    id: typeof value['id'] === 'string' && value['id'] ? value['id'] : createId(),
    projectId,
    taskId,
    title,
    points: normalizePoints(value['points']),
    startDate: isIsoDate(value['startDate']) ? value['startDate'] : null,
    endDate: isIsoDate(value['endDate']) ? value['endDate'] : null,
    category: isSubtaskCategory(value['category'])
      ? value['category']
      : DEFAULT_SUBTASK_CATEGORY,
    status: toSubtaskStatus(value['status'] ?? value['done']),
    position:
      typeof value['position'] === 'number' && value['position'] >= 0
        ? Math.floor(value['position'])
        : 0,
    attachments: toAttachments(value['attachments']),
    linkedNoteIds: Array.isArray(value['linkedNoteIds'])
      ? value['linkedNoteIds'].filter((id): id is string => typeof id === 'string' && !!id)
      : [],
    createdAt:
      typeof value['createdAt'] === 'string' ? value['createdAt'] : new Date().toISOString(),
  };
}

function toAttachments(value: unknown): readonly SubtaskAttachment[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => toAttachment(item))
    .filter((attachment): attachment is SubtaskAttachment => attachment !== null);
}

function toAttachment(value: unknown): SubtaskAttachment | null {
  if (!isRecord(value)) {
    return null;
  }

  const fileName = typeof value['fileName'] === 'string' ? value['fileName'] : '';
  if (!fileName) {
    return null;
  }

  return {
    id: typeof value['id'] === 'string' && value['id'] ? value['id'] : createId(),
    fileName,
    mimeType:
      typeof value['mimeType'] === 'string' ? value['mimeType'] : 'application/octet-stream',
    size: typeof value['size'] === 'number' && value['size'] >= 0 ? value['size'] : 0,
  };
}
