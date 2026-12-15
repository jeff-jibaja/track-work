/**
 * Workspace backup: export the whole workspace to a single JSON file and
 * import it back, replacing everything (HU-010).
 *
 * The format (`track-work-backup`, version 1) holds every entity plus the
 * binary attachments as base64. Validation happens before anything is
 * overwritten, so a corrupt file can never destroy the current workspace.
 *
 * On the web everything runs in the renderer through the storage ports.
 * Inside Electron the import is applied by the main process in one SQLite
 * transaction (`backup:import` IPC); export still runs in the renderer and
 * only downloads the resulting file.
 */

import { inject, Injectable, signal } from '@angular/core';
import { AiSettings, DEFAULT_AI_SETTINGS } from '../domain/entities/ai-settings.model';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { AiSettingsRepository } from '../domain/ports/ai-settings.repository';
import { AlertRepository } from '../domain/ports/alert.repository';
import { NoteRepository } from '../domain/ports/note.repository';
import { ProjectRepository } from '../domain/ports/project.repository';
import { SubtaskRepository } from '../domain/ports/subtask.repository';
import { TaskResultRepository } from '../domain/ports/task-result.repository';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { ActivityStore } from './activity.store';
import { AiSettingsStore } from './ai-settings.store';
import { AlertsStore } from './alerts.store';
import { assembleBackup, BackupAttachment, ImportResult, validateBackup, WorkspaceBackup } from './backup.model';
import { BoardStore } from './board.store';
import { NotesStore } from './notes.store';
import { ProjectsStore } from './projects.store';
import { SubtasksStore } from './subtasks.store';
import { TaskResultsStore } from './task-results.store';
import { desktopBridge } from '../infrastructure/desktop/desktop-bridge';
import { subtaskAttachmentKey } from '../domain/entities/subtask.model';
import { WorkspaceBackupPayload } from '../../../electron/bridge-model';

/** Reads a blob as base64 (data-url header stripped). */
function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1]);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read attachment.'));
    reader.readAsDataURL(blob);
  });
}

/** Base64 string back to a blob. */
function base64ToBlob(data: string, mimeType: string): Blob {
  const clean = data.replace(/^data:[^;]+;base64,/, '');
  const bytes = Uint8Array.from(atob(clean), (character) => character.charCodeAt(0));
  return new Blob([bytes], { type: mimeType });
}

@Injectable({ providedIn: 'root' })
export class BackupStore {
  private readonly bridge = desktopBridge();
  private readonly taskRepository = inject(TaskRepository);
  private readonly projectRepository = inject(ProjectRepository);
  private readonly subtaskRepository = inject(SubtaskRepository);
  private readonly taskResultRepository = inject(TaskResultRepository);
  private readonly noteRepository = inject(NoteRepository);
  private readonly activityRepository = inject(ActivityRepository);
  private readonly alertRepository = inject(AlertRepository);
  private readonly aiSettingsRepository = inject(AiSettingsRepository);
  private readonly attachmentRepository = inject(AttachmentRepository);

