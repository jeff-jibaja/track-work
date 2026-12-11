import { TestBed } from '@angular/core/testing';
import { ImportedTask, TaskImportResult } from './task-import.model';
import { TaskImportStore } from './task-import.store';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { ActivityEntry } from '../domain/entities/activity.model';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { NoteRepository } from '../domain/ports/note.repository';
import { ProjectRepository } from '../domain/ports/project.repository';
import { ProjectNote } from '../domain/entities/project-note.model';
import { Project } from '../domain/entities/project.model';
import { Subtask } from '../domain/entities/subtask.model';
import { SubtaskRepository } from '../domain/ports/subtask.repository';
import { TaskResultRepository } from '../domain/ports/task-result.repository';
import { Task } from '../domain/entities/task.model';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { Clock } from '../domain/ports/clock.port';
import { WorkspacePreferences, ThemeMode } from '../domain/ports/workspace-preferences.port';

class FakeTaskRepository extends TaskRepository {
  saved: readonly Task[] = [];

  load(): readonly Task[] {
    return [];
  }

  save(tasks: readonly Task[]): void {
    this.saved = tasks;
  }
}

class FakeSubtaskRepository extends SubtaskRepository {
  saved: readonly Subtask[] = [];

  load(): readonly Subtask[] {
    return [];
  }

  save(subtasks: readonly Subtask[]): void {
    this.saved = subtasks;
  }
}

class FakeAttachmentRepository extends AttachmentRepository {
  save(): Promise<void> {
    return Promise.resolve();
  }

  load(): Promise<Blob | null> {
    return Promise.resolve(null);
  }

  remove(): Promise<void> {
    return Promise.resolve();
  }
}

class FakeNoteRepository extends NoteRepository {
  load(): readonly ProjectNote[] {
    return [];
  }

  save(): void {}
}

class FakeProjectRepository extends ProjectRepository {
  load(): readonly Project[] {
    return [];
  }

  save(): void {}
}

class RecordingActivityRepository extends ActivityRepository {
  readonly entries: ActivityEntry[] = [];

  load(): readonly ActivityEntry[] {
    return this.entries;
  }

  save(entries: readonly ActivityEntry[]): void {
    this.entries.push(...entries);
  }
}

class FakePreferences extends WorkspacePreferences {
  activeProjectId: string | null = null;
  theme: ThemeMode = 'system';

  getActiveProjectId(): string | null {
    return this.activeProjectId;
  }

  setActiveProjectId(projectId: string): void {
    this.activeProjectId = projectId;
  }

  getTheme(): ThemeMode {
    return this.theme;
  }

  setTheme(mode: ThemeMode): void {
    this.theme = mode;
  }
}

const importedTask: ImportedTask = {
  title: 'Imported A',
  note: '',
  points: 3,
  status: 'todo',
  subtasks: [{ title: 'A1', points: 2, category: 'qa' }],
};

const validResult: TaskImportResult = { ok: true, tasks: [importedTask] };

const pointsProject: Project = {
  id: 'p1',
  title: 'Points project',
  description: '',
  startDate: '2026-01-01',
  endDate: null,
  parentId: null,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
};

const hoursProject: Project = { ...pointsProject, id: 'p2', measurement: 'hours' };

