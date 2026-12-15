import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { AlertRepository } from '../domain/ports/alert.repository';
import { AiSettingsRepository } from '../domain/ports/ai-settings.repository';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { NoteRepository } from '../domain/ports/note.repository';
import { ProjectRepository } from '../domain/ports/project.repository';
import { SubtaskRepository } from '../domain/ports/subtask.repository';
import { TaskResultRepository } from '../domain/ports/task-result.repository';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { WorkspacePreferences } from '../domain/ports/workspace-preferences.port';
import { DEFAULT_AI_SETTINGS } from '../domain/entities/ai-settings.model';
import { assembleBackup, WorkspaceBackup } from './backup.model';
import { BackupStore } from './backup.store';
import { BoardStore } from './board.store';
import { NotesStore } from './notes.store';
import { ProjectsStore } from './projects.store';
import { Project } from '../domain/entities/project.model';

const project: Project = {
  id: 'p1',
  title: 'Launch sprint',
  description: '',
  startDate: '2026-11-01',
  endDate: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  parentId: null,
  measurement: 'points',
};

function makeBackup(): WorkspaceBackup {
  return assembleBackup({
    projects: [project],
    tasks: [],
    subtasks: [],
    taskResults: [],
    notes: [
      {
        id: 'n1',
        projectId: 'p1',
        kind: 'image',
        title: 'Brand board',
        body: '',
        attachment: { fileName: 'a.txt', mimeType: 'text/plain', size: 2 },
        createdAt: '2026-11-02T08:00:00.000Z',
      },
    ],
    activity: [],
    aiSettings: DEFAULT_AI_SETTINGS,
    attachments: [
      { key: 'n1', fileName: 'a.txt', mimeType: 'text/plain', size: 2, data: btoa('hi') },
    ],
  });
}

class FakeTaskRepository {
  load = vi.fn(() => []);
  save = vi.fn();
}
class FakeProjectRepository {
  load = vi.fn(() => [project]);
  save = vi.fn();
}
class FakeSubtaskRepository {
  load = vi.fn(() => []);
  save = vi.fn();
}
class FakeTaskResultRepository {
  load = vi.fn(() => []);
  save = vi.fn();
}
class FakeNoteRepository {
  load = vi.fn(() => [
    {
      id: 'n1',
      projectId: 'p1',
      kind: 'image' as const,
      title: 'Brand board',
      body: '',
      attachment: { fileName: 'a.txt', mimeType: 'text/plain', size: 2 },
      createdAt: '2026-11-02T08:00:00.000Z',
    },
  ]);
  save = vi.fn();
}
class FakeAlertRepository {
  saved: readonly unknown[] = [];
  load(): readonly unknown[] {
    return [];
  }
  save(alerts: readonly unknown[]): void {
    this.saved = alerts;
  }
}

class FakeActivityRepository {
  load = vi.fn(() => []);
  save = vi.fn();
}
class FakeAiSettingsRepository {
  load = vi.fn(() => DEFAULT_AI_SETTINGS);
  save = vi.fn();
}
class FakeAttachmentRepository {
  saved: Array<{ id: string; blob: Blob }> = [];
  async save(id: string, blob: Blob): Promise<void> {
    this.saved.push({ id, blob });
  }
  async load(): Promise<Blob | null> {
    return new Blob(['hi'], { type: 'text/plain' });
  }
  async remove(): Promise<void> {}
  async clearAttachments(): Promise<void> {}
}
class FakePreferences extends WorkspacePreferences {
  activeId: string | null = null;
  getActiveProjectId(): string | null {
    return this.activeId;
  }
  setActiveProjectId(id: string): void {
    this.activeId = id;
  }
  getTheme(): 'system' {
    return 'system';
  }
  setTheme(): void {}
}

