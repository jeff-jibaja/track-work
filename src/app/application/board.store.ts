import { computed, inject, Injectable, signal } from '@angular/core';
import {
  ACCENT_STATUS,
  BOARD_COLUMNS,
  BoardColumn,
} from '../domain/entities/board-column.model';
import {
  BoardProgress,
  countDoneWithPendingSubtasks,
  summarizeWorkspaceProgress,
} from '../domain/entities/board-progress.model';
import { Project, projectUnit, Measurement } from '../domain/entities/project.model';
import { subtreeIds } from '../domain/entities/project-tree.model';
import { Subtask } from '../domain/entities/subtask.model';
import { Task, TaskDraft, TaskStatus } from '../domain/entities/task.model';
import { ActivityStore } from './activity.store';
import {
  describeProjectDeleted,
  describeTaskCreated,
  describeTaskDeleted,
  describeTaskMoved,
  describeTaskUpdated,
} from './describe-changes';
import { NotesStore } from './notes.store';
import { ProjectsStore } from './projects.store';
import { SubtasksStore } from './subtasks.store';
import { TaskResultsStore } from './task-results.store';
import { AddTaskUseCase } from './use-cases/add-task.use-case';
import { DeleteTaskUseCase } from './use-cases/delete-task.use-case';
import { LoadBoardUseCase } from './use-cases/load-board.use-case';
import { MoveTaskUseCase } from './use-cases/move-task.use-case';
import { SaveBoardUseCase } from './use-cases/save-board.use-case';
import { MoveTasksToProjectUseCase } from './use-cases/move-tasks-to-project.use-case';
import {
  DeleteProjectInput,
  DeleteProjectPlan,
  DeleteProjectUseCase,
} from './use-cases/delete-project.use-case';
import { UpdateTaskUseCase } from './use-cases/update-task.use-case';

/** A board column together with the tasks it currently holds. */
export interface BoardColumnView extends BoardColumn {
  readonly accent: boolean;
  readonly tasks: readonly Task[];
  readonly count: number;
  readonly points: number;
}

/** Progress of one project, shown in the sidebar list. */
export interface ProjectSummary {
  readonly project: Project;
  readonly tasks: number;
  readonly done: number;
  readonly points: number;
  readonly donePoints: number;
  readonly percent: number;
}

/**
 * Application service that orchestrates the use cases and exposes the board as
 * read-only signals. It is the single source of truth for the presentation layer.
 */
@Injectable({ providedIn: 'root' })
export class BoardStore {
  private readonly loadBoardUseCase = inject(LoadBoardUseCase);
  private readonly saveBoardUseCase = inject(SaveBoardUseCase);
  private readonly addTaskUseCase = inject(AddTaskUseCase);
  private readonly updateTaskUseCase = inject(UpdateTaskUseCase);
  private readonly deleteTaskUseCase = inject(DeleteTaskUseCase);
  private readonly moveTaskUseCase = inject(MoveTaskUseCase);
  private readonly moveTasksUseCase = inject(MoveTasksToProjectUseCase);
  private readonly deleteProjectUseCase = inject(DeleteProjectUseCase);
  private readonly projects = inject(ProjectsStore);
  private readonly activity = inject(ActivityStore);
  private readonly subtasks = inject(SubtasksStore);
  private readonly taskResults = inject(TaskResultsStore);
  private readonly notes = inject(NotesStore);

  private readonly state = signal<readonly Task[]>([]);

  /** Every task of the workspace, across projects. */
  readonly tasks = this.state.asReadonly();

  /** Whether the open project is a container (has subprojects, no tasks). */
  readonly activeIsContainer = computed(() => {
    const projectId = this.projects.activeId();
    return projectId !== null && this.projects.isContainer(projectId);
  });

  /** HU-021: short unit of the open project (`pts` / `h`). */
  readonly activeUnit = computed(() => {
    const project = this.projects.activeProject();
    return project ? projectUnit(project) : 'pts';
  });

  /** Tasks of the project currently open in the sidebar (own tasks only). */
  readonly projectTasks = computed<readonly Task[]>(() => {
    const projectId = this.projects.activeId();
    return projectId ? this.state().filter((task) => task.projectId === projectId) : [];
  });

  /**
   * Effective scope of the open project: containers contribute no own tasks,
   * so the columns stay empty and the progress rolls up from the subtree.
   */
  private readonly scopedTasks = computed<readonly Task[]>(() => {
    const projectId = this.projects.activeId();
    if (!projectId) {
      return [];
    }
    const scope = new Set(subtreeIds(this.projects.projects(), projectId));
    return this.state().filter((task) => scope.has(task.projectId));
  });

