import { Project } from '../entities/project.model';

/** Persistence port for the projects of the workspace. */
export abstract class ProjectRepository {
  abstract load(): readonly Project[];
  abstract save(projects: readonly Project[]): void;

  /**
   * Bulk delete hook for backends with a native cascade (SQLite transaction).
   * The default is a no-op: the web backend cleans every entity explicitly.
   */
  deleteProjects(_projectIds: readonly string[]): Promise<void> {
    return Promise.resolve();
  }
}
