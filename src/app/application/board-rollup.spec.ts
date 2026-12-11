import { TestBed } from '@angular/core/testing';
import { ActivityStore } from './activity.store';
import { BoardStore } from './board.store';
import { ProjectsStore } from './projects.store';
import { SubtasksStore } from './subtasks.store';
import { Project } from '../domain/entities/project.model';
import { Subtask } from '../domain/entities/subtask.model';
import { Task } from '../domain/entities/task.model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { ActivityEntry } from '../domain/entities/activity.model';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { ProjectRepository } from '../domain/ports/project.repository';
import { NoteRepository } from '../domain/ports/note.repository';
import { ProjectNote } from '../domain/entities/project-note.model';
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

describe('BoardStore – container roll-up', () => {
  let repository: FakeTaskRepository;
  let store: BoardStore;
  let projectsStore: ProjectsStore;

  const parent: Project = {
    id: 'parent',
    title: 'Big project',
    description: '',
    startDate: '2026-11-17',
    endDate: null,

    parentId: null,
    measurement: 'points',
    createdAt: '2026-11-17T10:00:00.000Z',
  };
  const child: Project = { ...parent, id: 'child', title: 'Sprint 1', parentId: 'parent' };
  const grandchild: Project = { ...parent, id: 'grandchild', title: 'Sprint 1a', parentId: 'child' };

  const childTasks: readonly Task[] = [
    { id: 'ca', projectId: 'child', title: 'Leaf task todo', note: '', status: 'todo', points: 2 },
    { id: 'cb', projectId: 'child', title: 'Leaf task done', note: '', status: 'done', points: 2 },
  ];
  const grandchildTasks: readonly Task[] = [
    { id: 'ga', projectId: 'grandchild', title: 'Deep task done', note: '', status: 'done', points: 6 },
  ];

  function setupHierarchy(): void {
    TestBed.resetTestingModule();
    repository = new FakeTaskRepository([...childTasks, ...grandchildTasks]);
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskRepository, useValue: repository },
        { provide: ProjectRepository, useValue: new FakeProjectRepository([parent, child, grandchild]) },
        { provide: SubtaskRepository, useValue: new FakeSubtaskRepository([]) },
        { provide: TaskResultRepository, useValue: { load: () => [], save: () => undefined } },
        { provide: ActivityRepository, useValue: new FakeActivityRepository() },
        { provide: AttachmentRepository, useValue: new FakeAttachmentRepository() },
        { provide: NoteRepository, useValue: new FakeNoteRepository() },
        { provide: WorkspacePreferences, useValue: { getActiveProjectId: () => null, setActiveProjectId: () => undefined } },
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
      ],
    });
    projectsStore = TestBed.inject(ProjectsStore);
    projectsStore.hydrate();
    TestBed.inject(SubtasksStore).hydrate();
    TestBed.inject(ActivityStore).hydrate();
    store = TestBed.inject(BoardStore);
    store.hydrate();
  }

  beforeEach(setupHierarchy);

  it('marks a project with subprojects as a container', () => {
    expect(projectsStore.isContainer('parent')).toBe(true);
    expect(projectsStore.isContainer('child')).toBe(true);
    expect(projectsStore.isContainer('grandchild')).toBe(false);
  });

  it('refuses to add tasks to a container', () => {
    projectsStore.select('parent');
    expect(store.activeIsContainer()).toBe(true);
    expect(store.addTask('todo', { title: 'Nope', note: '', points: 1 })).toBe(false);
    expect(store.projectTasks()).toEqual([]);
  });

  it('rolls the container progress up from every descendant', () => {
    projectsStore.select('parent');

    // Containers hold no own tasks; the numbers come from the whole subtree.
    expect(store.projectTasks()).toEqual([]);
    expect(store.progress().totalPoints).toBe(10);
    expect(store.progress().donePoints).toBe(8);
    expect(store.progress().percent).toBe(80);
  });

  it('summarizes leaves with their own numbers and containers with the subtree', () => {
    const byId = new Map(store.summaries().map((summary) => [summary.project.id, summary]));

    expect(byId.get('grandchild')?.percent).toBe(100);
    // 'child' is itself a container now: its % rolls up ca+cb+ga = 8/10.
    expect(byId.get('child')?.percent).toBe(80);
    expect(byId.get('child')?.tasks).toBe(3);
    expect(byId.get('parent')?.percent).toBe(80);
    expect(byId.get('parent')?.tasks).toBe(3);
  });

  it('moves the tasks of a container to a destination project', () => {
    projectsStore.select('child');

    expect(store.moveTasksToProject(['ca', 'cb'], 'grandchild')).toBe(true);
    // Relative list order is kept; the moved pair joins grandchild's column.
    expect(store.tasks().filter((task) => task.projectId === 'grandchild').map((task) => task.id))
      .toEqual(['ca', 'cb', 'ga']);
    expect(store.taskIdsOf('child')).toEqual([]);
  });
});
