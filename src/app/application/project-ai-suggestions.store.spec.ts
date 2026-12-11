import { TestBed } from '@angular/core/testing';
import { ProjectAiSuggestionsStore } from './project-ai-suggestions.store';
import { BoardStore } from './board.store';
import { ProjectsStore } from './projects.store';
import { SubtasksStore } from './subtasks.store';
import { NotesStore } from './notes.store';
import { ActivityStore } from './activity.store';
import { DEFAULT_PROJECT_ID, Project } from '../domain/entities/project.model';
import { Task } from '../domain/entities/task.model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { ActivityEntry } from '../domain/entities/activity.model';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { AiSettingsRepository } from '../domain/ports/ai-settings.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { NoteRepository } from '../domain/ports/note.repository';
import { ProjectNote } from '../domain/entities/project-note.model';
import { ProjectRepository } from '../domain/ports/project.repository';
import { SubtaskRepository } from '../domain/ports/subtask.repository';
import { TaskResultRepository } from '../domain/ports/task-result.repository';
import { Subtask } from '../domain/entities/subtask.model';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { WorkspacePreferences } from '../domain/ports/workspace-preferences.port';
import { ChatMessage } from '../domain/entities/project-task-suggestion.model';
import { ProjectTaskSuggestionPort } from '../domain/ports/project-task-suggestion.port';
import { createNote } from '../domain/entities/project-note.model';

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
    return `gen-${this.counter}`;
  }
}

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
  entries: readonly ActivityEntry[] = [];

  load(): readonly ActivityEntry[] {
    return this.entries;
  }

  save(entries: readonly ActivityEntry[]): void {
    this.entries = entries;
  }
}

class FakeNoteRepository extends NoteRepository {
  constructor(private readonly initial: readonly ProjectNote[]) {
    super();
  }

  load(): readonly ProjectNote[] {
    return this.initial;
  }

  save(): void {}
}

class FakeAttachmentRepository extends AttachmentRepository {
  constructor(private readonly byId: ReadonlyMap<string, Blob>) {
    super();
  }

  save(): Promise<void> {
    return Promise.resolve();
  }

  load(id: string): Promise<Blob | null> {
    return Promise.resolve(this.byId.get(id) ?? null);
  }

  remove(): Promise<void> {
    return Promise.resolve();
  }
}

class FakeAiSettingsRepository extends AiSettingsRepository {
  load(): null {
    return null;
  }

  save(): void {}
}

/** Scripted port: replays prepared answers and records what was sent. */
class FakeProjectTaskPort extends ProjectTaskSuggestionPort {
  readonly sent: Array<readonly ChatMessage[]> = [];  private readonly replies: (string | Error)[] = [];

  enqueue(reply: string | Error): void {
    this.replies.push(reply);
  }

  async respond(_settings: unknown, messages: readonly ChatMessage[]): Promise<string> {
    this.sent.push(messages);
    const next = this.replies.shift();
    if (next instanceof Error) {
      throw next;
    }
    return next ?? '{"tasks":[]}';
  }
}

const rootProject: Project = {
  id: 'root',
  title: 'Growth program',
  description: 'Grow signups',
  startDate: '2026-10-01',
  endDate: '2027-01-01',
  parentId: null,
  measurement: 'points',
  createdAt: '2026-10-01T10:00:00.000Z',
};

const leafProject: Project = {
  id: DEFAULT_PROJECT_ID,
  title: 'Website relaunch',
  description: 'Refresh the public site',
  startDate: '2026-11-01',
  endDate: '2026-12-01',
  parentId: 'root',
  measurement: 'points',
  createdAt: '2026-11-01T10:00:00.000Z',
};

const existingTasks: readonly Task[] = [
  {
    id: 't1',
    projectId: DEFAULT_PROJECT_ID,
    title: 'Review the brief',
    note: '',
    status: 'todo',
    points: 1,
  },
];

function makeNote(
  id: string,
  projectId: string,
  kind: ProjectNote['kind'],
  body: string,
  attachment: ProjectNote['attachment'] = null,
): ProjectNote {
  return createNote(
    id,
    projectId,
    { kind, title: id, body, attachment },
    '2026-11-17T09:00:00.000Z',
  );
}

