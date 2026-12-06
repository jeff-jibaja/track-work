import { TestBed } from '@angular/core/testing';
import { NotesStore } from './notes.store';
import { ProjectsStore } from './projects.store';
import { SubtasksStore } from './subtasks.store';
import { ActivityStore } from './activity.store';
import { ProjectNote } from '../domain/entities/project-note.model';
import { Project } from '../domain/entities/project.model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { ActivityEntry } from '../domain/entities/activity.model';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { NoteRepository } from '../domain/ports/note.repository';
import { ProjectRepository } from '../domain/ports/project.repository';
import { SubtaskRepository } from '../domain/ports/subtask.repository';
import { Subtask } from '../domain/entities/subtask.model';
import { WorkspacePreferences } from '../domain/ports/workspace-preferences.port';

class FixedClock extends Clock {
  nowIso(): string {
    return '2026-11-17T10:00:00.000Z';
  }

  today(): string {
    return '2026-11-17';
  }
}

class FixedIdGenerator extends IdGenerator {
  private counter = 0;

  next(): string {
    this.counter += 1;
    return `id-${this.counter}`;
  }
}

class FakeNoteRepository extends NoteRepository {
  saved: readonly ProjectNote[] = [];

  constructor(private readonly initial: readonly ProjectNote[]) {
    super();
  }

  load(): readonly ProjectNote[] {
    return this.initial;
  }

  save(notes: readonly ProjectNote[]): void {
    this.saved = notes;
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
  load(): readonly Subtask[] {
    return [];
  }

  save(): void {}
}

class FakeActivityRepository extends ActivityRepository {
  entries: readonly ActivityEntry[] = [];

  load(): readonly ActivityEntry[] {
    return this.entries;
  }

  save(entries: readonly ActivityEntry[]): void {
    this.entries = entries;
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

const project = (id: string, parentId: string | null): Project => ({
  id,
  title: id,
  description: '',
  startDate: '2026-01-01',
  endDate: null,
  parentId,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
});

const note = (id: string, projectId: string, createdAt: string): ProjectNote => ({
  id,
  projectId,
  kind: 'text',
  title: `Note ${id}`,
  body: 'content',
  attachment: null,
  createdAt,
});

describe('NotesStore consolidation', () => {
  let store: NotesStore;
  let projectsStore: ProjectsStore;

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: NoteRepository, useValue: new FakeNoteRepository([
          note('n-root', 'root', '2026-01-01T09:00:00.000Z'),
          note('n-child', 'child', '2026-02-01T09:00:00.000Z'),
          note('n-unrelated', 'other', '2026-03-01T09:00:00.000Z'),
        ]) },
        { provide: ProjectRepository, useValue: new FakeProjectRepository([
          project('root', null),
          project('child', 'root'),
          project('other', null),
        ]) },
        { provide: SubtaskRepository, useValue: new FakeSubtaskRepository() },
        { provide: ActivityRepository, useValue: new FakeActivityRepository() },
        { provide: AttachmentRepository, useValue: new FakeAttachmentRepository() },
        { provide: WorkspacePreferences, useValue: { getActiveProjectId: () => null, setActiveProjectId: () => undefined } },
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
      ],
    });

    projectsStore = TestBed.inject(ProjectsStore);
    projectsStore.hydrate();
    TestBed.inject(ActivityStore).hydrate();
    store = TestBed.inject(NotesStore);
    store.hydrate();
  });

  it('consolidates own notes plus every ancestor note', () => {
    const ancestors = projectsStore.ancestorsOf('child');
    const ids = ['child', ...ancestors.map((ancestor) => ancestor.id)];

    const consolidated = store.notesForScope(ids);

    expect(consolidated.map((entry) => entry.id)).toEqual(['n-child', 'n-root']);
  });

  it('consolidates only the requested scope, excluding other branches', () => {
    expect(store.notesForScope(['other']).map((entry) => entry.id)).toEqual(['n-unrelated']);
  });

  it('keeps the newest note first inside the scope', () => {
    const consolidated = store.notesForScope(['child', 'root']);
    expect(consolidated[0]['createdAt'] > consolidated[1]['createdAt']).toBe(true);
  });

  it('keeps own notes unchanged for root projects', () => {
    expect(store.notesFor('root').map((entry) => entry.id)).toEqual(['n-root']);
  });
});