  /**
   * Columns report effective points (subtask-driven tasks count by subtask
   * progress, same as the hero), so `todo + in-progress + done` always adds
   * up to the hero's total — never recalculated from `task.points` here.
   */
  readonly columns = computed<readonly BoardColumnView[]>(() => {
    const tasks = this.projectTasks();
    const ownProgress = summarizeWorkspaceProgress(tasks, this.subtasks.groupedByTask());
    return BOARD_COLUMNS.map((column) => {
      const columnTasks = tasks.filter((task) => task.status === column.id);
      return {
        ...column,
        accent: column.id === ACCENT_STATUS,
        tasks: columnTasks,
        count: columnTasks.length,
        points: ownProgress.points[column.id],
      };
    });
  });

  readonly progress = computed<BoardProgress>(() =>
    summarizeWorkspaceProgress(this.scopedTasks(), this.subtasks.groupedByTask()),
  );

  /**
   * Tasks sitting in Done whose subtasks are not all finished, so their full
   * points have not landed in the hero's total yet. Same scope as
   * `progress` so the hero's figure and this count describe the same tasks.
   */
  readonly donePendingSubtasksCount = computed<number>(() =>
    countDoneWithPendingSubtasks(this.scopedTasks(), this.subtasks.groupedByTask()),
  );

  /** One row per project for the sidebar, with weighted progress. */
  readonly summaries = computed<readonly ProjectSummary[]>(() => {
    const tasks = this.state();
    const subtasksByTask = this.subtasks.groupedByTask();

    return this.projects.projects().map((project) => {
      // Leaves report their own numbers; containers roll up their subtree.
      const scope = new Set(subtreeIds(this.projects.projects(), project.id));
      const progress = summarizeWorkspaceProgress(
        tasks.filter((task) => scope.has(task.projectId)),
        subtasksByTask,
      );

      return {
        project,
        tasks: progress.total,
        done: progress.done,
        points: progress.totalPoints,
        donePoints: progress.donePoints,
        percent: progress.percent,
      };
    });
  });

  /** Loads the persisted board. Called once during application bootstrap. */
  hydrate(): void {
    this.state.set(this.loadBoardUseCase.execute());
  }

  /** HU-021: short unit label of a project (`pts` / `h`). */
  unitOf(projectId: string): 'pts' | 'h' {
    const project = this.projects.projects().find((candidate) => candidate.id === projectId);
    return project ? projectUnit(project) : 'pts';
  }

  /** HU-021: measurement of the owning project, for estimate normalisation. */
  private measurementOf(projectId: string): Measurement {
    return (
      this.projects.projects().find((candidate) => candidate.id === projectId)?.measurement ??
      'points'
    );
  }

  addTask(status: TaskStatus, draft: TaskDraft): boolean {
    const projectId = this.projects.activeId();
    if (!projectId || this.projects.isContainer(projectId)) {
      return false;
    }

    const next = this.addTaskUseCase.execute(
      this.state(),
      projectId,
      status,
      draft,
      this.measurementOf(projectId),
    );
    if (next === this.state()) {
      return false;
    }

    this.commit(next);
    const task = next[next.length - 1];
    this.activity.record({
      projectId,
      type: 'task.created',
      subject: task.title,
      details: describeTaskCreated(task, this.unitOf(projectId)),
    });

    return true;
  }

  updateTask(taskId: string, draft: TaskDraft): boolean {
    const before = this.find(taskId);
    const next = before
      ? this.updateTaskUseCase.execute(
          this.state(),
          taskId,
          draft,
          this.measurementOf(before.projectId),
        )
      : this.state();
    if (!before || next === this.state()) {
      return false;
    }

    const after = next.find((task) => task.id === taskId);
    if (!after) {
      return false;
    }

    this.commit(next);

    const details = describeTaskUpdated(before, after, this.unitOf(after.projectId));
    if (details.length) {
      this.activity.record({
        projectId: after.projectId,
        type: 'task.updated',
        subject: after.title,
        details,
      });
    }

    return true;
  }

  deleteTask(taskId: string): boolean {
    const before = this.find(taskId);
    if (!before) {
      return false;
    }

    const next = this.deleteTaskUseCase.execute(this.state(), taskId);
    if (next === this.state()) {
      return false;
    }

    this.commit(next);
    this.subtasks.removeForTask(taskId);
    this.taskResults.removeForTask(taskId);
    this.activity.record({
      projectId: before.projectId,
      type: 'task.deleted',
      subject: before.title,
      details: describeTaskDeleted(before, this.unitOf(before.projectId)),
    });

    return true;
  }

