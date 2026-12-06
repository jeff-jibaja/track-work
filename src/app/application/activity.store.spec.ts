import { TestBed } from '@angular/core/testing';
import { ActivityStore } from './activity.store';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { ActivityEntry } from '../domain/entities/activity.model';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';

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

class FakeActivityRepository extends ActivityRepository {
  entries: readonly ActivityEntry[] = [];

  load(): readonly ActivityEntry[] {
    return this.entries;
  }

  save(entries: readonly ActivityEntry[]): void {
    this.entries = entries;
  }
}

describe('ActivityStore subtree view', () => {
  let store: ActivityStore;
  let repository: FakeActivityRepository;

  beforeEach(() => {
    TestBed.resetTestingModule();
    repository = new FakeActivityRepository();
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivityRepository, useValue: repository },
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
      ],
    });
    store = TestBed.inject(ActivityStore);
    store.hydrate();
  });

  it('returns the entries of every project in the given set', () => {
    store.record({ projectId: 'root', type: 'task.created', subject: 'A', details: [] });
    store.record({ projectId: 'child', type: 'task.created', subject: 'B', details: [] });
    store.record({ projectId: 'other', type: 'task.created', subject: 'C', details: [] });

    const consolidated = store.entriesForProjects(['root', 'child']);
    expect(consolidated.map((candidate) => candidate.subject)).toEqual(['B', 'A']);
    expect(store.entriesForProjects(['other']).map((candidate) => candidate.subject)).toEqual([
      'C',
    ]);
  });

  it('drops every entry of a project when it is rolled back', () => {
    store.record({ projectId: 'sub', type: 'project.created', subject: 'Sub', details: [] });
    store.record({ projectId: 'root', type: 'task.created', subject: 'Keep', details: [] });

    store.removeAllFor('sub');

    expect(store.entries().map((candidate) => candidate.subject)).toEqual(['Keep']);
    expect(repository.entries.map((candidate) => candidate.subject)).toEqual(['Keep']);
  });

  it('keeps single-project reads working as before', () => {
    store.record({ projectId: 'root', type: 'note.created', subject: 'N', details: [] });
    expect(store.entriesFor('root')).toHaveLength(1);
    expect(store.entriesFor('child')).toHaveLength(0);
  });
});
