import { Injectable } from '@angular/core';
import {
  applyProjectDraft,
  isValidDateRange,
  isValidSubprojectWindow,
  Project,
  ProjectDraft,
} from '../../domain/entities/project.model';
import { wouldCreateCycle } from '../../domain/entities/project-tree.model';

/**
 * Edits the editable fields of a project, including an optional re-parenting.
 * Invalid drafts and re-parents that would close a cycle return the same list.
 */
@Injectable({ providedIn: 'root' })
export class UpdateProjectUseCase {
  execute(
    projects: readonly Project[],
    projectId: string,
    draft: ProjectDraft,
  ): readonly Project[] {
    const project = projects.find((candidate) => candidate.id === projectId);
    if (!project || !draft.title.trim() || !isValidDateRange(draft.startDate, draft.endDate)) {
      return projects;
    }

    const parentId = draft.parentId !== undefined ? draft.parentId : project.parentId;
    if (wouldCreateCycle(projects, projectId, parentId)) {
      return projects;
    }

    if (parentId) {
      const parent = projects.find((candidate) => candidate.id === parentId);
      if (!parent || !isValidSubprojectWindow(parent, draft)) {
        return projects;
      }
    }

    const updated = applyProjectDraft(project, { ...draft, parentId });
    if (
      updated.title === project.title &&
      updated.description === project.description &&
      updated.startDate === project.startDate &&
      updated.endDate === project.endDate &&
      updated.parentId === project.parentId &&
      updated.measurement === project.measurement
    ) {
      return projects;
    }

    return projects.map((candidate) => (candidate.id === projectId ? updated : candidate));
  }
}