  moveTask(taskId: string, status: TaskStatus, index: number): boolean {
    const before = this.find(taskId);
    if (!before) {
      return false;
    }

    const next = this.moveTaskUseCase.execute(
      this.state(),
      before.projectId,
      taskId,
      status,
      index,
    );
    if (next === this.state()) {
      return false;
    }

    const after = next.find((task) => task.id === taskId);
    if (!after) {
      return false;
    }

    this.commit(next);
    this.activity.record({
      projectId: after.projectId,
      type: 'task.moved',
      subject: after.title,
      details: describeTaskMoved(before, after, index),
    });

    return true;
  }

  /**
   * Moves several tasks to another project (used when a project with tasks
   * gains its first subproject). Records one entry per task in both the
   * source and the destination project timelines.
   */
  moveTasksToProject(taskIds: readonly string[], targetProjectId: string): boolean {
    const result = this.moveTasksUseCase.execute(
      this.state(),
      taskIds,
      targetProjectId,
      this.projects.projects(),
    );
    if (!result || !result.moved.length) {
      return false;
    }

    this.commit(result.tasks);
    this.taskResults.reassignProject(taskIds, targetProjectId);
    const titleOf = (projectId: string): string =>
      this.projects.projects().find((project) => project.id === projectId)?.title ?? '—';

    for (const { task, fromProjectId } of result.moved) {
      // One entry in the destination timeline, one in the source.
      this.activity.record({
        projectId: targetProjectId,
        type: 'task.moved',
        subject: task.title,
        details: [{ label: 'Project', from: '', to: titleOf(fromProjectId) }],
      });
      this.activity.record({
        projectId: fromProjectId,
        type: 'task.moved',
        subject: task.title,
        details: [{ label: 'Project', from: titleOf(targetProjectId), to: '' }],
      });
    }

    return true;
  }

  /**
   * HU-020: appends validated imported tasks and their subtasks, persisting
   * both, without recording per-task activity (one summary entry instead).
   */
  applyImport(tasks: readonly Task[], subtasks: readonly Subtask[]): void {
    this.commit([...this.state(), ...tasks]);
    this.subtasks.appendMany(subtasks);
  }

  /** Ids of the tasks that live directly in a project (containers have none). */
  taskIdsOf(projectId: string): readonly string[] {
    return this.state()
      .filter((task) => task.projectId === projectId)
      .map((task) => task.id);
  }

  /**
   * Impact of deleting a project subtree (HU-009), for the confirmation
   * dialog. `null` when the project does not exist.
   */
  planProjectDeletion(projectId: string): DeleteProjectPlan | null {
    return this.deleteProjectUseCase.plan(this.deletionInput(projectId));
  }

  /**
   * Deletes a project and its whole subtree with explicit cascade:
   * tasks, subtasks (+ binaries), notes (+ binaries), activity and the
   * project rows themselves.
   *
   * The `project.deleted` entry is recorded BEFORE pruning, on the nearest
   * surviving ancestor's timeline (a root deletion falls back to the first
   * surviving root, so the deletion stays traceable at workspace level).
   */
  deleteProject(projectId: string): boolean {
    const result = this.deleteProjectUseCase.execute(this.deletionInput(projectId));
    if (!result) {
      return false;
    }

    const plan = result.plan;

    // 1. Trace the deletion in a surviving timeline before pruning the subtree.
    const traceProjectId = plan.survivingAncestorId ?? plan.fallbackProjectId;
    if (traceProjectId) {
      this.activity.record({
        projectId: traceProjectId,
        type: 'project.deleted',
        subject: plan.title,
        details: describeProjectDeleted(plan.impact),
      });
    }

    // 2. Tasks of the subtree + their subtasks and binaries.
    const scope = new Set(plan.projectIds);
    const doomedTasks = this.state().filter((task) => scope.has(task.projectId));
    if (doomedTasks.length) {
      this.commit(this.state().filter((task) => !scope.has(task.projectId)));
      this.subtasks.removeForTasks(doomedTasks.map((task) => task.id));
      this.taskResults.removeForTasks(doomedTasks.map((task) => task.id));
    }

    // 3. Notes of the subtree + their binaries.
    this.notes.removeForProjects(plan.projectIds);

    // 4. Subtree activity timeline.
    this.activity.removeAllForProjects(plan.projectIds);

    // 5. Project rows, persistence and selection fallback.
    this.projects.applyDeletion(plan);

    return true;
  }

  private deletionInput(projectId: string): DeleteProjectInput {
    return {
      projects: this.projects.projects(),
      tasks: this.state(),
      subtasks: this.subtasks.subtasks(),
      notes: this.notes.notes(),
      projectId,
    };
  }

  private find(taskId: string): Task | undefined {
    return this.state().find((task) => task.id === taskId);
  }

  private commit(tasks: readonly Task[]): void {
    this.state.set(tasks);
    this.saveBoardUseCase.execute(tasks);
  }
}
