import { TestBed } from '@angular/core/testing';
import { SubtasksStore } from './subtasks.store';
import { DEFAULT_PROJECT_ID } from '../domain/entities/project.model';
import { Project } from '../domain/entities/project.model';
import { ProjectRepository } from '../domain/ports/project.repository';
import { WorkspacePreferences } from '../domain/ports/workspace-preferences.port';
import { Subtask, SubtaskStatus } from '../domain/entities/subtask.model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { ActivityEntry } from '../domain/entities/activity.model';
import { AttachmentRepository } from '../domain/ports/attachment.repository';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { Clock } from '../domain/ports/clock.port';
import { SubtaskRepository } from '../domain/ports/subtask.repository';

class FakeSubtaskRepository extends SubtaskRepository {
  constructor(private readonly initial: readonly Subtask[]) {
    super();
  }

  load(): readonly Subtask[] {
    return this.initial;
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

function subtask(id: string, status: SubtaskStatus): Subtask {
  return {
    id,
    projectId: DEFAULT_PROJECT_ID,
    taskId: 't1',
    title: id,
    points: 2,
    startDate: null,
    endDate: null,
    category: 'development',
    status,
    position: 0,
    attachments: [],
    linkedNoteIds: [],
    createdAt: '2026-11-17T10:00:00.000Z',
  };
}

describe('SubtasksStore', () => {
  let store: SubtasksStore;
  let activity: RecordingActivityRepository;

  function setup(initial: readonly Subtask[]): void {
    TestBed.resetTestingModule();
    activity = new RecordingActivityRepository();
    TestBed.configureTestingModule({
      providers: [
        { provide: SubtaskRepository, useValue: new FakeSubtaskRepository(initial) },
        {
          provide: ProjectRepository,
          useValue: {
            load: (): readonly Project[] => [],
            save: (): void => undefined,
          },
        },
        {
          provide: WorkspacePreferences,
          useValue: {
            getActiveProjectId: (): string | null => null,
            setActiveProjectId: (): void => undefined,
          },
        },
        { provide: ActivityRepository, useValue: activity },
        { provide: AttachmentRepository, useValue: new FakeAttachmentRepository() },
        { provide: IdGenerator, useValue: { next: () => 'generated' } },
        { provide: Clock, useValue: { nowIso: () => '2026-11-17T10:00:00.000Z', today: () => '2026-11-17' } },
      ],
    });
    store = TestBed.inject(SubtasksStore);
    store.hydrate();
  }

  it('summarises subtasks by status, including blocked', () => {
    setup([subtask('s1', 'done'), subtask('s2', 'blocked'), subtask('s3', 'todo')]);

    expect(store.summary('t1')).toEqual({
      total: 3,
      done: 1,
      blocked: 1,
      points: 6,
      donePoints: 2,
    });
  });

  it('sets a status explicitly', () => {
    setup([subtask('s1', 'todo')]);

    expect(store.setStatus('s1', 'in-progress')).toBe(true);
    expect(store.subtasks()[0]['status']).toBe('in-progress');
  });

  it('does nothing when the status is already the same', () => {
    setup([subtask('s1', 'done')]);
    const before = store.subtasks();

    expect(store.setStatus('s1', 'done')).toBe(false);
    expect(store.subtasks()).toBe(before);
  });

  it('records a completion when transitioning into done', () => {
    setup([subtask('s1', 'todo')]);

    store.setStatus('s1', 'done');

    expect(activity.entries).toHaveLength(1);
    expect(activity.entries[0]['type']).toBe('subtask.completed');
    expect(activity.entries[0]['details']).toEqual([
      { label: 'Status', from: 'To do', to: 'Done' },
    ]);
  });

  it('records a completion when leaving done', () => {
    setup([subtask('s1', 'done')]);

    store.setStatus('s1', 'todo');

    expect(activity.entries[0]['type']).toBe('subtask.completed');
    expect(activity.entries[0]['details']).toEqual([
      { label: 'Status', from: 'Done', to: 'To do' },
    ]);
  });

  it('records a plain update with status detail for other transitions', () => {
    setup([subtask('s1', 'todo')]);

    store.setStatus('s1', 'blocked');

    expect(activity.entries[0]['type']).toBe('subtask.updated');
    expect(activity.entries[0]['details']).toEqual([
      { label: 'Status', from: 'To do', to: 'Blocked' },
    ]);
  });

  it('returns false for an unknown subtask', () => {
    setup([]);

    expect(store.setStatus('missing', 'done')).toBe(false);
    expect(activity.entries).toHaveLength(0);
  });
});
