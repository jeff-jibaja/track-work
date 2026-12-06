import { Injectable } from '@angular/core';
import { Project } from '../../domain/entities/project.model';
import { Task } from '../../domain/entities/task.model';

export interface MovedTask {
  readonly task: Task;
  readonly fromProjectId: string;
}

export interface MoveTasksResult {
  readonly tasks: readonly Task[];
  /** Tasks that actually changed project, in input order. */
  readonly moved: readonly MovedTask[];
}

/**
 * Moves a set of tasks to another project, keeping each task's position within
 * its column: relative list order is preserved, so the destination board shows
 * them in the same order inside every status. Used when a project that already
 * has tasks becomes a container by gaining its first subproject.
 */
@Injectable({ providedIn: 'root' })
export class MoveTasksToProjectUseCase {
  execute(
    tasks: readonly Task[],
    taskIds: readonly string[],
    targetProjectId: string,
    projects: readonly Project[],
  ): MoveTasksResult | null {
    const target = projects.find((project) => project.id === targetProjectId);
    if (!target) {
      return null;
    }

    const ids = new Set(taskIds);
    const moved: MovedTask[] = [];
    const next = tasks.map((task) => {
      if (!ids.has(task.id) || task.projectId === targetProjectId) {
        return task;
      }
      moved.push({ task: { ...task, projectId: targetProjectId }, fromProjectId: task.projectId });
      return moved[moved.length - 1]['task'];
    });

    return { tasks: next, moved };
  }
}
