import { TestBed } from '@angular/core/testing';
import { ActivityEntry } from '../domain/entities/activity.model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { ProjectNote } from '../domain/entities/project-note.model';
import { Project } from '../domain/entities/project.model';
import { NoteRepository } from '../domain/ports/note.repository';
import { ProjectRepository } from '../domain/ports/project.repository';
import { Subtask } from '../domain/entities/subtask.model';
import { SubtaskRepository } from '../domain/ports/subtask.repository';
import { TaskResultRepository } from '../domain/ports/task-result.repository';
import { Task } from '../domain/entities/task.model';
import { TaskRepository } from '../domain/ports/task-repository.port';
import {
  ThemeMode,
  WorkspacePreferences,
} from '../domain/ports/workspace-preferences.port';
import { ActivityStore } from './activity.store';
import { BoardStore } from './board.store';
import { NotesStore } from './notes.store';
import { ProjectsStore } from './projects.store';
import { SubtasksStore } from './subtasks.store';

class FakeTaskRepository extends TaskRepository {
  saved: readonly Task[] = [];
  constructor(private readonly initial: readonly Task[]) {
    super();
  }
  load(): readonly Task[] {
    return this.initial;
  }
  save(tasks: readonly Task[]): void {
    this.saved = tasks;
  }
}

class FakeProjectRepository extends ProjectRepository {
  saved: readonly Project[] = [];
  deletedIds: readonly string[] = [];
  constructor(private readonly initial: readonly Project[]) {
    super();
  }
  load(): readonly Project[] {
    return this.initial;
  }
  save(projects: readonly Project[]): void {
    this.saved = projects;
  }
  override deleteProjects(projectIds: readonly string[]): Promise<void> {
    this.deletedIds = [...this.deletedIds, ...projectIds];
    return Promise.resolve();
  }
}

