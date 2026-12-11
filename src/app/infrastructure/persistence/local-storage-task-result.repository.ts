import { Injectable } from '@angular/core';
import {
  MAX_TASK_RESULT_LENGTH,
  normalizeTaskResultBody,
  TaskResult,
} from '../../domain/entities/task-result.model';
import { TaskResultRepository } from '../../domain/ports/task-result.repository';
import { createId } from '../id/create-id';

const STORAGE_KEY = 'track-work-task-results-v1';

/** Web persistence: the whole result log as one JSON document. */
@Injectable({ providedIn: 'root' })
export class LocalStorageTaskResultRepository extends TaskResultRepository {
  load(): readonly TaskResult[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return [];
      }

      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed) || !Array.isArray(parsed['results'])) {
        return [];
      }

      return parsed['results']
        .map((value) => toTaskResult(value))
        .filter((result): result is TaskResult => result !== null);
    } catch {
      return [];
    }
  }

  save(results: readonly TaskResult[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, results }));
    } catch {
      // Storage can be unavailable or full: the session keeps working in memory.
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toTaskResult(value: unknown): TaskResult | null {
  if (!isRecord(value)) {
    return null;
  }

  const body = typeof value['body'] === 'string'
    ? normalizeTaskResultBody(value['body'])
    : '';
  const taskId = typeof value['taskId'] === 'string' ? value['taskId'] : '';
  const projectId = typeof value['projectId'] === 'string' ? value['projectId'] : '';
  if (!body || !taskId || !projectId) {
    return null;
  }

  return {
    id: typeof value['id'] === 'string' && value['id'] ? value['id'] : createId(),
    projectId,
    taskId,
    body: body.slice(0, MAX_TASK_RESULT_LENGTH),
    createdAt:
      typeof value['createdAt'] === 'string' && value['createdAt']
        ? value['createdAt']
        : new Date().toISOString(),
  };
}
