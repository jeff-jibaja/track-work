import { TestBed } from '@angular/core/testing';
import type { ProjectPayload, TaskPayload, TaskResultPayload, WorkspaceChangedPayload } from '../../../electron/bridge-model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { AlertRepository } from '../domain/ports/alert.repository';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { NoteRepository } from '../domain/ports/note.repository';
import { ProjectRepository } from '../domain/ports/project.repository';
import { SubtaskRepository } from '../domain/ports/subtask.repository';
import { TaskRepository } from '../domain/ports/task-repository.port';
import { TaskResultRepository } from '../domain/ports/task-result.repository';
import { WorkspacePreferences } from '../domain/ports/workspace-preferences.port';
import { IpcActivityRepository } from '../infrastructure/desktop/ipc-activity.repository';
import { IpcAlertRepository } from '../infrastructure/desktop/ipc-alert.repository';
import { IpcAttachmentRepository } from '../infrastructure/desktop/ipc-attachment.repository';
import { IpcNoteRepository } from '../infrastructure/desktop/ipc-note.repository';
import { IpcProjectRepository } from '../infrastructure/desktop/ipc-project.repository';
import { IpcSubtaskRepository } from '../infrastructure/desktop/ipc-subtask.repository';
import { IpcTaskRepository } from '../infrastructure/desktop/ipc-task.repository';
import { IpcTaskResultRepository } from '../infrastructure/desktop/ipc-task-result.repository';
import { LocalStorageWorkspacePreferences } from '../infrastructure/preferences/local-storage-workspace-preferences';
import { BoardStore } from './board.store';
import { TaskResultsStore } from './task-results.store';
import { WorkspaceSyncService } from './workspace-sync.service';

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
    return 'test-id';
  }
}

/**
 * Structural mirror of the bridge surface this service needs. The real
 * preload bridge exposes more; the service only ever touches these.
 */
interface SyncBridge {
  tasks: { load(): Promise<readonly TaskPayload[]> };
  projects: { load(): Promise<readonly ProjectPayload[]> };
  subtasks: { load(): Promise<readonly never[]> };
  taskResults: { load(): Promise<readonly TaskResultPayload[]> };
  notes: { load(): Promise<readonly never[]> };
  activity: { load(): Promise<readonly never[]> };
  workspace: {
    onChanged(handler: (payload: WorkspaceChangedPayload) => void): () => void;
  };
}

