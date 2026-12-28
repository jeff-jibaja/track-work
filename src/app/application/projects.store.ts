import { computed, inject, Injectable, signal } from '@angular/core';
import {
  Project,
  ProjectDraft,
} from '../domain/entities/project.model';
import {
  ancestorIds,
  childIds,
  isContainer as isContainerProject,
} from '../domain/entities/project-tree.model';
import { ProjectRepository } from '../domain/ports/project.repository';
import { WorkspacePreferences } from '../domain/ports/workspace-preferences.port';
import { ActivityStore } from './activity.store';
import { describeProjectCreated, describeProjectUpdated } from './describe-changes';
import { DeleteProjectPlan } from './use-cases/delete-project.use-case';
import { CreateProjectUseCase } from './use-cases/create-project.use-case';
import { UpdateProjectUseCase } from './use-cases/update-project.use-case';

/**
 * Projects of the workspace. The active project drives which tasks the board
 * shows; the choice is persisted so the app reopens where the user left off.
 */
@Injectable({ providedIn: 'root' })
export class ProjectsStore {
  private readonly repository = inject(ProjectRepository);
  private readonly preferences = inject(WorkspacePreferences);
  private readonly activity = inject(ActivityStore);
  private readonly createProject = inject(CreateProjectUseCase);
  private readonly updateProject = inject(UpdateProjectUseCase);

  private readonly state = signal<readonly Project[]>([]);
  private readonly activeIdState = signal<string | null>(null);

  readonly projects = this.state.asReadonly();

  readonly activeProject = computed<Project | null>(() => {
    const projects = this.state();
    return (
      projects.find((project) => project.id === this.activeIdState()) ?? projects[0] ?? null
    );
  });

  readonly activeId = computed(() => this.activeProject()?.id ?? null);

  /** Whether the project holds subprojects, i.e. it is a container node. */
  isContainer(projectId: string): boolean {
    return isContainerProject(this.state(), projectId);
  }

  /** Direct children of a project, in list order. */
  childrenOf(projectId: string): readonly Project[] {
    const ids = new Set(childIds(this.state(), projectId));
    return this.state().filter((project) => ids.has(project.id));
  }

  /** Parent project, or `null` for roots and unknown ids. */
  parentOf(projectId: string): Project | null {
    const project = this.state().find((candidate) => candidate.id === projectId);
    if (!project?.parentId) {
      return null;
    }
    return this.state().find((candidate) => candidate.id === project.parentId) ?? null;
  }

  /** Chain of ancestors from the direct parent up to the root. */
  ancestorsOf(projectId: string): readonly Project[] {
    const ids = ancestorIds(this.state(), projectId);
    return ids
      .map((id) => this.state().find((project) => project.id === id))
      .filter((project): project is Project => project !== undefined);
  }

  hydrate(): void {
    const projects = this.repository.load();
    this.state.set(projects);

    const preferred = this.preferences.getActiveProjectId();
    const active =
      projects.find((project) => project.id === preferred)?.id ?? projects[0]?.id ?? null;

    this.activeIdState.set(active);
    if (active) {
      this.preferences.setActiveProjectId(active);
    }
  }

  select(projectId: string): void {
    if (!this.state().some((project) => project.id === projectId)) {
      return;
    }

    this.activeIdState.set(projectId);
    this.preferences.setActiveProjectId(projectId);
  }

  create(draft: ProjectDraft): Project | null {
    const result = this.createProject.execute(this.state(), draft);
    if (!result) {
      return null;
    }

    this.state.set(result.projects);
    this.repository.save(result.projects);
    this.select(result.project.id);
    this.activity.record({
      projectId: result.project.id,
      type: 'project.created',
      subject: result.project.title,
      details: describeProjectCreated(result.project, result.projects),
    });

    return result.project;
  }

  /**
   * Rolls back the creation of a project that has no meaning on its own, used
   * when the "first subproject of a project with tasks" flow is cancelled and
   * the just-created subproject must disappear again.
   */
  discard(projectId: string): void {
    const next = this.state().filter((project) => project.id !== projectId);
    if (next.length === this.state().length) {
      return;
    }

    this.state.set(next);
    this.repository.save(next);
    this.activity.removeAllFor(projectId);
  }

  update(projectId: string, draft: ProjectDraft): boolean {
    const before = this.state().find((project) => project.id === projectId);
    const next = this.updateProject.execute(this.state(), projectId, draft);
    if (!before || next === this.state()) {
      return false;
    }

    const after = next.find((project) => project.id === projectId);
    if (!after) {
      return false;
    }

    this.state.set(next);
    this.repository.save(next);

    const details = describeProjectUpdated(before, after, next);
    if (details.length) {
      this.activity.record({
        projectId,
        type: 'project.updated',
        subject: after.title,
        details,
      });
    }

    return true;
  }

  /**
   * Moves a project under a new parent, or to the root when `parentId` is
   * null, keeping its other fields untouched. Validation lives in the update
   * use case: cycles, unknown parents and subprojects outside the new
   * parent's date window are rejected and leave the workspace unchanged.
   */
  reparent(projectId: string, parentId: string | null): boolean {
    const project = this.state().find((candidate) => candidate.id === projectId);
    if (!project) {
      return false;
    }

    return this.update(projectId, {
      title: project.title,
      description: project.description,
      startDate: project.startDate,
      endDate: project.endDate,
      parentId,
      measurement: project.measurement,
    });
  }

  /**
   * Applies a cascade deletion plan (HU-009): removes the subtree rows,
   * persists and moves selection to the closest surviving ancestor (or first
   * root) so no removed id stays active. Tasks/subtasks/notes/activity are
   * pruned by the caller (`BoardStore.deleteProject`) before this runs.
   */
  applyDeletion(plan: DeleteProjectPlan): boolean {
    const doomed = new Set(plan.projectIds);
    const next = this.state().filter((project) => !doomed.has(project.id));
    if (next.length === this.state().length) {
      return false;
    }

    this.state.set(next);
    this.repository.save(next);
    // Desktop backend: single SQLite transaction with FK cascade (no-op on web).
    void this.repository.deleteProjects(plan.projectIds).catch(() => undefined);

    const activeId = this.activeIdState();
    if (activeId !== null && doomed.has(activeId)) {
      if (plan.fallbackProjectId) {
        this.select(plan.fallbackProjectId);
      } else {
        // Workspace left empty: no active id until a project is created.
        this.activeIdState.set(null);
      }
    }

    return true;
  }
}
