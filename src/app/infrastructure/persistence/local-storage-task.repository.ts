import { Injectable } from '@angular/core';
import { DEFAULT_PROJECT_ID } from '../../domain/entities/project.model';
import { isTaskStatus, normalizePoints, Task } from '../../domain/entities/task.model';
import { TaskRepository } from '../../domain/ports/task-repository.port';
import { createId } from '../id/create-id';
import { createSampleTasks } from './sample-tasks';

/**
 * Browser implementation of the board repository.
 * Keeps the original storage key and payload shape, so boards created with the
 * previous version of the app keep working after the migration.
 */
const STORAGE_KEY = 'today-workspace-v1';

@Injectable({ providedIn: 'root' })
export class LocalStorageTaskRepository extends TaskRepository {
  load(): readonly Task[] {
    return this.read() ?? createSampleTasks();
  }

  save(tasks: readonly Task[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, tasks }));
    } catch {
      // Storage can be unavailable (private mode, quota exceeded).
      // The board keeps working in memory for the current session.
    }
  }

  private read(): readonly Task[] | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return null;
      }

      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed) || !Array.isArray(parsed['tasks'])) {
        return null;
      }

      return parsed['tasks']
        .map((value) => toTask(value))
        .filter((task): task is Task => task !== null);
    } catch {
      return null;
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toTask(value: unknown): Task | null {
  if (!isRecord(value)) {
    return null;
  }

  const title = typeof value['title'] === 'string' ? value['title'].trim() : '';
  if (!title) {
    return null;
  }

  return {
    id: typeof value['id'] === 'string' && value['id'] ? value['id'] : createId(),
    // Boards created before projects existed belong to the seeded project.
    projectId:
      typeof value['projectId'] === 'string' && value['projectId']
        ? value['projectId']
        : DEFAULT_PROJECT_ID,
    title,
    note: typeof value['note'] === 'string' ? value['note'] : '',
    status: isTaskStatus(value['status']) ? value['status'] : 'todo',
    // Boards created before points existed weighted every task as one point,
    // which keeps their progress figure unchanged after the migration.
    points: normalizePoints(value['points'], 1),
  };
}
