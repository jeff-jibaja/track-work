import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { ThemeStore } from './application/theme.store';
import { ActivityStore } from './application/activity.store';
import { AiSettingsStore } from './application/ai-settings.store';
import { AlertReminderService } from './application/alert-reminder.service';
import { AlertsStore } from './application/alerts.store';
import { BoardStore } from './application/board.store';
import { NotesStore } from './application/notes.store';
import { ProjectsStore } from './application/projects.store';
import { SubtasksStore } from './application/subtasks.store';
import { TaskResultsStore } from './application/task-results.store';
import { WorkspaceSyncService } from './application/workspace-sync.service';
import { DesktopMigrationService } from './infrastructure/desktop/desktop-migration.service';
import { IpcProjectRepository } from './infrastructure/desktop/ipc-project.repository';
import { IpcAlertRepository } from './infrastructure/desktop/ipc-alert.repository';
import { IpcTaskRepository } from './infrastructure/desktop/ipc-task.repository';
import { IpcTaskResultRepository } from './infrastructure/desktop/ipc-task-result.repository';
import { IpcSubtaskRepository } from './infrastructure/desktop/ipc-subtask.repository';
import { IpcNoteRepository } from './infrastructure/desktop/ipc-note.repository';
import { IpcActivityRepository } from './infrastructure/desktop/ipc-activity.repository';
import { IpcAiSettingsRepository } from './infrastructure/desktop/ipc-ai-settings.repository';
import { IpcWorkspacePreferences } from './infrastructure/desktop/ipc-workspace-preferences';
import { desktopBridge } from './infrastructure/desktop/desktop-bridge';
import { workspaceProviders } from './app.providers';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    ...workspaceProviders,

    // Everything is ready before the first render, so there is no empty flash.
    // ALL inject() calls happen BEFORE the first await: once the initializer
    // awaits, the injection context is gone (NG0203) — and on desktop we do
    // await (migration + IPC warmups).
    provideAppInitializer(async () => {
      const bridge = desktopBridge();
      const activityStore = inject(ActivityStore);
      const themeStore = inject(ThemeStore);
      const projectsStore = inject(ProjectsStore);
      const alertsStore = inject(AlertsStore);
      const alertReminders = inject(AlertReminderService);
      const subtasksStore = inject(SubtasksStore);
      const taskResultsStore = inject(TaskResultsStore);
      const notesStore = inject(NotesStore);
      const boardStore = inject(BoardStore);
      const aiSettingsStore = inject(AiSettingsStore);
      const workspaceSync = inject(WorkspaceSyncService);
      const migrationService = inject(DesktopMigrationService);
      // Sequential and projects-first: tasks/subtasks/notes/activity all carry
      // a project FK, and seeding writes must land in order (see IPC warmups).
      const ipcWarmups = [
        inject(IpcProjectRepository),
        inject(IpcAlertRepository),
        inject(IpcTaskRepository),
        inject(IpcTaskResultRepository),
        inject(IpcSubtaskRepository),
        inject(IpcNoteRepository),
        inject(IpcActivityRepository),
        inject(IpcAiSettingsRepository),
        inject(IpcWorkspacePreferences),
      ].map((repository) => repository.warmup?.() ?? Promise.resolve());

      if (bridge) {
        // First run: import the web storage into SQLite, then warm the caches
        // the synchronous ports read from.
        await migrationService.runIfNeeded();
        for (const warmup of ipcWarmups) {
          await warmup;
        }
      }

      activityStore.hydrate();
      // Applies the persisted (or system) theme to the root element before
      // the first render; theme-boot.js already painted the right palette,
      // this just syncs the store with it.
      themeStore.init();
      projectsStore.hydrate();
      alertsStore.hydrate();
      subtasksStore.hydrate();
      notesStore.hydrate();
      boardStore.hydrate();
      taskResultsStore.hydrate();
      aiSettingsStore.hydrate();

      // External writers (MCP tools) invalidate the cached rows; keep the
      // window live instead of requiring a restart. Desktop only (no-op web).
      workspaceSync.start();

      // Reminder loop: the main process ticks, the rules live in the domain.
      alertReminders.start();
    }),
  ],
};
