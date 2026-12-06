import { Injectable, inject } from '@angular/core';
import { subtaskAttachmentKey } from '../../domain/entities/subtask.model';
import { AttachmentRepository } from '../../domain/ports/attachment.repository';
import { ActivityRepository } from '../../domain/ports/activity.repository';
import { AiSettingsRepository } from '../../domain/ports/ai-settings.repository';
import { NoteRepository } from '../../domain/ports/note.repository';
import { ProjectRepository } from '../../domain/ports/project.repository';
import { SubtaskRepository } from '../../domain/ports/subtask.repository';
import { TaskRepository } from '../../domain/ports/task-repository.port';
import { WorkspacePreferences } from '../../domain/ports/workspace-preferences.port';
import { IndexedDbAttachmentRepository } from '../persistence/indexed-db-attachment.repository';
import { LocalStorageActivityRepository } from '../persistence/local-storage-activity.repository';
import { LocalStorageAiSettingsRepository } from '../persistence/local-storage-ai-settings.repository';
import { LocalStorageNoteRepository } from '../persistence/local-storage-note.repository';
import { LocalStorageProjectRepository } from '../persistence/local-storage-project.repository';
import { LocalStorageSubtaskRepository } from '../persistence/local-storage-subtask.repository';
import { LocalStorageTaskRepository } from '../persistence/local-storage-task.repository';
import { LocalStorageWorkspacePreferences } from '../preferences/local-storage-workspace-preferences';
import { desktopBridge } from './desktop-bridge';

/** localStorage keys that may hold data from the web build. */
const LEGACY_KEYS = [
  'today-workspace-v1',
  'track-work-projects-v1',
  'track-work-notes-v1',
  'track-work-subtasks-v1',
  'track-work-activity-v1',
  'track-work-ai-settings-v1',
  'track-work-active-project',
] as const;

/**
 * One-time import of the web storage (localStorage + IndexedDB) into the
 * encrypted SQLite database, driven through the desktop repositories. The
 * parsing/migration logic is reused from the `local-storage-*` loaders, so
 * legacy shapes keep working. After it runs, SQLite is the only source of
 * truth and the flag `meta.migrated = 1` prevents a second pass.
 */
@Injectable({ providedIn: 'root' })
export class DesktopMigrationService {
  private readonly legacyTasks = inject(LocalStorageTaskRepository);
  private readonly legacyProjects = inject(LocalStorageProjectRepository);
  private readonly legacyNotes = inject(LocalStorageNoteRepository);
  private readonly legacySubtasks = inject(LocalStorageSubtaskRepository);
  private readonly legacyActivity = inject(LocalStorageActivityRepository);
  private readonly legacyAiSettings = inject(LocalStorageAiSettingsRepository);
  private readonly legacyPreferences = inject(LocalStorageWorkspacePreferences);

  private readonly tasks = inject(TaskRepository);
  private readonly projects = inject(ProjectRepository);
  private readonly notes = inject(NoteRepository);
  private readonly subtasks = inject(SubtaskRepository);
  private readonly activity = inject(ActivityRepository);
  private readonly aiSettings = inject(AiSettingsRepository);
  private readonly preferences = inject(WorkspacePreferences);
  private readonly legacyBinaries = inject(IndexedDbAttachmentRepository);
  private readonly binaries = inject(AttachmentRepository);

  async runIfNeeded(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge || (await bridge.storage.isMigrated())) {
      return;
    }

    if (this.hasLegacyData()) {
      // Reuse the tolerant parsing of the localStorage loaders.
      const projects = this.legacyProjects.load();
      const tasks = this.legacyTasks.load();
      const subtasks = this.legacySubtasks.load();
      const notes = this.legacyNotes.load();
      const entries = this.legacyActivity.load();
      const settings = this.legacyAiSettings.load();

      // Parents first so the foreign keys are satisfiable.
      this.projects.save(projects);
      this.tasks.save(tasks);
      this.subtasks.save(subtasks);
      this.notes.save(notes);
      this.activity.save(entries);
      if (settings) {
        this.aiSettings.save(settings);
      }

      await this.migrateAttachments(notes, subtasks);

      const activeProject = this.legacyPreferences.getActiveProjectId();
      if (activeProject) {
        this.preferences.setActiveProjectId(activeProject);
      }
    }

    await bridge.storage.setMigrated();
  }

  /** True when the renderer profile carries any data from the web build. */
  private hasLegacyData(): boolean {
    try {
      return LEGACY_KEYS.some((key) => localStorage.getItem(key) !== null);
    } catch {
      return false;
    }
  }

  /** Copies every binary of the notes and subtasks into the database. */
  private async migrateAttachments(
    notes: ReturnType<NoteRepository['load']>,
    subtasks: ReturnType<SubtaskRepository['load']>,
  ): Promise<void> {
    const jobs: Array<Promise<void>> = [];

    for (const note of notes) {
      jobs.push(this.copyBinary(note.id));
    }

    for (const subtask of subtasks) {
      for (const attachment of subtask.attachments) {
        jobs.push(
          this.copyBinary(subtaskAttachmentKey(subtask.id, attachment.id)),
        );
      }
    }

    await Promise.all(jobs);
  }

  private async copyBinary(id: string): Promise<void> {
    const blob = await this.legacyBinaries.load(id);
    if (blob) {
      await this.binaries.save(id, blob);
      // The web copy stays in place until the user signs off on the desktop
      // build; it is simply ignored from now on.
    }
  }
}
