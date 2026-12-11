import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TaskResult } from '../domain/entities/task-result.model';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { TaskResultRepository } from '../domain/ports/task-result.repository';
import { TaskResultsStore } from './task-results.store';

class FakeTaskResultRepository extends TaskResultRepository {
  rows: readonly TaskResult[] = [];
  saves = 0;

  load(): readonly TaskResult[] {
    return this.rows;
  }

  save(results: readonly TaskResult[]): void {
    this.rows = results;
    this.saves += 1;
  }
}

describe('TaskResultsStore', () => {
  let repository: FakeTaskResultRepository;
  let id: number;
  let clock: number;
  let store: TaskResultsStore;

  beforeEach(() => {
    repository = new FakeTaskResultRepository();
    id = 0;
    clock = 0;

    TestBed.configureTestingModule({
      providers: [
        { provide: TaskResultRepository, useValue: repository },
        { provide: IdGenerator, useValue: { next: () => `r${++id}` } },
        {
          provide: Clock,
          useValue: {
            nowIso: () => `2026-11-17T10:0${clock++}:00.000Z`,
            today: () => '2026-11-17',
          },
        },
      ],
    });
    store = TestBed.inject(TaskResultsStore);
  });

  it('appends a normalised result and persists it', () => {
    const added = store.add('p1', 't1', { body: '  Shipped the copy\n' });

    expect(added).not.toBeNull();
    expect(added?.body).toBe('Shipped the copy');
    expect(added?.createdAt).toBe('2026-11-17T10:00:00.000Z');
    expect(store.count('t1')).toBe(1);
    expect(repository.rows).toHaveLength(1);
    expect(repository.saves).toBe(1);
  });

  it('rejects blank drafts and leaves the repository untouched', () => {
    expect(store.add('p1', 't1', { body: '   ' })).toBeNull();
    expect(repository.saves).toBe(0);
    expect(store.count('t1')).toBe(0);
  });

  it('exposes the results of one task newest first', () => {
    store.add('p1', 't1', { body: 'first' });
    store.add('p1', 't1', { body: 'second' });
    store.add('p1', 't2', { body: 'other task' });

    expect(store.forTask('t1').map((entry) => entry.body)).toEqual(['second', 'first']);
    expect(store.count('t2')).toBe(1);
    expect(store.forTask('missing')).toEqual([]);
  });

  it('removes one result', () => {
    const added = store.add('p1', 't1', { body: 'done' })!;

    expect(store.remove(added.id)).toBe(true);
    expect(store.remove(added.id)).toBe(false);
    expect(store.count('t1')).toBe(0);
  });

  it('drops the results of several deleted tasks in one save', () => {
    store.add('p1', 't1', { body: 'a' });
    store.add('p1', 't2', { body: 'b' });
    store.add('p1', 't3', { body: 'c' });
    const savesBefore = repository.saves;

    store.removeForTasks(['t1', 't3']);

    expect(store.forTask('t1')).toEqual([]);
    expect(store.count('t2')).toBe(1);
    expect(repository.saves).toBe(savesBefore + 1);
  });

  it('keeps the project reference in sync when tasks change project', () => {
    store.add('p1', 't1', { body: 'a' });
    store.add('p1', 't2', { body: 'b' });

    store.reassignProject(['t1'], 'p2');

    expect(store.forTask('t1')[0].projectId).toBe('p2');
    expect(store.forTask('t2')[0].projectId).toBe('p1');
  });

  it('rehydrates from the repository', () => {
    repository.rows = [
      {
        id: 'r1',
        projectId: 'p1',
        taskId: 't1',
        body: 'persisted',
        createdAt: '2026-11-17T09:00:00.000Z',
      },
    ];

    store.hydrate();

    expect(store.forTask('t1').map((entry) => entry.body)).toEqual(['persisted']);
  });
});
