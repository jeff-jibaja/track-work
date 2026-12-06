import { Injectable } from '@angular/core';
import { ProjectNote } from '../../domain/entities/project-note.model';
import { Project } from '../../domain/entities/project.model';
import { ancestorIds, subtreeIds } from '../../domain/entities/project-tree.model';
import { Subtask } from '../../domain/entities/subtask.model';
import { Task } from '../../domain/entities/task.model';

/** Aggregate impact of deleting one project subtree. */
export interface DeleteProjectImpact {
  readonly subprojects: number;
  readonly tasks: number;
  readonly subtasks: number;
  readonly notes: number;
}

/**
 * Everything the caller needs to show the confirmation and to run the
 * deletion: the doomed subtree ids, the aggregate counts and where selection
 * should land afterwards.
 */
export interface DeleteProjectPlan {
  readonly projectId: string;
  readonly title: string;
  /** The project plus every descendant id (the whole subtree). */
  readonly projectIds: readonly string[];
  readonly impact: DeleteProjectImpact;
  /** Nearest surviving ancestor, or `null` when a root is deleted. */
  readonly survivingAncestorId: string | null;
  /** Where selection moves after the delete: ancestor, first root or `null`. */
  readonly fallbackProjectId: string | null;
}

export interface DeleteProjectInput {
  readonly projects: readonly Project[];
  readonly tasks: readonly Task[];
  readonly subtasks: readonly Subtask[];
  readonly notes: readonly ProjectNote[];
  readonly projectId: string;
}

export interface DeleteProjectResult {
  readonly plan: DeleteProjectPlan;
  /** Project list without the deleted subtree. */
  readonly projects: readonly Project[];
}

/**
 * Computes the deletion of a project with full cascade over its subtree
 * (HU-009). Pure: it only plans; stores perform the removals and persist.
 */
@Injectable({ providedIn: 'root' })
export class DeleteProjectUseCase {
  /** Impact of deleting `projectId`, or `null` when it does not exist. */
  plan(input: DeleteProjectInput): DeleteProjectPlan | null {
    const project = input.projects.find((candidate) => candidate.id === input.projectId);
    if (!project) {
      return null;
    }

    const ids = subtreeIds(input.projects, input.projectId);
    const scope = new Set(ids);
    const doomedTasks = input.tasks.filter((task) => scope.has(task.projectId));
    const taskIds = new Set(doomedTasks.map((task) => task.id));
    const doomedSubtasks = input.subtasks.filter(
      (subtask) => scope.has(subtask.projectId) || taskIds.has(subtask.taskId),
    );
    const doomedNotes = input.notes.filter((note) => scope.has(note.projectId));

    // Nearest surviving ancestor (spec: the deletion entry is traceable in the
    // ancestor timeline). Root deletions fall back to the first surviving root.
    const survivingAncestorId = ancestorIds(input.projects, input.projectId)[0] ?? null;
    const survivors = input.projects.filter((candidate) => !scope.has(candidate.id));
    const fallbackProjectId =
      survivingAncestorId ?? survivors.find((candidate) => !candidate.parentId)?.id ?? null;

    return {
      projectId: project.id,
      title: project.title,
      projectIds: ids,
      impact: {
        subprojects: ids.length - 1,
        tasks: doomedTasks.length,
        subtasks: doomedSubtasks.length,
        notes: doomedNotes.length,
      },
      survivingAncestorId,
      fallbackProjectId,
    };
  }

  /** Plan plus the remaining project list, ready for the stores to commit. */
  execute(input: DeleteProjectInput): DeleteProjectResult | null {
    const plan = this.plan(input);
    if (!plan) {
      return null;
    }

    const scope = new Set(plan.projectIds);
    return {
      plan,
      projects: input.projects.filter((project) => !scope.has(project.id)),
    };
  }
}