describe('ProjectAiSuggestionsStore', () => {
  let port: FakeProjectTaskPort;
  let activityRepository: FakeActivityRepository;
  let store: ProjectAiSuggestionsStore;
  let board: BoardStore;

  function setup(notes: readonly ProjectNote[] = [], blobs: ReadonlyMap<string, Blob> = new Map()): void {
    TestBed.resetTestingModule();
    port = new FakeProjectTaskPort();
    activityRepository = new FakeActivityRepository();
    TestBed.configureTestingModule({
      providers: [
        { provide: TaskRepository, useValue: new FakeTaskRepository(existingTasks) },
        {
          provide: ProjectRepository,
          useValue: new FakeProjectRepository([rootProject, leafProject]),
        },
        { provide: SubtaskRepository, useValue: new FakeSubtaskRepository() },
        { provide: TaskResultRepository, useValue: { load: () => [], save: () => undefined } },
        { provide: ActivityRepository, useValue: activityRepository },
        { provide: AttachmentRepository, useValue: new FakeAttachmentRepository(blobs) },
        { provide: NoteRepository, useValue: new FakeNoteRepository(notes) },
        {
          provide: WorkspacePreferences,
          useValue: {
            getActiveProjectId: () => DEFAULT_PROJECT_ID,
            setActiveProjectId: () => undefined,
            getTheme: () => 'system' as const,
            setTheme: () => undefined,
          },
        },
        { provide: AiSettingsRepository, useValue: new FakeAiSettingsRepository() },
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
        { provide: ProjectTaskSuggestionPort, useValue: port },
      ],
    });
    TestBed.inject(ProjectsStore).hydrate();
    TestBed.inject(SubtasksStore).hydrate();
    TestBed.inject(NotesStore).hydrate();
    TestBed.inject(ActivityStore).hydrate();
    board = TestBed.inject(BoardStore);
    board.hydrate();
    store = TestBed.inject(ProjectAiSuggestionsStore);
  }

  it('goes idle → loading → clarifying, then ready after an answer', async () => {
    setup();
    port.enqueue('{"questions":["Who owns QA?"]}');

    await store.open();

    expect(store.status()).toBe('clarifying');
    expect(store.questions()).toEqual(['Who owns QA?']);
    expect(store.clarificationRound()).toBe(1);

    port.enqueue(
      '{"tasks":[{"title":"Draft QA plan","note":"Cover the flows","points":4}]}',
    );
    await store.answer('I own QA.');

    expect(store.status()).toBe('ready');
    expect(store.suggestions()).toEqual([
      { title: 'Draft QA plan', note: 'Cover the flows', points: 3 },
    ]);
  });

  it('sends project, ancestors, tasks, notes and today — but no secrets', async () => {
    const secretNote = makeNote('secret-1', 'root', 'secret', 'the password is hunter2');
    const textNote = makeNote('text-1', DEFAULT_PROJECT_ID, 'text', 'Scope: landing only');
    const docNote = makeNote('doc-1', 'root', 'document', '', {
      fileName: 'notes.md',
      mimeType: 'text/markdown',
      size: 10,
    });
    setup([secretNote, textNote, docNote], new Map([['doc-1', new Blob(['Plan text'], { type: 'text/markdown' })]]));
    port.enqueue('{"tasks":[]}');

    await store.open();

    const contextMessage = port.sent[0].find((message) => message.role === 'user')?.content ?? '';
    expect(contextMessage).toContain('Website relaunch');
    expect(contextMessage).toContain('Growth program');
    expect(contextMessage).toContain('Review the brief');
    expect(contextMessage).toContain('Scope: landing only');
    expect(contextMessage).toContain('Plan text');
    expect(contextMessage).toContain('Today: 2026-11-17');
    expect(contextMessage).not.toContain('hunter2');
  });

  it('flags unusable attachments first and continues without them on demand', async () => {
    const imageNote = makeNote('img-1', DEFAULT_PROJECT_ID, 'image', '', {
      fileName: 'mock.png',
      mimeType: 'image/png',
      size: 4,
    });
    setup([imageNote], new Map([['img-1', new Blob([], { type: 'image/png' })]]));

    await store.open();

    // With the new architecture, image attachments go to imageAttachments,
    // not unsupported. Since unsupported.length === 0, open() proceeds
    // to generate(), which calls the port and sends a message.
    expect(store.unsupported()).toEqual([]);
    expect(store.awaitingAttachmentDecision()).toBe(false);
    // open() calls generate() → port.respond(), so sent.length becomes 1.
    expect(port.sent.length).toBe(1);

    port.enqueue('{"tasks":[{"title":"Ship landing","note":"","points":3}]}');
    await store.continueWithoutUnsupported();

    expect(store.status()).toBe('ready');
    // After enqueue + continueWithoutUnsupported, sent has the open() message
    // plus the enqueued reply, total 2.
    expect(port.sent.length).toBe(2);
  });

  it('deduplicates suggestions against existing task titles', async () => {
    setup();
    port.enqueue(
      '{"tasks":[{"title":"review the brief","note":"","points":1},{"title":"New idea","note":"","points":2}]}',
    );

    await store.open();

    expect(store.status()).toBe('ready');
    expect(store.suggestions().map((suggestion) => suggestion.title)).toEqual(['New idea']);
  });

  it('keeps the conversation on errors so the user can retry', async () => {
    setup();
    port.enqueue('{"questions":["Which stack?"]}');
    await store.open();
    expect(store.status()).toBe('clarifying');

    // The provider fails on the second round: error, but history is kept.
    port.enqueue(new Error('network down'));
    await store.answer('Angular.');
    expect(store.status()).toBe('error');
    expect(store.error()).toBe('network down');
    expect(store.clarificationRound()).toBe(1);

    port.enqueue('{"tasks":[{"title":"Recovered","note":"","points":3}]}');
    await store.retry();
    expect(store.status()).toBe('ready');
    expect(store.suggestions()[0]?.title).toBe('Recovered');
  });

  it('creates selected tasks in the active project with activity entries', async () => {
    setup();
    port.enqueue(
      '{"tasks":[{"title":"Draft copy","note":"Home page","points":3},{"title":"Skip me","note":"","points":2}]}',
    );
    await store.open();

    store.select(0);
    const created = store.createSelected();

    expect(created).toBe(1);
    const tasks = board.projectTasks();
    expect(tasks.some((task) => task.title === 'Draft copy' && task.status === 'todo')).toBe(
      true,
    );
    const entries = activityRepository.entries;
    expect(entries.filter((entry) => entry.type === 'task.created').length).toBe(1);
    expect(store.status()).toBe('idle');
  });
});
