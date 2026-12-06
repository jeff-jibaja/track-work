import { TestBed } from '@angular/core/testing';
import { LocalStorageTaskRepository } from './local-storage-task.repository';

const STORAGE_KEY = 'today-workspace-v1';

describe('LocalStorageTaskRepository', () => {
  let repository: LocalStorageTaskRepository;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    repository = TestBed.inject(LocalStorageTaskRepository);
  });

  afterEach(() => localStorage.clear());

  it('seeds sample tasks when there is no stored board', () => {
    expect(repository.load()).toHaveLength(7);
  });

  it('reads stored tasks and weights legacy tasks as one point', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        v: 1,
        tasks: [{ id: 'a', title: 'Legacy task', note: 'old', status: 'done' }],
      }),
    );

    expect(repository.load()).toEqual([
      {
        id: 'a',
        projectId: 'default',
        title: 'Legacy task',
        note: 'old',
        status: 'done',
        points: 1,
      },
    ]);
  });

  it('drops malformed entries and repairs unknown statuses', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        v: 1,
        tasks: [
          { id: 'blank', title: '   ', status: 'done' },
          { id: 'valid', title: 'Valid task', status: 'shipping', points: '5' },
          null,
          42,
        ],
      }),
    );

    const tasks = repository.load();

    expect(tasks).toHaveLength(1);
    expect(tasks[0].status).toBe('todo');
    expect(tasks[0].points).toBe(5);
  });

  it('persists the board with points in the previous storage contract', () => {
    repository.save([
      { id: 'a', projectId: 'default', title: 'Task', note: '', status: 'todo', points: 5 },
    ]);

    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');

    expect(raw.v).toBe(1);
    expect(raw.tasks[0].points).toBe(5);
  });

  it('falls back to samples when the payload is corrupted', () => {
    localStorage.setItem(STORAGE_KEY, '{not-json');

    expect(repository.load()).toHaveLength(7);
  });
});
