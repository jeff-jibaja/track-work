import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { BoardStore } from '../../../../application/board.store';
import { AlertsStore } from '../../../../application/alerts.store';
import { AgentRunStore } from '../../../../application/agent-run.store';
import { SubtasksStore } from '../../../../application/subtasks.store';
import { ProjectsStore } from '../../../../application/projects.store';
import { ACCENT_STATUS } from '../../../../domain/entities/board-column.model';
import { Project, ProjectDraft } from '../../../../domain/entities/project.model';
import { isContainer, validateReparent } from '../../../../domain/entities/project-tree.model';
import {
  DEFAULT_TASK_POINTS,
  Task,
  TaskDraft,
  TaskStatus,
} from '../../../../domain/entities/task.model';
import { AiSettingsModalComponent } from '../../ai/components/ai-settings-modal/ai-settings-modal';
import { ProjectAiSuggestionsModalComponent } from '../../ai/components/project-ai-suggestions-modal/project-ai-suggestions-modal';
import { ProjectAiSuggestionsStore } from '../../../../application/project-ai-suggestions.store';
import { DeleteProjectModalComponent } from '../../projects/components/delete-project-modal/delete-project-modal';
import { MoveTasksModalComponent } from '../../projects/components/move-tasks-modal/move-tasks-modal';
import { ProjectFormModalComponent } from '../../projects/components/project-form-modal/project-form-modal';
import { ProjectHeaderComponent } from '../../projects/components/project-header/project-header';
import {
  ProjectHubModalComponent,
  ProjectHubNavigation,
} from '../../projects/components/project-hub-modal/project-hub-modal';
import {
  ProjectNotesRequest,
  ProjectReparentRequest,
  ProjectSidebarComponent,
} from '../../projects/components/project-sidebar/project-sidebar';
import { TaskDetailModalComponent } from '../../subtasks/components/task-detail-modal/task-detail-modal';
import { ProjectAlertsModalComponent } from '../../alerts/components/project-alerts-modal/project-alerts-modal';
import { desktopBridge } from '../../../../infrastructure/desktop/desktop-bridge';
import { AgentActivityDockComponent } from '../../agent/components/agent-activity-dock/agent-activity-dock';
import { AgentRunModalComponent } from '../../agent/components/agent-run-modal/agent-run-modal';
import { Subtask } from '../../../../domain/entities/subtask.model';
import { ThemeSelectorComponent } from '../../../shared/ui/theme-selector/theme-selector';
import { BoardColumnComponent } from '../components/board-column/board-column';
import { BoardHeroComponent } from '../components/board-hero/board-hero';
import { TaskCardComponent, TaskDragStart } from '../components/task-card/task-card';
import { BoardDragService } from '../services/board-drag.service';
import { BoardKeyboardMoveService } from '../services/board-keyboard-move.service';

type ProjectFormMode = 'create' | 'edit';

/** Which project form is open, and (on create) the parent if it is a subproject. */
interface ProjectFormState {
  readonly mode: ProjectFormMode;
  readonly parentId: string | null;
}

/** The pending task move before a project becomes a container. */
interface PendingMove {
  /** `create`: first subproject just created; `reparent`: dragged into place. */
  readonly mode: 'create' | 'reparent';
  readonly source: Project;
  readonly created: Project;
}

/** HU-023: an existing agent run reopened from the activity dock. */
interface AgentRunView {
  readonly runId: string;
  readonly project: Project | null;
  readonly task: Task | null;
  readonly subtask: Subtask | null;
}

/**
 * Board page: composition root of the feature.
 * Owns purely visual state (which card is being edited, which modal is open)
 * and delegates every data change to the application stores.
 */
