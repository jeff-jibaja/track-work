import { Injectable, inject } from '@angular/core';
import { isTaskStatus, normalizePoints, Task } from '../../domain/entities/task.model';
import { TaskRepository } from '../../domain/ports/task-repository.port';
import { LocalStorageTaskRepository } from '../persistence/local-storage-task.repository';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the board port. The port is synchronous while IPC
 * is async, so the full board is cached in memory: the app initializer warms
 * the cache before the stores hydrate, and `save` updates the cache at once
 * while persisting through the bridge (best effort, like localStorage).
 */
@Injectable({ providedIn: 'root' })
export class IpcTaskRepository extends TaskRepository {
  private readonly legacy = inject(LocalStorageTaskRepository);
  private cache: readonly Task[] | null = null;

  /** Loads the persisted tasks into memory; awaited before hydration. */
  async warmup(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    const tasks = await bridge.tasks.load();
    const projects = await bridge.projects.load();

    if (tasks.length || projects.length) {
      // Existing workspace (or deliberately empty board): never re-seed.
      this.cache = tasks.map((task) => ({
        id: task.id,
        projectId: task.projectId,
        title: task.title,
        note: task.note,
        status: isTaskStatus(task.status) ? task.status : 'todo',
        points: normalizePoints(task.points),
      }));
      return;
    }

    // Fresh database: seed the sample board like the web build does. Awaited
    // so the seeded project rows reach SQLite before these task rows (FK).
    this.cache = this.legacy.load();
    await bridge.tasks.save(this.cache);
  }

  load(): readonly Task[] {
    return this.cache ?? [];
  }

  save(tasks: readonly Task[]): void {
    this.cache = tasks;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.tasks.save(tasks).catch(() => undefined);
    }
  }
}