describe('BackupStore', () => {
  let attachmentFake: FakeAttachmentRepository;
  let projectFake: FakeProjectRepository;

  beforeEach(() => {
    attachmentFake = new FakeAttachmentRepository();
    projectFake = new FakeProjectRepository();

    // Web mode: no desktop bridge, so `desktopBridge()` returns null.
    (window as unknown as { trackwork?: unknown }).trackwork = undefined;

    TestBed.overrideProvider(TaskRepository, { useValue: new FakeTaskRepository() })
      .overrideProvider(ProjectRepository, { useValue: projectFake })
      .overrideProvider(SubtaskRepository, { useValue: new FakeSubtaskRepository() })
      .overrideProvider(TaskResultRepository, { useValue: new FakeTaskResultRepository() })
      .overrideProvider(NoteRepository, { useValue: new FakeNoteRepository() })
      .overrideProvider(ActivityRepository, { useValue: new FakeActivityRepository() })
      .overrideProvider(AlertRepository, { useValue: new FakeAlertRepository() })
      .overrideProvider(AiSettingsRepository, { useValue: new FakeAiSettingsRepository() })
      .overrideProvider(AttachmentRepository, { useValue: attachmentFake })
      .overrideProvider(WorkspacePreferences, { useValue: new FakePreferences() })
      .overrideProvider(IdGenerator, { useValue: { next: () => 'test-id' } })
      .overrideProvider(Clock, {
        useValue: { nowIso: () => '2026-11-18T00:00:00.000Z', today: () => '2026-11-18' },
      });
  });

  async function store(): Promise<BackupStore> {
    return TestBed.inject(BackupStore);
  }

  it('exports the workspace with every entity and base64 attachments', async () => {
    const backup = await (await store()).exportWorkspace();
    expect(backup).not.toBeNull();
    expect(backup?.projects).toHaveLength(1);
    expect(backup?.format).toBe('track-work-backup');
    expect(backup?.attachments).toHaveLength(1);
    expect(backup?.attachments[0].data).toBe(btoa('hi'));
  });

  it('imports a valid backup: saves every repo, restores attachments and rehydrates', async () => {
    const backupStore = await store();
    const boardHydrate = vi.spyOn(TestBed.inject(BoardStore), 'hydrate');
    const projectsHydrate = vi.spyOn(TestBed.inject(ProjectsStore), 'hydrate');
    const select = vi.spyOn(TestBed.inject(ProjectsStore), 'select');

    const file = new File([JSON.stringify(makeBackup())], 'backup.json', {
      type: 'application/json',
    });
    const result = await backupStore.importWorkspace(file);

    expect(result.ok).toBe(true);
    expect(result.counts?.projects).toBe(1);
    expect(result.dataReplaced).toBe(false);

    expect(projectFake.save).toHaveBeenCalledWith([project]);
    expect(attachmentFake.saved).toHaveLength(1);
    expect(attachmentFake.saved[0].id).toBe('n1');
    expect((await attachmentFake.saved[0].blob.text())).toBe('hi');

    expect(boardHydrate).toHaveBeenCalled();
    expect(projectsHydrate).toHaveBeenCalled();
    expect(select).toHaveBeenCalledWith('p1');
  });

  it('rejects a corrupt file without touching any repository', async () => {
    const backupStore = await store();
    const file = new File(['{ not json'], 'broken.json', { type: 'application/json' });
    const result = await backupStore.importWorkspace(file);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('not valid JSON');
    expect(projectFake.save).not.toHaveBeenCalled();
  });

  it('rejects a structurally invalid backup without touching any repository', async () => {
    const backupStore = await store();
    const invalid = makeBackup();
    (invalid as unknown as { tasks: unknown[] }).tasks = [{ id: 't1' }];
    const file = new File([JSON.stringify(invalid)], 'backup.json', {
      type: 'application/json',
    });

    const result = await backupStore.importWorkspace(file);
    expect(result.ok).toBe(false);
    expect(projectFake.save).not.toHaveBeenCalled();
    expect(attachmentFake.saved).toHaveLength(0);
  });

  it('exposes the error signal on failure', async () => {
    const backupStore = await store();
    const file = new File(['{}'], 'empty.json', { type: 'application/json' });
    await backupStore.importWorkspace(file);
    expect(backupStore.error()).toContain('Unknown backup format');
  });
});
