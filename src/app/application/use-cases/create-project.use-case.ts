import { inject, Injectable } from '@angular/core';
import {
  createProject,
  isValidDateRange,
  isValidSubprojectWindow,
  Project,
  ProjectDraft,
} from '../../domain/entities/project.model';
import { Clock } from '../../domain/ports/clock.port';
import { IdGenerator } from '../../domain/ports/id-generator.port';

export interface CreateProjectResult {
  readonly projects: readonly Project[];
  readonly project: Project;
}

/**
 * Creates a project with a required title and a valid date range. When the
 * draft carries a `parentId` the project is a subproject: the parent must
 * exist and the required timebox must fit the parent's window.
 */
@Injectable({ providedIn: 'root' })
export class CreateProjectUseCase {
  private readonly ids = inject(IdGenerator);
  private readonly clock = inject(Clock);

  execute(projects: readonly Project[], draft: ProjectDraft): CreateProjectResult | null {
    if (!draft.title.trim() || !isValidDateRange(draft.startDate, draft.endDate)) {
      return null;
    }

    const parentId = draft.parentId ?? null;
    if (parentId) {
      const parent = projects.find((project) => project.id === parentId);
      if (!parent || !isValidSubprojectWindow(parent, draft)) {
        return null;
      }
    }

    const project = createProject(this.ids.next(), draft, this.clock.nowIso(), parentId);
    return { projects: [...projects, project], project };
  }
}
