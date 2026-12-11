import { TestBed } from '@angular/core/testing';
import { ActivityStore } from './activity.store';
import { BoardStore } from './board.store';
import { ProjectsStore } from './projects.store';
import { SubtasksStore } from './subtasks.store';
import { DEFAULT_PROJECT_ID, Project } from '../domain/entities/project.model';
import { Task } from '../domain/entities/task.model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { ActivityEntry } from '../domain/entities/activity.model';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { NoteRepository } from '../domain/ports/note.repository';
import { ProjectNote } from '../domain/entities/project-note.model';
import { ProjectRepository } from '../domain/ports/project.repository';
import { Subtask } from '../domain/entities/subtask.model';
import { SubtaskRepository } from '../domain/ports/subtask.repository';
import { TaskResultRepository } from '../domain/ports/task-result.repository';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { WorkspacePreferences } from '../domain/ports/workspace-preferences.port';

class FakeTaskRepository extends TaskRepository {
  saved: readonly Task[] = [];
  saveCalls = 0;

  constructor(private readonly initial: readonly Task[]) {
    super();
  }

  load(): readonly Task[] {
    return this.initial;
  }

  save(tasks: readonly Task[]): void {
    this.saved = tasks;
    this.saveCalls += 1;
  }
}

class FakeProjectRepository extends ProjectRepository {
  constructor(private readonly initial: readonly Project[]) {
    super();
  }

  load(): readonly Project[] {
    return this.initial;
  }

  save(): void {}
}

class FakeSubtaskRepository extends SubtaskRepository {
  constructor(private readonly initial: readonly Subtask[]) {
    super();
  }

  load(): readonly Subtask[] {
    return this.initial;
  }

  save(): void {}
}

class FakeActivityRepository extends ActivityRepository {
  load(): readonly ActivityEntry[] {
    return [];
  }

  save(): void {}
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

class FixedClock extends Clock {
  nowIso(): string {
    return '2026-11-17T10:00:00.000Z';
  }

  today(): string {
    return '2026-11-17';
  }
}

class FixedIdGenerator extends IdGenerator {
  next(): string {
    return 'new-task';
  }
}

const initialProject: Project = {
  id: DEFAULT_PROJECT_ID,
  title: 'Launch sprint',
  description: '',
  startDate: '2026-11-17',
  endDate: null,
  parentId: null,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
};

const initialTasks: readonly Task[] = [
  { id: 'a', projectId: DEFAULT_PROJECT_ID, title: 'Review the brief', note: '', status: 'todo', points: 1 },
  { id: 'b', projectId: DEFAULT_PROJECT_ID, title: 'Ship the page', note: 'Done early', status: 'done', points: 3 },
];

describe('BoardStore', () => {
  let repository: FakeTaskRepository;
  let store: BoardStore;

  function setupBoard(initialSubtasks: readonly Subtask[] = []): void {
    TestBed.resetTestingModule();
    repository = new FakeTaskRepository(initialTasks);
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskRepository, useValue: repository },
        { provide: ProjectRepository, useValue: new FakeProjectRepository([initialProject]) },
        { provide: SubtaskRepository, useValue: new FakeSubtaskRepository(initialSubtasks) },
        { provide: TaskResultRepository, useValue: { load: () => [], save: () => undefined } },
        { provide: ActivityRepository, useValue: new FakeActivityRepository() },
        { provide: AttachmentRepository, useValue: new FakeAttachmentRepository() },
        { provide: NoteRepository, useValue: new FakeNoteRepository() },
        { provide: WorkspacePreferences, useValue: { getActiveProjectId: () => null, setActiveProjectId: () => undefined } },
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
      ],
    });
    // Hydrate in dependency order: BoardStore reads ProjectsStore, which must
    // know the active project before any task is loaded.
    TestBed.inject(ProjectsStore).hydrate();
    TestBed.inject(SubtasksStore).hydrate();
    TestBed.inject(ActivityStore).hydrate();
    store = TestBed.inject(BoardStore);
    store.hydrate();
  }

  beforeEach(() => setupBoard());

  it('hydrates from the repository', () => {
    expect(store.tasks()).toEqual(initialTasks);
    expect(store.progress().percent).toBe(75);
    expect(store.progress().donePoints).toBe(3);
  });

  it('exposes one view per column, with tasks, count and points', () => {
    const columns = store.columns();

    expect(columns.map((column) => column.id)).toEqual(['todo', 'progress', 'done']);
    expect(columns[0].tasks.map((task) => task.id)).toEqual(['a']);
    expect(columns[0].points).toBe(1);
    expect(columns[2].count).toBe(1);
    expect(columns[2].points).toBe(3);
    expect(columns[1].accent).toBe(true);
  });

  it('persists every mutation through the repository', () => {
    expect(store.addTask('todo', { title: 'New task', note: '', points: 8 })).toBe(true);

    expect(repository.saveCalls).toBe(1);
    expect(repository.saved.map((task) => task.title)).toContain('New task');
    expect(store.progress().totalPoints).toBe(12);
  });

  it('rejects blank updates without persisting', () => {
    expect(store.updateTask('a', { title: '  ', note: '', points: 1 })).toBe(false);
    expect(repository.saveCalls).toBe(0);
    expect(store.tasks()[0].title).toBe('Review the brief');
  });

  it('reweights the daily progress when the points of a task change', () => {
    expect(store.updateTask('a', { title: 'Review the brief', note: '', points: 9 })).toBe(true);

    expect(store.progress().totalPoints).toBe(12);
    expect(store.progress().percent).toBe(25);
  });

  it('moves a task between columns', () => {
    expect(store.moveTask('a', 'done', 0)).toBe(true);

    expect(store.tasks().find((task) => task.id === 'a')?.status).toBe('done');
    expect(store.progress().percent).toBe(100);
  });

  it('deletes a task', () => {
    expect(store.deleteTask('b')).toBe(true);

    expect(store.tasks()).toHaveLength(1);
    expect(repository.saved).toHaveLength(1);
    expect(store.progress().percent).toBe(0);
  });

  it('weights the progress by subtask points when the task has subtasks', () => {
    setupBoard([
      {
        id: 's1',
        projectId: DEFAULT_PROJECT_ID,
        taskId: 'b',
        title: 'Half one',
        points: 1,
        startDate: null,
        endDate: null,
        category: 'development',
        status: 'done',
        position: 0,
        attachments: [],
        linkedNoteIds: [],
        createdAt: '2026-11-17T10:00:00.000Z',
      },
      {
        id: 's2',
        projectId: DEFAULT_PROJECT_ID,
        taskId: 'b',
        title: 'Half two',
        points: 1,
        startDate: null,
        endDate: null,
        category: 'development',
        status: 'todo',
        position: 1,
        attachments: [],
        linkedNoteIds: [],
        createdAt: '2026-11-17T10:00:00.000Z',
      },
    ]);
    const weighted = store;

    const progress = weighted.progress();
    // Task 'a' (todo, 1 pt) keeps its plain points; task 'b' is now worth its
    // two subtasks (2 pts) with only 1 done.
    expect(progress.totalPoints).toBe(3);
    expect(progress.donePoints).toBe(1);
    expect(progress.percent).toBe(33);
    // Task counts stay column based.
    expect(progress.done).toBe(1);
    // The sidebar summary uses the same weighted computation.
    expect(weighted.summaries()[0].percent).toBe(33);
    expect(weighted.summaries()[0].donePoints).toBe(1);
  });
});
