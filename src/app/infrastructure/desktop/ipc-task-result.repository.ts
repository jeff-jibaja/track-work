import { Injectable } from '@angular/core';
import { normalizeTaskResultBody, TaskResult } from '../../domain/entities/task-result.model';
import { TaskResultRepository } from '../../domain/ports/task-result.repository';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the task results port. Cached in memory so the
 * synchronous port holds; the app initializer warms it before hydration.
 */
@Injectable({ providedIn: 'root' })
export class IpcTaskResultRepository extends TaskResultRepository {
  private cache: readonly TaskResult[] | null = null;

  /** Loads the persisted results into memory; awaited before hydration. */
  async warmup(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    this.cache = (await bridge.taskResults.load()).map((result) => ({
      id: result.id,
      projectId: result.projectId,
      taskId: result.taskId,
      body: normalizeTaskResultBody(result.body),
      createdAt: result.createdAt,
    }));
  }

  load(): readonly TaskResult[] {
    return this.cache ?? [];
  }

  save(results: readonly TaskResult[]): void {
    this.cache = results;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.taskResults.save(results).catch(() => undefined);
    }
  }
}