describe('TaskImportStore', () => {
  let store: TaskImportStore;
  let tasksRepo: FakeTaskRepository;
  let subtasksRepo: FakeSubtaskRepository;
  let activityRepo: RecordingActivityRepository;

  beforeEach(() => {
    tasksRepo = new FakeTaskRepository();
    subtasksRepo = new FakeSubtaskRepository();
    activityRepo = new RecordingActivityRepository();

    TestBed.configureTestingModule({
      providers: [
        { provide: TaskRepository, useValue: tasksRepo },
        { provide: SubtaskRepository, useValue: subtasksRepo },
        { provide: TaskResultRepository, useValue: { load: () => [], save: () => undefined } },
        { provide: ProjectRepository, useValue: new FakeProjectRepository() },
        { provide: NoteRepository, useValue: new FakeNoteRepository() },
        { provide: ActivityRepository, useValue: activityRepo },
        { provide: AttachmentRepository, useValue: new FakeAttachmentRepository() },
        { provide: WorkspacePreferences, useValue: new FakePreferences() },
        { provide: IdGenerator, useValue: { next: () => 'generated' } },
        { provide: Clock, useValue: { nowIso: () => '2026-11-19T10:00:00.000Z' } },
      ],
    });
    store = TestBed.inject(TaskImportStore);
  });

  it('applyImported appends the tasks and subtasks and persists both repos', () => {
    store.applyImported([importedTask], 'tasks-template.xlsx', pointsProject);

    expect(tasksRepo.saved.map((task) => task.title)).toEqual(['Imported A']);
    expect(subtasksRepo.saved.map((subtask) => subtask.title)).toEqual(['A1']);
    expect(subtasksRepo.saved[0].taskId).toBe(tasksRepo.saved[0].id);
    expect(subtasksRepo.saved[0].position).toBe(0);
    expect(subtasksRepo.saved[0].status).toBe('todo');
  });

  it('applyImported records exactly one summary activity entry with the counts', () => {
    store.applyImported([importedTask], 'tasks-template.xlsx', pointsProject);

    const importEntries = activityRepo.entries.filter((entry) => entry.type === 'task.imported');
    expect(importEntries).toHaveLength(1);
    expect(importEntries[0].subject).toBe('tasks-template.xlsx');
    expect(importEntries[0].details).toEqual([
      { label: 'Tasks', from: '', to: '1' },
      { label: 'Subtasks', from: '', to: '1' },
      // HU-021: total estimate reported in the project's unit.
      { label: 'Points', from: '', to: '5 pts' },
    ]);
  });

  it('applyImported labels the summary with Hours for hours projects', () => {
    store.applyImported([importedTask], 'tasks-template.xlsx', hoursProject);

    const importEntries = activityRepo.entries.filter((entry) => entry.type === 'task.imported');
    expect(importEntries).toHaveLength(1);
    expect(importEntries[0].details).toEqual([
      { label: 'Tasks', from: '', to: '1' },
      { label: 'Subtasks', from: '', to: '1' },
      { label: 'Hours', from: '', to: '5 h' },
    ]);
  });

  it('rejectedResult never touches the repositories', () => {
    const result = store.rejectedResult([{ row: 2, message: 'Title is required' }]);

    expect(result.ok).toBe(false);
    expect(result.errorCount).toBe(1);
    expect(tasksRepo.saved).toEqual([]);
    expect(subtasksRepo.saved).toEqual([]);
    expect(activityRepo.entries.filter((entry) => entry.type === 'task.imported')).toHaveLength(0);
  });

  it('analyzeFile validates a CSV file without mutating state', async () => {
    const csv = [
      'Title,Note,Points,Column,Subtask Title,Subtask Points,Subtask Category',
      'Imported A,,2,In progress,A1,1,QA',
    ].join('\n');
    const file = new File([csv], 'tasks-template.csv', { type: 'text/csv' });

    const result = await store.analyzeFile(file);

    expect(result).toEqual({
      ok: true,
      tasks: [
        {
          title: 'Imported A',
          note: '',
          points: 2,
          status: 'progress',
          subtasks: [{ title: 'A1', points: 1, category: 'qa' }],
        },
      ],
    });
    expect(tasksRepo.saved).toEqual([]);
    expect(subtasksRepo.saved).toEqual([]);
  });

  it('analyzeFile reports row errors and mutates nothing', async () => {
    const csv = 'Title,Points\nTask A,abc';
    const file = new File([csv], 'broken.csv', { type: 'text/csv' });

    const result = await store.analyzeFile(file);

    expect(result.ok).toBe(false);
    expect(tasksRepo.saved).toEqual([]);
    expect(subtasksRepo.saved).toEqual([]);
  });
});
