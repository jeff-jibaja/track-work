import { TestBed } from '@angular/core/testing';
import { CreateProjectUseCase } from './create-project.use-case';
import { Project } from '../../domain/entities/project.model';
import { Clock } from '../../domain/ports/clock.port';
import { IdGenerator } from '../../domain/ports/id-generator.port';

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
    return 'project-2';
  }
}

describe('CreateProjectUseCase', () => {
  let useCase: CreateProjectUseCase;
  const existing: readonly Project[] = [
    {
      id: 'p1',
      title: 'Launch sprint',
      description: '',
      startDate: '2026-11-17',
      endDate: null,

      parentId: null,
      measurement: 'points',
      createdAt: '2026-11-17T10:00:00.000Z',
    },
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: IdGenerator, useClass: FixedIdGenerator },
        { provide: Clock, useClass: FixedClock },
      ],
    });
    useCase = TestBed.inject(CreateProjectUseCase);
  });

  it('creates a trimmed project and appends it to the list', () => {
    const result = useCase.execute(existing, {
      title: '  Website refresh  ',
      description: '  New marketing site  ',
      startDate: '2026-12-01',
      endDate: null,
    });

    expect(result).not.toBeNull();
    expect(result?.project).toEqual({
      id: 'project-2',
      title: 'Website refresh',
      description: 'New marketing site',
      startDate: '2026-12-01',
      endDate: null,

      parentId: null,
      measurement: 'points',
      createdAt: '2026-11-17T10:00:00.000Z',
    });
    expect(result?.projects).toEqual([...existing, result?.project]);
  });

  it('keeps an empty end date as an open range', () => {
    const result = useCase.execute(existing, {
      title: 'Open ended',
      description: '',
      startDate: '2026-12-01',
      endDate: null,
    });

    expect(result?.project.endDate).toBeNull();
  });

  it('accepts a valid closed range', () => {
    const result = useCase.execute(existing, {
      title: 'Closed range',
      description: '',
      startDate: '2026-12-01',
      endDate: '2026-12-31',
    });

    expect(result?.project.endDate).toBe('2026-12-31');
  });

  it('rejects a blank title', () => {
    expect(
      useCase.execute(existing, {
        title: '   ',
        description: '',
        startDate: '2026-12-01',
        endDate: null,
      }),
    ).toBeNull();
  });

  it('rejects an end date before the start date', () => {
    expect(
      useCase.execute(existing, {
        title: 'Backwards',
        description: '',
        startDate: '2026-12-01',
        endDate: '2026-11-30',
      }),
    ).toBeNull();
  });

  it('rejects a malformed date', () => {
    expect(
      useCase.execute(existing, {
        title: 'Broken',
        description: '',
        startDate: 'not-a-date',
        endDate: null,
      }),
    ).toBeNull();
  });

  it('does not mutate the original collection', () => {
    const snapshot = [...existing];
    useCase.execute(existing, {
      title: 'Another',
      description: '',
      startDate: '2026-12-01',
      endDate: null,
    });

    expect(existing).toEqual(snapshot);
  });
});

describe('CreateProjectUseCase – subprojects', () => {
  let useCase: CreateProjectUseCase;
  const parent: readonly Project[] = [
    {
      id: 'p1',
      title: 'Launch',
      description: '',
      startDate: '2026-01-01',
      endDate: '2026-12-31',

      parentId: null,
      measurement: 'points',
      createdAt: '2026-11-17T10:00:00.000Z',
    },
  ];

  beforeEach(() => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: IdGenerator, useClass: FixedIdGenerator },
        { provide: Clock, useClass: FixedClock },
      ],
    });
    useCase = TestBed.inject(CreateProjectUseCase);
  });

  const draft = (parentId: string | null, startDate: string, endDate: string | null) => ({
    title: 'Sprint 1',
    description: '',
    startDate,
    endDate,
    parentId,
  });

  it('creates a subproject linked to its parent when the window fits', () => {
    const result = useCase.execute(parent, draft('p1', '2026-02-01', '2026-03-01'));

    expect(result?.project.parentId).toBe('p1');
    expect(result?.projects).toHaveLength(2);
  });

  it('rejects a subproject whose window leaves the parent window', () => {
    expect(useCase.execute(parent, draft('p1', '2025-12-01', '2026-03-01'))).toBeNull();
    expect(useCase.execute(parent, draft('p1', '2026-02-01', '2027-03-01'))).toBeNull();
  });

  it('requires an end date for subprojects', () => {
    expect(useCase.execute(parent, draft('p1', '2026-02-01', null))).toBeNull();
  });

  it('rejects an unknown parent', () => {
    expect(useCase.execute(parent, draft('ghost', '2026-02-01', '2026-03-01'))).toBeNull();
  });

  it('keeps roots with a null parent', () => {
    const result = useCase.execute(parent, draft(null, '2026-02-01', null));
    expect(result?.project.parentId).toBeNull();
  });
});