  private readonly boardStore = inject(BoardStore);
  private readonly projectsStore = inject(ProjectsStore);
  private readonly subtasksStore = inject(SubtasksStore);
  private readonly taskResultsStore = inject(TaskResultsStore);
  private readonly notesStore = inject(NotesStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly alertsStore = inject(AlertsStore);
  private readonly aiSettingsStore = inject(AiSettingsStore);

  readonly importing = signal(false);
  readonly error = signal<string | null>(null);
  readonly message = signal<string>('');

  /** Exports every entity plus attachment binaries into one backup object. */
  async exportWorkspace(): Promise<WorkspaceBackup | null> {
    this.importing.set(true);
    this.error.set(null);

    try {
      const allProjects = this.projectRepository.load();
      const allTasks = this.taskRepository.load();
      const allSubtasks = this.subtaskRepository.load();
      const allTaskResults = this.taskResultRepository.load();
      const allNotes = this.noteRepository.load();
      const allActivity = this.activityRepository.load();
      const allAlerts = this.alertRepository.load();
      const allAiSettings = (await this.aiSettingsRepository.load()) ?? DEFAULT_AI_SETTINGS;

      const attachments: BackupAttachment[] = [];

      for (const note of allNotes) {
        if (note.attachment) {
          const blob = await this.attachmentRepository.load(note.id);
          if (blob) {
            attachments.push({
              key: note.id,
              fileName: note.attachment.fileName,
              mimeType: note.attachment.mimeType,
              size: note.attachment.size,
              data: await readBlobAsBase64(blob),
            });
          }
        }
      }

      for (const subtask of allSubtasks) {
        for (const attachment of subtask.attachments) {
          const key = subtaskAttachmentKey(subtask.id, attachment.id);
          const blob = await this.attachmentRepository.load(key);
          if (blob) {
            attachments.push({
              key,
              fileName: attachment.fileName,
              mimeType: attachment.mimeType,
              size: attachment.size,
              data: await readBlobAsBase64(blob),
            });
          }
        }
      }

      return assembleBackup({
        projects: allProjects,
        tasks: allTasks,
        subtasks: allSubtasks,
        taskResults: allTaskResults,
        notes: allNotes,
        activity: allActivity,
        alerts: allAlerts,
        aiSettings: allAiSettings,
        attachments,
      });
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Export failed.');
      return null;
    } finally {
      this.importing.set(false);
    }
  }

  /**
   * Imports a backup file: validates it, replaces the whole workspace and
   * re-hydrates the stores. Returns `{ dataReplaced: true }` on desktop so
   * the caller can reload the window (the IPC stores cache in memory).
   */
  async importWorkspace(file: File): Promise<ImportResult> {
    this.importing.set(true);
    this.error.set(null);

    try {
      const text = await readFileAsText(file);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return this.fail('The file is not valid JSON.');
      }

      const validation = validateBackup(parsed);
      if (!validation.ok) {
        return this.fail(validation.error);
      }

      const backup = validation.backup;

      if (this.bridge) {
        const result = await this.bridge.backup.import(backup as unknown as WorkspaceBackupPayload);
        if (!result.ok) {
          return this.fail(result.error ?? 'Import failed.');
        }
        this.hydrateStores();
        this.selectFirstRoot();
        this.message.set(
          `Imported ${backup.projects.length} projects, ${backup.tasks.length} tasks, ` +
            `${backup.subtasks.length} subtasks, ${backup.notes.length} notes.`,
        );
        return { ok: true, counts: countsOf(backup), dataReplaced: true };
      }

      // Web path: write through the local storage repositories.
      if (typeof this.attachmentRepository.clearAttachments === 'function') {
        await this.attachmentRepository.clearAttachments();
      }

      this.projectRepository.save(backup.projects);
      this.taskRepository.save(backup.tasks);
      this.subtaskRepository.save(backup.subtasks);
      this.taskResultRepository.save(backup.taskResults);
      this.noteRepository.save(backup.notes);
      this.activityRepository.save(backup.activity);
      this.alertRepository.save(backup.alerts ?? []);
      this.aiSettingsRepository.save(backup.aiSettings);

      for (const attachment of backup.attachments) {
        await this.attachmentRepository.save(
          attachment.key,
          base64ToBlob(attachment.data, attachment.mimeType),
        );
      }

      this.hydrateStores();
      this.selectFirstRoot();

      this.message.set(
        `Imported ${backup.projects.length} projects, ${backup.tasks.length} tasks, ` +
          `${backup.subtasks.length} subtasks, ${backup.notes.length} notes.`,
      );
      return { ok: true, counts: countsOf(backup), dataReplaced: false };
    } catch (error) {
      return this.fail(error instanceof Error ? error.message : 'Import failed.');
    } finally {
      this.importing.set(false);
    }
  }

  private fail(message: string): ImportResult {
    this.error.set(message);
    return { ok: false, error: message };
  }

  private hydrateStores(): void {
    this.activityStore.hydrate();
    this.projectsStore.hydrate();
    this.alertsStore.hydrate();
    this.subtasksStore.hydrate();
    this.taskResultsStore.hydrate();
    this.notesStore.hydrate();
    this.boardStore.hydrate();
    this.aiSettingsStore.hydrate();
  }

  private selectFirstRoot(): void {
    const first = this.projectsStore.projects()[0]?.id ?? null;
    if (first !== null) {
      this.projectsStore.select(first);
    }
    // With no projects the board shows nothing; ProjectsStore.hydrate() already
    // cleared the active id when the list is empty.
  }
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file.'));
    reader.readAsText(file);
  });
}

function countsOf(backup: WorkspaceBackup): ImportResult['counts'] {
  return {
    projects: backup.projects.length,
    tasks: backup.tasks.length,
    subtasks: backup.subtasks.length,
    taskResults: backup.taskResults.length,
    notes: backup.notes.length,
    alerts: (backup.alerts ?? []).length,
  };
}
