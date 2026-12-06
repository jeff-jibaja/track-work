import { TestBed } from '@angular/core/testing';
import { AddSubtaskUseCase } from './add-subtask.use-case';
import { Subtask } from '../../domain/entities/subtask.model';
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
    return 'new-subtask';
  }
}

const subtask = (overrides: Partial<Subtask> = {}): Subtask => ({
  id: 's1',
  projectId: 'p1',
  taskId: 't1',
  title: 'Draft outline',
  points: 2,
  startDate: null,
  endDate: null,
  category: 'development',
  status: 'todo',
  position: 0,
  attachments: [],
  linkedNoteIds: [],
  createdAt: '2026-11-17T10:00:00.000Z',
  ...overrides,
});

describe('AddSubtaskUseCase', () => {
  let useCase: AddSubtaskUseCase;
  const existing: readonly Subtask[] = [
    subtask({ id: 's1', position: 0 }),
    subtask({ id: 's2', taskId: 't2', position: 0 }),
    subtask({ id: 's3', position: 1 }),
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: IdGenerator, useClass: FixedIdGenerator },
        { provide: Clock, useClass: FixedClock },
      ],
    });
    useCase = TestBed.inject(AddSubtaskUseCase);
  });

  it('appends the subtask after its task siblings, with a dense position', () => {
    const result = useCase.execute(existing, 'p1', 't1', {
      title: '  Review copy  ',
      points: 5,
      startDate: '2026-11-18',
      endDate: '2026-11-20',
      category: 'qa',
    });

    expect(result).not.toBeNull();
    expect(result?.subtask).toEqual({
      id: 'new-subtask',
      projectId: 'p1',
      taskId: 't1',
      title: 'Review copy',
      points: 5,
      startDate: '2026-11-18',
      endDate: '2026-11-20',
      category: 'qa',
      status: 'todo',
      position: 2,
      attachments: [],
      linkedNoteIds: [],
      createdAt: '2026-11-17T10:00:00.000Z',
    });
    expect(result?.subtasks).toEqual([...existing, result?.subtask]);
  });

  it('starts at position 0 for a task without subtasks', () => {
    const result = useCase.execute([], 'p1', 't9', {
      title: 'First',
      points: 3,
      startDate: null,
      endDate: null,
      category: 'development',
    });

    expect(result?.subtask.position).toBe(0);
  });

  it('ignores other tasks when computing the position', () => {
    const result = useCase.execute(existing, 'p1', 't2', {
      title: 'Second',
      points: 3,
      startDate: null,
      endDate: null,
      category: 'development',
    });

    expect(result?.subtask.position).toBe(1);
  });

  it('rejects a blank title', () => {
    expect(
      useCase.execute(existing, 'p1', 't1', {
        title: '   ',
        points: 3,
        startDate: null,
        endDate: null,
        category: 'development',
      }),
    ).toBeNull();
  });

  it('rejects an invalid date range', () => {
    expect(
      useCase.execute(existing, 'p1', 't1', {
        title: 'Backwards',
        points: 3,
        startDate: '2026-11-20',
        endDate: '2026-11-18',
        category: 'development',
      }),
    ).toBeNull();
  });

  it('normalises invalid points to the default', () => {
    const result = useCase.execute([], 'p1', 't1', {
      title: 'Zero points',
      points: 0,
      startDate: null,
      endDate: null,
      category: 'development',
    });

    expect(result?.subtask.points).toBe(3);
  });

  it('does not mutate the original collection', () => {
    const snapshot = [...existing];
    useCase.execute(existing, 'p1', 't1', {
      title: 'Another',
      points: 3,
      startDate: null,
      endDate: null,
      category: 'development',
    });

    expect(existing).toEqual(snapshot);
  });
});