class FakeSubtaskRepository extends SubtaskRepository {
  saved: readonly Subtask[] = [];
  constructor(private readonly initial: readonly Subtask[]) {
    super();
  }
  load(): readonly Subtask[] {
    return this.initial;
  }
  save(subtasks: readonly Subtask[]): void {
    this.saved = subtasks;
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

class FakeActivityRepository extends ActivityRepository {
  /** Snapshots in call order, to assert the entry is written before pruning. */
  history: readonly (readonly ActivityEntry[])[] = [];
  constructor(private readonly initial: readonly ActivityEntry[]) {
    super();
  }
  load(): readonly ActivityEntry[] {
    return this.initial;
  }
  save(entries: readonly ActivityEntry[]): void {
    this.history = [...this.history, entries];
  }
}

class FakeAttachmentRepository extends AttachmentRepository {
  removed: readonly string[] = [];
  save(): Promise<void> {
    return Promise.resolve();
  }
  load(): Promise<Blob | null> {
    return Promise.resolve(null);
  }
  remove(id: string): Promise<void> {
    this.removed = [...this.removed, id];
    return Promise.resolve();
  }
}

class FakePreferences extends WorkspacePreferences {
  activeId: string | null = 'root';
  theme: ThemeMode = 'system';
  getActiveProjectId(): string | null {
    return this.activeId;
  }
  setActiveProjectId(projectId: string): void {
    this.activeId = projectId;
  }
  getTheme(): ThemeMode {
    return this.theme;
  }
  setTheme(mode: ThemeMode): void {
    this.theme = mode;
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

let sequence = 0;
class SequenceIdGenerator extends IdGenerator {
  next(): string {
    sequence += 1;
    return `gen-${sequence}`;
  }
}

// Tree: root ── child ── grandchild, plus a surviving sibling root.
const projects: readonly Project[] = [
  { id: 'root', title: 'Root', description: '', startDate: '2026-11-17', endDate: null, parentId: null, measurement: 'points', createdAt: '2026-11-17T10:00:00.000Z' },
  { id: 'child', title: 'Child', description: '', startDate: '2026-11-17', endDate: null, parentId: 'root', measurement: 'points', createdAt: '2026-11-17T10:00:00.000Z' },
  { id: 'grandchild', title: 'Grandchild', description: '', startDate: '2026-11-17', endDate: null, parentId: 'child', measurement: 'points', createdAt: '2026-11-17T10:00:00.000Z' },
  { id: 'other-root', title: 'Other', description: '', startDate: '2026-11-17', endDate: null, parentId: null, measurement: 'points', createdAt: '2026-11-17T10:00:00.000Z' },
];

const tasks: readonly Task[] = [
  { id: 't1', projectId: 'root', title: 'Root task', note: '', status: 'todo', points: 1 },
  { id: 't2', projectId: 'grandchild', title: 'Deep task', note: '', status: 'todo', points: 2 },
  { id: 't3', projectId: 'other-root', title: 'Surviving task', note: '', status: 'todo', points: 1 },
];

const subtasks: readonly Subtask[] = [
  {
    id: 's1', projectId: 'root', taskId: 't1', title: 'S1', points: 1, startDate: null,
    endDate: null, category: 'development', status: 'todo', position: 0,
    attachments: [{ id: 'att-1', fileName: 'a.png', mimeType: 'image/png', size: 10 }],
    linkedNoteIds: [], createdAt: '2026-11-17T10:00:00.000Z',
  },
  {
    id: 's2', projectId: 'grandchild', taskId: 't2', title: 'S2', points: 1, startDate: null,
    endDate: null, category: 'development', status: 'todo', position: 0,
    attachments: [], linkedNoteIds: [], createdAt: '2026-11-17T10:00:00.000Z',
  },
  {
    id: 's3', projectId: 'other-root', taskId: 't3', title: 'S3', points: 1, startDate: null,
    endDate: null, category: 'development', status: 'todo', position: 0,
    attachments: [], linkedNoteIds: [], createdAt: '2026-11-17T10:00:00.000Z',
  },
];

const notes: readonly ProjectNote[] = [
  { id: 'n1', projectId: 'child', kind: 'image', title: 'Shot', body: '', attachment: { fileName: 'shot.png', mimeType: 'image/png', size: 20 }, createdAt: '2026-11-17T10:00:00.000Z' },
  { id: 'n2', projectId: 'other-root', kind: 'text', title: 'Keep', body: '', attachment: null, createdAt: '2026-11-17T10:00:00.000Z' },
];

const existingActivity: readonly ActivityEntry[] = [
  { id: 'e1', projectId: 'grandchild', type: 'task.created', at: '2026-11-17T09:00:00.000Z', subject: 'Deep task', details: [] },
];

describe('Project cascade deletion (HU-009)', () => {
  let taskRepository: FakeTaskRepository;
  let projectRepository: FakeProjectRepository;
  let subtaskRepository: FakeSubtaskRepository;
  let noteRepository: FakeNoteRepository;
  let activityRepository: FakeActivityRepository;
  let attachments: FakeAttachmentRepository;
  let preferences: FakePreferences;
  let board: BoardStore;
  let projectsStore: ProjectsStore;
  let activity: ActivityStore;

  function setup(activeId: string): void {
    TestBed.resetTestingModule();
    taskRepository = new FakeTaskRepository(tasks);
    projectRepository = new FakeProjectRepository(projects);
    subtaskRepository = new FakeSubtaskRepository(subtasks);
    noteRepository = new FakeNoteRepository(notes);
    activityRepository = new FakeActivityRepository(existingActivity);
    attachments = new FakeAttachmentRepository();
    preferences = new FakePreferences();
    preferences.activeId = activeId;

    TestBed.configureTestingModule({
      providers: [
        { provide: TaskRepository, useValue: taskRepository },
        { provide: ProjectRepository, useValue: projectRepository },
        { provide: SubtaskRepository, useValue: subtaskRepository },
        { provide: TaskResultRepository, useValue: { load: () => [], save: () => undefined } },
        { provide: NoteRepository, useValue: noteRepository },
        { provide: ActivityRepository, useValue: activityRepository },
        { provide: AttachmentRepository, useValue: attachments },
        { provide: WorkspacePreferences, useValue: preferences },
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: SequenceIdGenerator },
      ],
    });

    board = TestBed.inject(BoardStore);
    projectsStore = TestBed.inject(ProjectsStore);
    activity = TestBed.inject(ActivityStore);
    TestBed.inject(SubtasksStore).hydrate();
    TestBed.inject(NotesStore).hydrate();
    activity.hydrate();
    projectsStore.hydrate();
    board.hydrate();
    // hydrate() resets the active id from preferences.
    projectsStore.select(activeId);
    activityRepository.history = [];
  }

  it('deletes the whole subtree and returns true', () => {
    setup('root');

    const plan = board.planProjectDeletion('root');
    expect(plan?.impact).toEqual({ subprojects: 2, tasks: 2, subtasks: 2, notes: 1 });

    expect(board.deleteProject('root')).toBe(true);
    expect(projectsStore.projects().map((project) => project.id)).toEqual(['other-root']);
  });

  it('removes tasks, subtasks, notes and their binaries', () => {
    setup('root');

    board.deleteProject('root');

    expect(taskRepository.saved.map((task) => task.id)).toEqual(['t3']);
    expect(subtaskRepository.saved.map((subtask) => subtask.id)).toEqual(['s3']);
    expect(noteRepository.saved.map((note) => note.id)).toEqual(['n2']);
    // Subtask binary (keyed) and note binary (by note id).
    expect(attachments.removed).toContain('subtask:s1:att-1');
    expect(attachments.removed).toContain('n1');
  });

  it('writes project.deleted to the surviving ancestor BEFORE pruning', () => {
    setup('grandchild');

    board.deleteProject('grandchild');

    expect(activityRepository.history.length).toBeGreaterThanOrEqual(2);
    // First save: the trace entry alone, still together with the subtree.
    const [first] = activityRepository.history;
    const trace = first.find((entry) => entry.type === 'project.deleted');
    expect(trace?.projectId).toBe('child');
    expect(trace?.subject).toBe('Grandchild');
    expect(trace?.details.map((detail) => `${detail.label}=${detail.to}`)).toEqual([
      'Subprojects=0',
      'Tasks=1',
      'Subtasks=1',
      'Notes=0',
    ]);
    // Later saves: the subtree timeline is gone, the trace entry survives.
    const final = activityRepository.history[activityRepository.history.length - 1];
    expect(final.some((entry) => entry.id === trace?.id)).toBe(true);
    expect(activity.entriesForProjects(['grandchild'])).toEqual([]);
  });

  it('falls back to the first surviving root when deleting a root project', () => {
    setup('root');

    board.deleteProject('root');

    // root is a root: no ancestor, so the trace lands on the surviving root.
    const final = activityRepository.history[activityRepository.history.length - 1];
    expect(final.find((entry) => entry.type === 'project.deleted')?.projectId).toBe('other-root');
  });

  it('moves selection to the closest surviving ancestor of the active project', () => {
    setup('grandchild');

    board.deleteProject('grandchild');

    expect(projectsStore.activeId()).toBe('child');
    expect(preferences.activeId).toBe('child');
  });

  it('moves selection to the first surviving root when the active root is deleted', () => {
    setup('root');

    board.deleteProject('root');

    expect(projectsStore.activeId()).toBe('other-root');
  });

  it('keeps localStorage round-trips intact (repo receives the pruned list)', () => {
    setup('child');

    board.deleteProject('child');

    expect(projectRepository.saved.map((project) => project.id)).toEqual(['root', 'other-root']);
  });
});