@Component({
  selector: 'app-board-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BoardHeroComponent,
    BoardColumnComponent,
    TaskCardComponent,
    ProjectSidebarComponent,
    ProjectHeaderComponent,
    ProjectFormModalComponent,
    ProjectHubModalComponent,
    MoveTasksModalComponent,
    DeleteProjectModalComponent,
    TaskDetailModalComponent,
    ProjectAlertsModalComponent,
    AiSettingsModalComponent,
    ProjectAiSuggestionsModalComponent,
    ThemeSelectorComponent,
    AgentActivityDockComponent,
    AgentRunModalComponent,
  ],
  providers: [BoardDragService, BoardKeyboardMoveService],
  templateUrl: './board-page.html',
  styleUrl: './board-page.css',
  host: { '[class.board-page--dragging]': 'drag.isDragging()' },
})
export class BoardPage {
  protected readonly store = inject(BoardStore);
  protected readonly projects = inject(ProjectsStore);
  private readonly alerts = inject(AlertsStore);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly drag = inject(BoardDragService);
  protected readonly keyboardMove = inject(BoardKeyboardMoveService);
  private readonly aiSuggestions = inject(ProjectAiSuggestionsStore);
  /** HU-023: background agent runs. */
  private readonly agentRuns = inject(AgentRunStore);
  private readonly subtasks = inject(SubtasksStore);
  protected readonly agentRunView = signal<AgentRunView | null>(null);

  /** HU-018: opens the suggestions panel and starts gathering context. */
  protected openAiSuggestions(): void {
    this.aiSuggestionsOpen.set(true);
    void this.aiSuggestions.open();
  }

  /** Swaps to the settings modal when no model is configured yet. */
  protected openAiSettingsFromSuggestions(): void {
    this.aiSuggestions.reset();
    this.aiSuggestionsOpen.set(false);
    this.aiSettingsOpen.set(true);
  }

  protected readonly accentStatus = ACCENT_STATUS;

  protected readonly editingId = signal<string | null>(null);
  protected readonly draft = signal<Task | null>(null);

  protected readonly projectForm = signal<ProjectFormState | null>(null);
  protected readonly pendingMove = signal<PendingMove | null>(null);
  protected readonly hubProjectId = signal<string | null>(null);
  protected readonly hubNavigation = signal<ProjectHubNavigation>({
    scope: 'context',
    filter: 'all',
    requestId: 0,
  });
  protected readonly deletingProjectId = signal<string | null>(null);
  protected readonly detailTaskId = signal<string | null>(null);
  protected readonly aiSettingsOpen = signal(false);
  protected readonly aiSuggestionsOpen = signal(false);
  protected readonly alertsOpen = signal(false);
  /** Alert a notification pointed at; highlighted while the modal is open. */
  protected readonly focusedAlertId = signal<string | null>(null);

  /** The modal only renders while it is open and a project is selected. */
  protected readonly alertsProject = computed(() =>
    this.alertsOpen() ? this.projects.activeProject() : null,
  );

  constructor() {
    // A clicked notification reveals the alert it came from.
    const bridge = desktopBridge();
    const unsubscribe = bridge?.alerts.onOpen(({ projectId, alertId }) => {
      this.projects.select(projectId);
      this.detailTaskId.set(null);
      this.focusedAlertId.set(alertId);
      this.alertsOpen.set(true);
    });
    // The widget asks to reveal a project when the main window is restored.
    const unsubscribeWidget = bridge?.widget.onOpenProject((projectId) => {
      this.projects.select(projectId);
      this.detailTaskId.set(null);
      this.focusedAlertId.set(null);
      this.alertsOpen.set(false);
    });
    this.destroyRef.onDestroy(() => {
      unsubscribe?.();
      unsubscribeWidget?.();
    });
  }

  private hubNavigationRequestId = 0;

  protected readonly hubProject = computed(() => {
    const projectId = this.hubProjectId();
    return projectId
      ? (this.projects.projects().find((project) => project.id === projectId) ?? null)
      : null;
  });

  /** Project shown preloaded in the form (edit mode) or parent draft context. */
  protected readonly formProject = computed<Project | null>(() => {
    const state = this.projectForm();
    if (state?.mode !== 'edit') {
      return null;
    }
    const projectId = this.projects.activeId();
    return projectId
      ? (this.projects.projects().find((project) => project.id === projectId) ?? null)
      : null;
  });

  protected readonly formParent = computed<Project | null>(() => {
    const state = this.projectForm();
    if (!state || state.mode !== 'create' || !state.parentId) {
      return null;
    }
    return this.projects.projects().find((project) => project.id === state.parentId) ?? null;
  });