class FakeBridge implements SyncBridge {
  tasksRows: TaskPayload[] = [];
  taskLoads = 0;
  taskResultsRows: TaskResultPayload[] = [];
  taskResultLoads = 0;
  projectsRows: ProjectPayload[] = [
    {
      id: 'p1',
      title: 'Project',
      description: '',
      startDate: '2026-01-01',
      endDate: null,
      parentId: null,
      measurement: 'points',
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  private handler: ((payload: WorkspaceChangedPayload) => void) | null = null;

  readonly tasks = {
    load: () => {
      this.taskLoads += 1;
      return Promise.resolve(this.tasksRows);
    },
  };

  readonly projects = { load: () => Promise.resolve(this.projectsRows) };
  readonly subtasks = { load: () => Promise.resolve([]) };
  readonly taskResults = {
    load: () => {
      this.taskResultLoads += 1;
      return Promise.resolve(this.taskResultsRows);
    },
  };
  readonly notes = { load: () => Promise.resolve([]) };
  readonly activity = { load: () => Promise.resolve([]) };

  readonly workspace = {
    onChanged: (handler: (payload: WorkspaceChangedPayload) => void) => {
      this.handler = handler;
      return () => {
        this.handler = null;
      };
    },
  };

  /** Simulates the main process broadcasting an MCP write. */
  emit(payload: WorkspaceChangedPayload): void {
    this.handler?.(payload);
  }

  get subscribed(): boolean {
    return this.handler !== null;
  }
}

function task(id: string, status: string = 'todo'): TaskPayload {
  return { id, projectId: 'p1', title: `Task ${id}`, note: '', status, points: 1 };
}

describe('WorkspaceSyncService', () => {
  let bridge: FakeBridge;
  let service: WorkspaceSyncService;
  let board: BoardStore;

  async function boot(): Promise<void> {
    Object.defineProperty(window, 'trackwork', { value: bridge, configurable: true });
    TestBed.configureTestingModule({
      providers: [
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
        { provide: TaskRepository, useExisting: IpcTaskRepository },
        { provide: ProjectRepository, useExisting: IpcProjectRepository },
        { provide: SubtaskRepository, useExisting: IpcSubtaskRepository },
        { provide: TaskResultRepository, useExisting: IpcTaskResultRepository },
        { provide: NoteRepository, useExisting: IpcNoteRepository },
        { provide: ActivityRepository, useExisting: IpcActivityRepository },
        { provide: AlertRepository, useExisting: IpcAlertRepository },
        { provide: WorkspacePreferences, useClass: LocalStorageWorkspacePreferences },
        { provide: AttachmentRepository, useExisting: IpcAttachmentRepository },
      ],
    });
    service = TestBed.inject(WorkspaceSyncService);
    board = TestBed.inject(BoardStore);
    await TestBed.inject(IpcTaskRepository).warmup();
    board.hydrate();
    service.start();
  }

  beforeEach(() => {
    bridge = new FakeBridge();
  });

  afterEach(() => {
    service?.stop();
    TestBed.resetTestingModule();
  });

  it('re-reads tasks written externally and re-hydrates the board', async () => {
    bridge.tasksRows = [task('a')];
    await boot();
    expect(board.tasks().map((item) => item.id)).toEqual(['a']);

    // An MCP tool inserts a row straight into SQLite.
    bridge.tasksRows = [task('a'), task('b')];
    bridge.emit({ scopes: ['tasks'], origin: 'mcp' });
    await service.flush();

    expect(board.tasks().map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('reflects a status change made externally', async () => {
    bridge.tasksRows = [task('a', 'todo')];
    await boot();
    expect(board.tasks()[0].status).toBe('todo');

    bridge.tasksRows = [task('a', 'done')];
    bridge.emit({ scopes: ['tasks'], origin: 'mcp' });
    await service.flush();

    expect(board.tasks()[0].status).toBe('done');
  });

  it('re-reads task results written externally and re-hydrates the log', async () => {
    bridge.taskResultsRows = [
      {
        id: 'old',
        projectId: 'p1',
        taskId: 'a',
        body: 'first',
        createdAt: '2026-11-17T09:00:00.000Z',
      },
    ];
    await boot();
    const repository = TestBed.inject(IpcTaskResultRepository);
    await repository.warmup();
    const results = TestBed.inject(TaskResultsStore);
    results.hydrate();
    expect(results.count('a')).toBe(1);

    bridge.taskResultsRows = [
      ...bridge.taskResultsRows,
      {
        id: 'new',
        projectId: 'p1',
        taskId: 'a',
        body: 'second',
        createdAt: '2026-11-17T11:00:00.000Z',
      },
    ];
    bridge.emit({ scopes: ['task-results'], origin: 'mcp' });
    await service.flush();

    expect(results.forTask('a').map((result) => result.id)).toEqual(['new', 'old']);
  });

  it('coalesces a burst of invalidations into a single reload', async () => {
    bridge.tasksRows = [task('a')];
    await boot();
    const afterBoot = bridge.taskLoads;

    bridge.emit({ scopes: ['tasks'], origin: 'mcp' });
    bridge.emit({ scopes: ['tasks'], origin: 'mcp' });
    bridge.emit({ scopes: ['tasks'], origin: 'mcp' });
    await service.flush();

    expect(bridge.taskLoads - afterBoot).toBe(1);
  });

  it('ignores scopes that do not touch the board', async () => {
    bridge.tasksRows = [task('a')];
    await boot();
    const afterBoot = bridge.taskLoads;

    bridge.emit({ scopes: ['notes'], origin: 'mcp' });
    await service.flush();

    expect(bridge.taskLoads).toBe(afterBoot);
    expect(board.tasks().map((item) => item.id)).toEqual(['a']);
  });

  it('does nothing in the browser (no bridge)', () => {
    Object.defineProperty(window, 'trackwork', { value: undefined, configurable: true });
    TestBed.configureTestingModule({
      providers: [
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
        { provide: TaskRepository, useExisting: IpcTaskRepository },
        { provide: ProjectRepository, useExisting: IpcProjectRepository },
        { provide: SubtaskRepository, useExisting: IpcSubtaskRepository },
        { provide: TaskResultRepository, useExisting: IpcTaskResultRepository },
        { provide: NoteRepository, useExisting: IpcNoteRepository },
        { provide: ActivityRepository, useExisting: IpcActivityRepository },
        { provide: AlertRepository, useExisting: IpcAlertRepository },
        { provide: WorkspacePreferences, useClass: LocalStorageWorkspacePreferences },
        { provide: AttachmentRepository, useExisting: IpcAttachmentRepository },
      ],
    });

    const webService = TestBed.inject(WorkspaceSyncService);
    expect(() => webService.start()).not.toThrow();
    expect(() => webService.stop()).not.toThrow();
  });

  it('unsubscribes on stop', async () => {
    await boot();
    expect(bridge.subscribed).toBe(true);

    service.stop();

    expect(bridge.subscribed).toBe(false);
  });
});
