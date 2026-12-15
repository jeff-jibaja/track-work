import {
  ApplicationConfig,
  Provider,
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
import { ActivityRepository } from './domain/ports/activity.repository';
import { AiSettingsRepository } from './domain/ports/ai-settings.repository';
import { AlertRepository } from './domain/ports/alert.repository';
import { AgentConfigRepository } from './domain/ports/agent-config.repository';
import { AiSuggestionPort } from './domain/ports/ai-suggestion.port';
import { ProjectTaskSuggestionPort } from './domain/ports/project-task-suggestion.port';
import { HttpProjectTaskAdapter } from './infrastructure/ai/http-project-task.adapter';
import { AttachmentRepository } from './domain/ports/attachment.repository';
import { Clock } from './domain/ports/clock.port';
import { IdGenerator } from './domain/ports/id-generator.port';
import { NoteRepository } from './domain/ports/note.repository';
import { ProjectRepository } from './domain/ports/project.repository';
import { SubtaskRepository } from './domain/ports/subtask.repository';
import { TaskResultRepository } from './domain/ports/task-result.repository';
import { TaskRepository } from './domain/ports/task-repository.port';
import { WorkspacePreferences } from './domain/ports/workspace-preferences.port';
import { HttpAiSuggestionAdapter } from './infrastructure/ai/http-ai-suggestion.adapter';
import { desktopBridge } from './infrastructure/desktop/desktop-bridge';
import { DesktopMigrationService } from './infrastructure/desktop/desktop-migration.service';
import { IpcActivityRepository } from './infrastructure/desktop/ipc-activity.repository';
import { IpcAiSettingsRepository } from './infrastructure/desktop/ipc-ai-settings.repository';
import { IpcAlertRepository } from './infrastructure/desktop/ipc-alert.repository';
import { IpcAgentConfigRepository } from './infrastructure/desktop/ipc-agent-config.repository';
import { IpcAttachmentRepository } from './infrastructure/desktop/ipc-attachment.repository';
import { IpcNoteRepository } from './infrastructure/desktop/ipc-note.repository';
import { IpcProjectRepository } from './infrastructure/desktop/ipc-project.repository';
import { IpcSubtaskRepository } from './infrastructure/desktop/ipc-subtask.repository';
import { IpcTaskResultRepository } from './infrastructure/desktop/ipc-task-result.repository';
import { IpcTaskRepository } from './infrastructure/desktop/ipc-task.repository';
import { IpcWorkspacePreferences } from './infrastructure/desktop/ipc-workspace-preferences';
import { CryptoIdGenerator } from './infrastructure/id/crypto-id.generator';
import { IndexedDbAttachmentRepository } from './infrastructure/persistence/indexed-db-attachment.repository';
import { LocalStorageActivityRepository } from './infrastructure/persistence/local-storage-activity.repository';
import { LocalStorageAiSettingsRepository } from './infrastructure/persistence/local-storage-ai-settings.repository';
import { LocalStorageAlertRepository } from './infrastructure/persistence/local-storage-alert.repository';
import { LocalStorageAgentConfigRepository } from './infrastructure/persistence/local-storage-agent-config.repository';
import { LocalStorageNoteRepository } from './infrastructure/persistence/local-storage-note.repository';
import { LocalStorageProjectRepository } from './infrastructure/persistence/local-storage-project.repository';
import { LocalStorageSubtaskRepository } from './infrastructure/persistence/local-storage-subtask.repository';
import { LocalStorageTaskResultRepository } from './infrastructure/persistence/local-storage-task-result.repository';
import { LocalStorageTaskRepository } from './infrastructure/persistence/local-storage-task.repository';
import { LocalStorageWorkspacePreferences } from './infrastructure/preferences/local-storage-workspace-preferences';
import { SystemClock } from './infrastructure/time/system-clock';
import { routes } from './app.routes';

/**
 * Picks the desktop (encrypted SQLite over IPC) implementation when the app
 * runs inside the Electron shell, and the browser storage one otherwise.
 */
function desktopAware<T>(web: abstract new () => T, desktop: new () => T, impl: new () => T): Provider {
  return {
    provide: web,
    useFactory: () => (desktopBridge() ? inject(desktop) : inject(impl)),
  };
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),

    // Dependency inversion: the application depends on ports, not on browsers.
    desktopAware(TaskRepository, IpcTaskRepository, LocalStorageTaskRepository),
    desktopAware(ProjectRepository, IpcProjectRepository, LocalStorageProjectRepository),
    desktopAware(AlertRepository, IpcAlertRepository, LocalStorageAlertRepository),
    desktopAware(NoteRepository, IpcNoteRepository, LocalStorageNoteRepository),
    desktopAware(SubtaskRepository, IpcSubtaskRepository, LocalStorageSubtaskRepository),
    desktopAware(TaskResultRepository, IpcTaskResultRepository, LocalStorageTaskResultRepository),
    desktopAware(ActivityRepository, IpcActivityRepository, LocalStorageActivityRepository),
    desktopAware(AiSettingsRepository, IpcAiSettingsRepository, LocalStorageAiSettingsRepository),
    desktopAware(AttachmentRepository, IpcAttachmentRepository, IndexedDbAttachmentRepository),
    desktopAware(
      AgentConfigRepository,
      IpcAgentConfigRepository,
      LocalStorageAgentConfigRepository,
    ),
    desktopAware(
      WorkspacePreferences,
      IpcWorkspacePreferences,
      LocalStorageWorkspacePreferences,
    ),
    { provide: AiSuggestionPort, useClass: HttpAiSuggestionAdapter },
    {
      provide: ProjectTaskSuggestionPort,
      useClass: HttpProjectTaskAdapter,
    },
    { provide: IdGenerator, useClass: CryptoIdGenerator },
    { provide: Clock, useClass: SystemClock },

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
