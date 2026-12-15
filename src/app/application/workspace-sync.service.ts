import { Injectable, inject } from '@angular/core';
import type { WorkspaceScopePayload } from '../../../electron/bridge-model';
import { desktopBridge } from '../infrastructure/desktop/desktop-bridge';
import { IpcActivityRepository } from '../infrastructure/desktop/ipc-activity.repository';
import { IpcAlertRepository } from '../infrastructure/desktop/ipc-alert.repository';
import { IpcNoteRepository } from '../infrastructure/desktop/ipc-note.repository';
import { IpcProjectRepository } from '../infrastructure/desktop/ipc-project.repository';
import { IpcSubtaskRepository } from '../infrastructure/desktop/ipc-subtask.repository';
import { IpcTaskRepository } from '../infrastructure/desktop/ipc-task.repository';
import { IpcTaskResultRepository } from '../infrastructure/desktop/ipc-task-result.repository';
import { ActivityStore } from './activity.store';
import { AlertsStore } from './alerts.store';
import { BoardStore } from './board.store';
import { NotesStore } from './notes.store';
import { ProjectsStore } from './projects.store';
import { SubtasksStore } from './subtasks.store';
import { TaskResultsStore } from './task-results.store';

/**
 * How long to wait before re-reading, so a burst of MCP tool calls (create +
 * update + move) causes one reload instead of three.
 */
const DEBOUNCE_MS = 60;

/**
 * Keeps the open window in sync with rows written **outside** the renderer.
 *
 * The desktop repositories cache the SQLite contents in memory (their ports
 * are synchronous); an MCP tool writes straight to the database, so without
 * this service the board keeps showing the old snapshot until a restart — and
 * worse, the next renderer save would rewrite the stale list and delete the
 * externally created rows (`replaceAll` removes missing ids).
 *
 * The main process broadcasts a `workspace:changed` invalidation after every
 * MCP write; here we refresh only the affected repository caches and
 * re-hydrate their stores. Web builds never subscribe (no bridge).
 */
@Injectable({ providedIn: 'root' })
export class WorkspaceSyncService {
  private readonly taskRepository = inject(IpcTaskRepository);
  private readonly projectRepository = inject(IpcProjectRepository);
  private readonly subtaskRepository = inject(IpcSubtaskRepository);
  private readonly taskResultRepository = inject(IpcTaskResultRepository);
  private readonly noteRepository = inject(IpcNoteRepository);
  private readonly activityRepository = inject(IpcActivityRepository);
  private readonly alertRepository = inject(IpcAlertRepository);

  private readonly board = inject(BoardStore);
  private readonly projects = inject(ProjectsStore);
  private readonly subtasks = inject(SubtasksStore);
  private readonly taskResults = inject(TaskResultsStore);
  private readonly notes = inject(NotesStore);
  private readonly activity = inject(ActivityStore);
  private readonly alerts = inject(AlertsStore);

  private unsubscribe: (() => void) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending = new Set<WorkspaceScopePayload>();
  private inFlight: Promise<void> | null = null;

  /** Subscribes to the main-process invalidations (no-op in the browser). */
  start(): void {
    const bridge = desktopBridge();
    if (!bridge || this.unsubscribe) {
      return;
    }

    this.unsubscribe = bridge.workspace.onChanged((payload) => {
      for (const scope of payload.scopes) {
        this.pending.add(scope);
      }
      this.schedule();
    });
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pending.clear();
  }

  /**
   * Applies the pending invalidations right away. Public so tests (and a
   * window-focus fallback) can drain the queue without waiting for the timer.
   */
  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    if (this.inFlight) {
      await this.inFlight;
    }
    if (!this.pending.size) {
      return;
    }

    const scopes = new Set(this.pending);
    this.pending.clear();
    this.inFlight = this.apply(scopes).finally(() => {
      this.inFlight = null;
    });
    await this.inFlight;

    // A change that landed while we were reading is picked up on the next pass.
    if (this.pending.size) {
      await this.flush();
    }
  }

  private schedule(): void {
    if (this.timer !== null) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, DEBOUNCE_MS);
  }

  private async apply(scopes: ReadonlySet<WorkspaceScopePayload>): Promise<void> {
    // Projects first: task/subtask/note scopes resolve their project subtree.
    if (scopes.has('projects')) {
      await this.projectRepository.warmup();
      this.projects.hydrate();
    }
    if (scopes.has('tasks')) {
      await this.taskRepository.warmup();
      this.board.hydrate();
    }
    if (scopes.has('subtasks')) {
      await this.subtaskRepository.warmup();
      this.subtasks.hydrate();
    }
    if (scopes.has('task-results')) {
      await this.taskResultRepository.warmup();
      this.taskResults.hydrate();
    }
    if (scopes.has('notes')) {
      await this.noteRepository.warmup();
      this.notes.hydrate();
    }
    if (scopes.has('activity')) {
      await this.activityRepository.warmup();
      this.activity.hydrate();
    }
    if (scopes.has('alerts')) {
      await this.alertRepository.warmup();
      this.alerts.hydrate();
    }
  }
}