  protected readonly activeParentTitle = computed(() => {
    const projectId = this.projects.activeId();
    return projectId ? (this.projects.parentOf(projectId)?.title ?? null) : null;
  });

  /** Leaf projects, newest subproject first; used as move destinations. */
  protected readonly moveDestinations = computed<readonly Project[]>(() => {
    const pending = this.pendingMove();
    if (!pending) {
      return [];
    }

    const all = this.projects.projects();
    const leaves = all.filter((project) => !isContainer(all, project.id));
    const others = leaves.filter(
      (project) => project.id !== pending.created.id && project.id !== pending.source.id,
    );
    return leaves.some((project) => project.id === pending.created.id)
      ? [pending.created, ...others]
      : others;
  });

  protected readonly detailTask = computed(() => {
    const taskId = this.detailTaskId();
    return taskId ? (this.store.tasks().find((task) => task.id === taskId) ?? null) : null;
  });

  /** Plan for the confirmation dialog of the project pending deletion. */
  protected readonly deletionPlan = computed(() => {
    const projectId = this.deletingProjectId();
    return projectId ? this.store.planProjectDeletion(projectId) : null;
  });

  protected selectProject(projectId: string): void {
    this.projects.select(projectId);
    this.editingId.set(null);
    this.draft.set(null);
    this.detailTaskId.set(null);
  }

  protected openCreateProject(): void {
    this.projectForm.set({ mode: 'create', parentId: null });
  }

  protected openCreateSubproject(parentId: string): void {
    this.projectForm.set({ mode: 'create', parentId });
  }

  protected openEditProject(): void {
    if (this.projects.activeProject()) {
      this.projectForm.set({ mode: 'edit', parentId: null });
    }
  }

  protected saveProject(draft: ProjectDraft): void {
    const state = this.projectForm();

    if (state?.mode === 'create') {
      const created = this.projects.create(draft);
      if (!created) {
        return;
      }
      this.projectForm.set(null);

      // First subproject of a project that holds tasks: the parent becomes a
      // container, so its tasks need a new home before the flow is over.
      const parentId = created.parentId;
      if (parentId) {
        const parent = this.projects.projects().find((project) => project.id === parentId);
        if (parent && this.store.taskIdsOf(parent.id).length > 0) {
          this.pendingMove.set({ mode: 'create', source: parent, created });
        }
      }
      return;
    }

    if (state?.mode === 'edit') {
      const projectId = this.projects.activeId();
      if (projectId && this.projects.update(projectId, draft)) {
        this.projectForm.set(null);
      }
    }
  }

  /**
   * Drag or move-dialog request: nests a project under another one, extracts
   * it to the root, or starts the task-move flow when the destination still
   * holds its own tasks and would become a container.
   */
  protected requestReparent(request: ProjectReparentRequest): void {
    const projects = this.projects.projects();
    if (!validateReparent(projects, request.projectId, request.parentId).ok) {
      return;
    }

    const moved = projects.find((project) => project.id === request.projectId);
    if (!moved) {
      return;
    }
    if (!request.parentId) {
      this.projects.reparent(moved.id, null);
      return;
    }

    const parent = projects.find((project) => project.id === request.parentId);
    if (!parent) {
      return;
    }
    if (this.store.taskIdsOf(parent.id).length > 0) {
      this.pendingMove.set({ mode: 'reparent', source: parent, created: moved });
      return;
    }
    this.projects.reparent(moved.id, parent.id);
  }

  protected confirmMove(destinationId: string): void {
    const pending = this.pendingMove();
    if (!pending) {
      return;
    }

    if (pending.mode === 'reparent') {
      if (!this.projects.reparent(pending.created.id, pending.source.id)) {
        this.pendingMove.set(null);
        return;
      }
    }
    const taskIds = this.store.taskIdsOf(pending.source.id);
    if (taskIds.length) {
      this.store.moveTasksToProject(taskIds, destinationId);
    }
    this.pendingMove.set(null);
  }

  /** Cancels the flow: rolls a just-created subproject back, or drops the move. */
  protected cancelMove(): void {
    const pending = this.pendingMove();
    if (!pending) {
      return;
    }

    if (pending.mode === 'create') {
      this.projects.discard(pending.created.id);
    }
    this.pendingMove.set(null);
  }

