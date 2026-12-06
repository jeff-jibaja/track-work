import { TestBed } from '@angular/core/testing';
import { LocalStorageProjectRepository } from './local-storage-project.repository';
import { Clock } from '../../domain/ports/clock.port';

class FixedClock extends Clock {
  nowIso(): string {
    return '2026-11-17T10:00:00.000Z';
  }

  today(): string {
    return '2026-11-17';
  }
}

describe('LocalStorageProjectRepository', () => {
  let repository: LocalStorageProjectRepository;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [{ provide: Clock, useClass: FixedClock }],
    });
    repository = TestBed.inject(LocalStorageProjectRepository);
  });

  it('round-trips subprojects with their parentId', () => {
    const projects = [
      {
        id: 'root',
        title: 'Root',
        description: '',
        startDate: '2026-01-01',
        endDate: null,
        parentId: null,
        measurement: 'points' as const,
        createdAt: '2026-11-17T10:00:00.000Z',
      },
      {
        id: 'child',
        title: 'Child',
        description: '',
        startDate: '2026-01-01',
        endDate: '2026-06-30',
        parentId: 'root',
        measurement: 'hours' as const,
        createdAt: '2026-11-17T10:00:00.000Z',
      },
    ];

    repository.save(projects);
    expect(repository.load()).toEqual(projects);
  });

  it('maps legacy records without parentId to root projects', () => {
    localStorage.setItem(
      'track-work-projects-v1',
      JSON.stringify({
        v: 1,
        projects: [
          {
            id: 'legacy',
            title: 'Legacy project',
            description: '',
            startDate: '2026-01-01',
            endDate: null,
            createdAt: '2026-11-17T10:00:00.000Z',
          },
        ],
      }),
    );

    const loaded = repository.load();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]['parentId']).toBeNull();
  });

  it('reads legacy records without measurement as points projects', () => {
    localStorage.setItem(
      'track-work-projects-v1',
      JSON.stringify({
        v: 1,
        projects: [
          {
            id: 'legacy',
            title: 'Legacy project',
            description: '',
            startDate: '2026-01-01',
            endDate: null,
            parentId: null,
            createdAt: '2026-11-17T10:00:00.000Z',
          },
        ],
      }),
    );

    const loaded = repository.load();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]['measurement']).toBe('points');
  });

  it('rejects unknown measurement values and falls back to points', () => {
    localStorage.setItem(
      'track-work-projects-v1',
      JSON.stringify({
        v: 1,
        projects: [
          {
            id: 'weird',
            title: 'Weird project',
            description: '',
            startDate: '2026-01-01',
            endDate: null,
            parentId: null,
            measurement: 'days',
            createdAt: '2026-11-17T10:00:00.000Z',
          },
        ],
      }),
    );

    const loaded = repository.load();
    expect(loaded[0]['measurement']).toBe('points');
  });

  it('seeds the default root project on first run', () => {
    const loaded = repository.load();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]['parentId']).toBeNull();
    expect(loaded[0]['id']).toBe('default');
  });
});
