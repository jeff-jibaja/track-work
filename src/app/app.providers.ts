import { Provider, inject } from '@angular/core';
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

/**
 * Picks the desktop (encrypted SQLite over IPC) implementation when the app
 * runs inside the Electron shell, and the browser storage one otherwise.
 */
function desktopAware<T>(
  web: abstract new () => T,
  desktop: new () => T,
  impl: new () => T,
): Provider {
  return {
    provide: web,
    useFactory: () => (desktopBridge() ? inject(desktop) : inject(impl)),
  };
}

/** Shared providers for both the main app and the widget. */
export const workspaceProviders: readonly Provider[] = [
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
  desktopAware(AgentConfigRepository, IpcAgentConfigRepository, LocalStorageAgentConfigRepository),
  desktopAware(WorkspacePreferences, IpcWorkspacePreferences, LocalStorageWorkspacePreferences),
  { provide: AiSuggestionPort, useClass: HttpAiSuggestionAdapter },
  {
    provide: ProjectTaskSuggestionPort,
    useClass: HttpProjectTaskAdapter,
  },
  { provide: IdGenerator, useClass: CryptoIdGenerator },
  { provide: Clock, useClass: SystemClock },
];