  protected openProjectHub(projectId: string): void {
    this.projects.select(projectId);
    this.detailTaskId.set(null);
    this.hubNavigation.set({
      scope: 'context',
      filter: 'all',
      requestId: ++this.hubNavigationRequestId,
    });
    this.hubProjectId.set(projectId);
  }

  protected openProjectNotes(request: ProjectNotesRequest): void {
    this.projects.select(request.projectId);
    this.detailTaskId.set(null);
    this.hubNavigation.set({
      scope: 'subtree',
      filter: request.filter,
      requestId: ++this.hubNavigationRequestId,
    });
    this.hubProjectId.set(request.projectId);
  }

  protected requestDeleteProject(projectId: string): void {
    this.deletingProjectId.set(projectId);
  }

  protected cancelDeleteProject(): void {
    this.deletingProjectId.set(null);
  }

  protected confirmDeleteProject(): void {
    const projectId = this.deletingProjectId();
    if (projectId && this.store.deleteProject(projectId)) {
      // Alerts are not part of the board's cascade; drop them with the project.
      this.alerts.removeForProject(projectId);
      this.deletingProjectId.set(null);
      this.closeAlerts();
    }
  }

  protected openActiveHub(): void {
    const projectId = this.projects.activeId();
    if (projectId) {
      this.openProjectHub(projectId);
    }
  }

  protected openAlerts(): void {
    if (!this.projects.activeProject()) {
      return;
    }
    this.focusedAlertId.set(null);
    this.alertsOpen.set(true);
  }

  protected closeAlerts(): void {
    this.alertsOpen.set(false);
    this.focusedAlertId.set(null);
  }

  protected openDetail(taskId: string): void {
    this.editingId.set(null);
    this.draft.set(null);
    this.detailTaskId.set(taskId);
  }

  /**
   * HU-023: opens an existing (possibly background) run. Entities are resolved
   * best-effort: a deleted task still lets the run be reviewed and closed out
   * because the run carries its own target snapshot.
   */
  protected openAgentRunView(runId: string): void {
    const run = this.agentRuns.run(runId);
    if (!run) {
      return;
    }
    const project =
      this.projects.projects().find((candidate) => candidate.id === run.target.projectId) ??
      null;
    const task = run.target.taskId
      ? (this.store.tasks().find((candidate) => candidate.id === run.target.taskId) ?? null)
      : null;
    const subtask = run.target.subtaskId
      ? (this.subtasks.subtasks().find((candidate) => candidate.id === run.target.subtaskId) ?? null)
      : null;
    this.agentRunView.set({ runId, project, task, subtask });
  }

  protected startDraft(status: TaskStatus): void {
    if (this.store.activeIsContainer()) {
      return;
    }
    this.editingId.set(null);
    this.draft.set({
      id: 'draft',
      projectId: '',
      title: '',
      note: '',
      status,
      points: DEFAULT_TASK_POINTS,
    });
  }

  protected startEdit(taskId: string): void {
    this.draft.set(null);
    this.editingId.set(taskId);
  }

  protected cancelEdit(): void {
    this.editingId.set(null);
  }

  protected cancelDraft(): void {
    this.draft.set(null);
  }

  protected saveDraft(draft: TaskDraft): void {
    const target = this.draft();
    if (target && this.store.addTask(target.status, draft)) {
      this.draft.set(null);
    }
  }

  protected saveEdit(taskId: string, draft: TaskDraft): void {
    if (this.store.updateTask(taskId, draft)) {
      this.editingId.set(null);
    }
  }

  protected deleteTask(taskId: string): void {
    if (this.store.deleteTask(taskId)) {
      if (this.editingId() === taskId) {
        this.editingId.set(null);
      }
      if (this.detailTaskId() === taskId) {
        this.detailTaskId.set(null);
      }
    }
  }

  protected startDrag(event: TaskDragStart, task: Task): void {
    if (this.editingId() || this.draft()) {
      return;
    }
    this.drag.start(event.event, task, event.element);
  }
}
