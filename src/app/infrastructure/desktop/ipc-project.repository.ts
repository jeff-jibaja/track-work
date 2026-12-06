import { Injectable, inject } from '@angular/core';
import { isIsoDate, Project, toMeasurement } from '../../domain/entities/project.model';
import { ProjectRepository } from '../../domain/ports/project.repository';
import { LocalStorageProjectRepository } from '../persistence/local-storage-project.repository';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the projects port, backed by the encrypted
 * SQLite database over IPC. Cached in memory so the synchronous port holds;
 * the app initializer warms it before hydration.
 */
@Injectable({ providedIn: 'root' })
export class IpcProjectRepository extends ProjectRepository {
  private readonly legacy = inject(LocalStorageProjectRepository);
  private cache: readonly Project[] | null = null;

  /** Loads the persisted projects into memory; awaited before hydration. */
  async warmup(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    const projects = (await bridge.projects.load())
      .map((project) => ({
        ...project,
        parentId: project.parentId ?? null,
        // HU-021: legacy rows without `measurement` read as points.
        measurement: toMeasurement(project.measurement),
      }))
      .filter(
        (project) =>
          typeof project['title'] === 'string' && isIsoDate(project['startDate']),
      );

    if (projects.length) {
      this.cache = projects;
      return;
    }

    // Fresh database: seed the demo project like the web build does. Awaited
    // so dependent task/subtask/note seeds never beat this insert (FK).
    this.cache = this.legacy.load();
    await bridge.projects.save(this.cache);
  }

  load(): readonly Project[] {
    return this.cache ?? [];
  }

  save(projects: readonly Project[]): void {
    this.cache = projects;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.projects.save(projects).catch(() => undefined);
    }
  }

  /**
   * Cascade delete in the main process: one SQLite transaction with FK
   * `ON DELETE CASCADE` (see the `projects:delete` IPC handler).
   */
  override async deleteProjects(projectIds: readonly string[]): Promise<void> {
    const doomed = new Set(projectIds);
    this.cache = (this.cache ?? []).filter((project) => !doomed.has(project.id));
    const bridge = desktopBridge();
    if (bridge) {
      await bridge.projects.delete(projectIds).catch(() => undefined);
    }
  }
}
