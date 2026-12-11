import { TestBed } from '@angular/core/testing';
import { ActivityStore } from '../../../../application/activity.store';
import { BoardStore } from '../../../../application/board.store';
import { ProjectsStore } from '../../../../application/projects.store';
import { SubtasksStore } from '../../../../application/subtasks.store';
import { DEFAULT_PROJECT_ID, Project } from '../../../../domain/entities/project.model';
import { Task } from '../../../../domain/entities/task.model';
import { ActivityRepository } from '../../../../domain/ports/activity.repository';
import { ActivityEntry } from '../../../../domain/entities/activity.model';
import { AttachmentRepository } from '../../../../domain/ports/attachment.repository';
import { Clock } from '../../../../domain/ports/clock.port';
import { IdGenerator } from '../../../../domain/ports/id-generator.port';
import { NoteRepository } from '../../../../domain/ports/note.repository';
import { ProjectNote } from '../../../../domain/entities/project-note.model';
import { ProjectRepository } from '../../../../domain/ports/project.repository';
import { Subtask } from '../../../../domain/entities/subtask.model';
import { SubtaskRepository } from '../../../../domain/ports/subtask.repository';
import { TaskResultRepository } from '../../../../domain/ports/task-result.repository';
import { TaskRepository } from '../../../../domain/ports/task-repository.port';
import { WorkspacePreferences } from '../../../../domain/ports/workspace-preferences.port';
import { BoardKeyboardMoveService } from './board-keyboard-move.service';

class FakeTaskRepository extends TaskRepository {
  constructor(private readonly initial: readonly Task[]) {
    super();
  }

  load(): readonly Task[] {
    return this.initial;
  }

  save(): void {}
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
  load(): readonly Subtask[] {
    return [];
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

class FixedIdGenerator extends IdGenerator {
  next(): string {
    return 'generated-id';
  }
}

class FixedClock extends Clock {
  nowIso(): string {
    return '2026-11-17T10:00:00.000Z';
  }

  today(): string {
    return '2026-11-17';
  }
}

const project: Project = {
  id: DEFAULT_PROJECT_ID,
  title: 'Launch sprint',
  description: '',
  startDate: '2026-11-17',
  endDate: null,
  parentId: null,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
};

function task(id: string, status: Task['status']): Task {
  return { id, projectId: DEFAULT_PROJECT_ID, title: `Task ${id}`, note: '', status, points: 1 };
}

describe('BoardKeyboardMoveService – keyboard alternative to drag & drop', () => {
  let store: BoardStore;
  let service: BoardKeyboardMoveService;

  function setupBoard(initial: readonly Task[]): void {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskRepository, useValue: new FakeTaskRepository(initial) },
        { provide: ProjectRepository, useValue: new FakeProjectRepository([project]) },
        { provide: SubtaskRepository, useValue: new FakeSubtaskRepository() },
        { provide: TaskResultRepository, useValue: { load: () => [], save: () => undefined } },
        { provide: ActivityRepository, useValue: new FakeActivityRepository() },
        { provide: AttachmentRepository, useValue: new FakeAttachmentRepository() },
        { provide: NoteRepository, useValue: new FakeNoteRepository() },
        {
          provide: WorkspacePreferences,
          useValue: { getActiveProjectId: () => null, setActiveProjectId: () => undefined },
        },
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
        BoardKeyboardMoveService,
      ],
    });
    TestBed.inject(ProjectsStore).hydrate();
    TestBed.inject(SubtasksStore).hydrate();
    TestBed.inject(ActivityStore).hydrate();
    store = TestBed.inject(BoardStore);
    store.hydrate();
    service = TestBed.inject(BoardKeyboardMoveService);
  }

  it('moves a task to the next column keeping its relative position', () => {
    setupBoard([task('a', 'todo'), task('b', 'todo'), task('c', 'progress')]);

    expect(service.move(store.tasks()[0], 1)).toBe(true);

    const progress = store.columns().find((column) => column.id === 'progress');
    expect(progress?.tasks.map((candidate) => candidate.id)).toEqual(['a', 'c']);
    expect(service.announcement()).toContain('moved to In progress');
    expect(service.announcement()).toContain('position 1 of 2');
  });

  it('moves a task to the previous column, clamping to the target length', () => {
    setupBoard([task('a', 'todo'), task('b', 'progress'), task('c', 'progress')]);

    // 'c' sits at index 1 in progress but todo only holds one task: clamp to 1.
    expect(service.move(store.tasks()[2], -1)).toBe(true);

    const todo = store.columns().find((column) => column.id === 'todo');
    expect(todo?.tasks.map((candidate) => candidate.id)).toEqual(['a', 'c']);
    expect(service.announcement()).toContain('position 2 of 2');
  });

  it('refuses to move left of the first column and announces it', () => {
    setupBoard([task('a', 'todo')]);
    const before = store.tasks();

    expect(service.move(store.tasks()[0], -1)).toBe(false);
    expect(store.tasks()).toEqual(before);
    expect(service.announcement()).toContain('already in the first column');
  });

  it('refuses to move right of the last column and announces it', () => {
    setupBoard([task('a', 'done')]);

    expect(service.move(store.tasks()[0], 1)).toBe(false);
    expect(service.announcement()).toContain('already in the last column');
  });

  it('announces untitled tasks instead of an empty name', () => {
    setupBoard([{ ...task('a', 'todo'), title: ' ' }]);

    expect(service.move(store.tasks()[0], 1)).toBe(true);
    expect(service.announcement()).toContain('"Untitled task" moved to In progress');
  });
});
