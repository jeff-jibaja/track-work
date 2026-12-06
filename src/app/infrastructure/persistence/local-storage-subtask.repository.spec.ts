import { LocalStorageSubtaskRepository } from './local-storage-subtask.repository';

const KEY = 'track-work-subtasks-v1';

function seed(payload: unknown): void {
  localStorage.setItem(KEY, JSON.stringify(payload));
}

describe('LocalStorageSubtaskRepository', () => {
  let repository: LocalStorageSubtaskRepository;

  beforeEach(() => {
    localStorage.clear();
    repository = new LocalStorageSubtaskRepository();
  });

  const v1Record = {
    v: 1,
    subtasks: [
      {
        id: 's1',
        projectId: 'p1',
        taskId: 't1',
        title: 'Legacy done',
        points: 2,
        startDate: null,
        endDate: null,
        category: 'development',
        done: true,
        position: 0,
        attachments: [],
        linkedNoteIds: [],
        createdAt: '2026-11-17T10:00:00.000Z',
      },
      {
        id: 's2',
        projectId: 'p1',
        taskId: 't1',
        title: 'Legacy pending',
        points: 1,
        startDate: null,
        endDate: null,
        category: 'qa',
        done: false,
        position: 1,
        attachments: [],
        linkedNoteIds: [],
        createdAt: '2026-11-17T10:00:00.000Z',
      },
    ],
  };

  it('migrates a v1 record: done true becomes the done status', () => {
    seed(v1Record);

    const subtasks = repository.load();

    expect(subtasks).toHaveLength(2);
    expect(subtasks[0]['status']).toBe('done');
  });

  it('migrates a v1 record: done false becomes todo', () => {
    seed(v1Record);

    expect(repository.load()[1]['status']).toBe('todo');
  });

  it('maps an unknown status back to todo', () => {
    seed({
      v: 2,
      subtasks: [{ ...v1Record.subtasks[1], done: undefined, status: 'nonsense' }],
    });

    expect(repository.load()[0]['status']).toBe('todo');
  });

  it('reads a v2 record keeping its explicit status', () => {
    seed({
      v: 2,
      subtasks: [{ ...v1Record.subtasks[1], done: undefined, status: 'blocked' }],
    });

    expect(repository.load()[0]['status']).toBe('blocked');
  });

  it('saves with the version 2 envelope', () => {
    repository.save([repository.load()[0]]);

    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    expect(raw['v']).toBe(2);
    expect(Array.isArray(raw['subtasks'])).toBe(true);
  });
});
