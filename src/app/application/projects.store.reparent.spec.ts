import { TestBed } from '@angular/core/testing';
import { Project } from '../domain/entities/project.model';
import { ActivityEntry } from '../domain/entities/activity.model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { ProjectRepository } from '../domain/ports/project.repository';
import { WorkspacePreferences } from '../domain/ports/workspace-preferences.port';
import { ProjectsStore } from './projects.store';

class FakeProjectRepository extends ProjectRepository {
  saved: readonly Project[] = [];
  saveCalls = 0;

  constructor(private readonly initial: readonly Project[]) {
    super();
  }

  load(): readonly Project[] {
    return this.initial;
  }

  save(projects: readonly Project[]): void {
    this.saved = projects;
    this.saveCalls += 1;
  }
}

class FakeActivityRepository extends ActivityRepository {
  saved: readonly ActivityEntry[] = [];

  load(): readonly ActivityEntry[] {
    return [];
  }

  save(entries: readonly ActivityEntry[]): void {
    this.saved = entries;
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

class FixedIdGenerator extends IdGenerator {
  private nextId = 0;

  next(): string {
    this.nextId += 1;
    return `id-${this.nextId}`;
  }
}

const project = (
  id: string,
  parentId: string | null,
  startDate = '2026-01-01',
  endDate: string | null = '2026-12-31',
): Project => ({
  id,
  title: id,
  description: '',
  startDate,
  endDate,
  parentId,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
});

describe('ProjectsStore – reparent', () => {
  let repository: FakeProjectRepository;
  let activityRepository: FakeActivityRepository;
  let store: ProjectsStore;

  const initial: readonly Project[] = [
    project('root', null),
    project('other', null),
    project('child', 'root', '2026-02-01', '2026-03-31'),
    project('late', null, '2026-08-01', '2026-12-31'),
  ];

  beforeEach(() => {
    repository = new FakeProjectRepository(initial);
    activityRepository = new FakeActivityRepository();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: ProjectRepository, useValue: repository },
        { provide: ActivityRepository, useValue: activityRepository },
        { provide: WorkspacePreferences, useValue: { getActiveProjectId: () => null, setActiveProjectId: () => undefined } },
        { provide: Clock, useClass: FixedClock },
        { provide: IdGenerator, useClass: FixedIdGenerator },
      ],
    });
    store = TestBed.inject(ProjectsStore);
    store.hydrate();
  });

  it('nests a project under a valid new parent and records the change', () => {
    expect(store.reparent('child', 'other')).toBe(true);

    expect(store.projects().find((candidate) => candidate.id === 'child')?.parentId).toBe('other');
    expect(repository.saved.find((candidate) => candidate.id === 'child')?.parentId).toBe('other');
    expect(activityRepository.saved[0]?.details).toEqual([
      { label: 'Parent', from: 'root', to: 'other' },
    ]);
  });

  it('extracts a subproject to the root', () => {
    expect(store.reparent('child', null)).toBe(true);

    expect(store.projects().find((candidate) => candidate.id === 'child')?.parentId).toBeNull();
    expect(activityRepository.saved[0]?.details).toEqual([
      { label: 'Parent', from: 'root', to: '' },
    ]);
  });

  it('rejects cycles, missing parents and date windows without persisting', () => {
    expect(store.reparent('root', 'child')).toBe(false);
    expect(store.reparent('child', 'ghost')).toBe(false);
    expect(store.reparent('child', 'late')).toBe(false);
    expect(store.reparent('child', 'root')).toBe(false);

    expect(repository.saveCalls).toBe(0);
    expect(activityRepository.saved).toEqual([]);
    expect(store.projects()).toBe(initial);
  });
});
