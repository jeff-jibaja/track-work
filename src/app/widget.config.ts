import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { ThemeStore } from './application/theme.store';
import { ActivityStore } from './application/activity.store';
import { BoardStore } from './application/board.store';
import { ProjectsStore } from './application/projects.store';
import { SubtasksStore } from './application/subtasks.store';
import { WorkspaceSyncService } from './application/workspace-sync.service';
import { IpcProjectRepository } from './infrastructure/desktop/ipc-project.repository';
import { IpcTaskRepository } from './infrastructure/desktop/ipc-task.repository';
import { IpcSubtaskRepository } from './infrastructure/desktop/ipc-subtask.repository';
import { IpcActivityRepository } from './infrastructure/desktop/ipc-activity.repository';
import { desktopBridge } from './infrastructure/desktop/desktop-bridge';
import { workspaceProviders } from './app.providers';

/**
 * Application config for the mini progress widget.
 *
 * Warms up the IPC repositories, hydrates all stores, and starts MCP live
 * updates so the widget shows fresh data while the main window is minimized.
 */
export const widgetConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    ...workspaceProviders,
    provideAppInitializer(async () => {
      // Declare ALL inject() calls before any await.
      const bridge = desktopBridge();
      const themeStore = inject(ThemeStore);
      const projectsStore = inject(ProjectsStore);
      const subtasksStore = inject(SubtasksStore);
      const boardStore = inject(BoardStore);
      const activityStore = inject(ActivityStore);
      const workspaceSync = inject(WorkspaceSyncService);
      const ipcProject = inject(IpcProjectRepository);
      const ipcTask = inject(IpcTaskRepository);
      const ipcSubtask = inject(IpcSubtaskRepository);
      const ipcActivity = inject(IpcActivityRepository);

      // Warm up IPC repositories sequentially (projects first: tasks/subtasks
      // carry a project FK).
      if (bridge) {
        await ipcProject.warmup?.();
        await ipcTask.warmup?.();
        await ipcSubtask.warmup?.();
        await ipcActivity.warmup?.();
      }

      // Hydrate stores from the now-warmed caches.
      themeStore.init();
      projectsStore.hydrate();
      subtasksStore.hydrate();
      boardStore.hydrate();
      activityStore.hydrate();

      // Start MCP live updates so the widget stays fresh while minimized.
      workspaceSync.start();
    }),
  ],
};
