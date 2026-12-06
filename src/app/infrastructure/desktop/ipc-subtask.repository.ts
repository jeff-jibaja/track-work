import { Injectable } from '@angular/core';
import { isIsoDate } from '../../domain/entities/project.model';
import {
  DEFAULT_SUBTASK_CATEGORY,
  DEFAULT_SUBTASK_STATUS,
  isSubtaskCategory,
  isSubtaskStatus,
  Subtask,
} from '../../domain/entities/subtask.model';
import { normalizePoints } from '../../domain/entities/task.model';
import { SubtaskRepository } from '../../domain/ports/subtask.repository';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the subtasks port. Cached in memory so the
 * synchronous port holds; the app initializer warms it before hydration.
 */
@Injectable({ providedIn: 'root' })
export class IpcSubtaskRepository extends SubtaskRepository {
  private cache: readonly Subtask[] | null = null;

  /** Loads the persisted subtasks into memory; awaited before hydration. */
  async warmup(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    this.cache = (await bridge.subtasks.load()).map((subtask) => ({
      id: subtask.id,
      projectId: subtask.projectId,
      taskId: subtask.taskId,
      title: subtask.title,
      points: normalizePoints(subtask.points),
      startDate: isIsoDate(subtask.startDate) ? subtask.startDate : null,
      endDate: isIsoDate(subtask.endDate) ? subtask.endDate : null,
      category: isSubtaskCategory(subtask.category)
        ? subtask.category
        : DEFAULT_SUBTASK_CATEGORY,
      status: isSubtaskStatus(subtask.status) ? subtask.status : DEFAULT_SUBTASK_STATUS,
      position: subtask.position,
      attachments: subtask.attachments,
      linkedNoteIds: subtask.linkedNoteIds,
      createdAt: subtask.createdAt,
    }));
  }

  load(): readonly Subtask[] {
    return this.cache ?? [];
  }

  save(subtasks: readonly Subtask[]): void {
    this.cache = subtasks;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.subtasks.save(subtasks).catch(() => undefined);
    }
  }
}
