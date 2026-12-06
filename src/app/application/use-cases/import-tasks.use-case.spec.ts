import { TestBed } from '@angular/core/testing';
import { ImportedTask } from '../task-import.model';
import { Clock } from '../../domain/ports/clock.port';
import { IdGenerator } from '../../domain/ports/id-generator.port';
import { Subtask } from '../../domain/entities/subtask.model';
import { ImportTasksUseCase } from './import-tasks.use-case';

class SequentialIds extends IdGenerator {
  private counter = 0;

  next(): string {
    return `id-${++this.counter}`;
  }
}

class FixedClock extends Clock {
  nowIso(): string {
    return '2026-11-19T10:00:00.000Z';
  }

  today(): string {
    return '2026-11-19';
  }
}

const imported: readonly ImportedTask[] = [
  {
    title: 'Task A',
    note: 'note A',
    points: 5,
    status: 'progress',
    subtasks: [
      { title: 'A1', points: 2, category: 'qa' },
      { title: 'A2', points: 3, category: 'design' },
    ],
  },
  {
    title: 'Task B',
    note: '',
    points: 3,
    status: 'todo',
    subtasks: [],
  },
];

describe('ImportTasksUseCase', () => {
  let useCase: ImportTasksUseCase;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: IdGenerator, useClass: SequentialIds },
        { provide: Clock, useClass: FixedClock },
      ],
    });
    useCase = TestBed.inject(ImportTasksUseCase);
  });

  it('appends the imported tasks in arrival order after the existing ones', () => {
    const existing = [
      { id: 't0', projectId: 'p1', title: 'Old', note: '', status: 'done' as const, points: 1 },
    ];

    const output = useCase.execute({
      tasks: existing,
      subtasks: [],
      projectId: 'p1',
      imported,
    });

    expect(output.tasks.map((task) => task.id)).toEqual(['t0', 'id-1', 'id-4']);
    expect(output.tasks[1]).toEqual({
      id: 'id-1',
      projectId: 'p1',
      title: 'Task A',
      note: 'note A',
      status: 'progress',
      points: 5,
    });
  });

  it('creates the imported subtasks with dense positions and todo status', () => {
    const output = useCase.execute({
      tasks: [],
      subtasks: [],
      projectId: 'p1',
      imported,
    });

    const created: readonly Subtask[] = output.subtasks;
    expect(created.map((subtask) => subtask.title)).toEqual(['A1', 'A2']);
    expect(created.map((subtask) => subtask.position)).toEqual([0, 1]);
    expect(created.every((subtask) => subtask.status === 'todo')).toBe(true);
    expect(created.every((subtask) => subtask.taskId === 'id-1')).toBe(true);
    expect(created[0].category).toBe('qa');
    expect(created[0].startDate).toBeNull();
    expect(created.every((subtask) => subtask.createdAt === '2026-11-19T10:00:00.000Z')).toBe(
      true,
    );
  });

  it('returns the counts of created tasks and subtasks', () => {
    const output = useCase.execute({
      tasks: [],
      subtasks: [],
      projectId: 'p1',
      imported,
    });

    expect(output.taskCount).toBe(2);
    expect(output.subtaskCount).toBe(2);
  });

  it('never mutates the input arrays', () => {
    const tasks = [
      { id: 't0', projectId: 'p1', title: 'Old', note: '', status: 'todo' as const, points: 1 },
    ];
    const subtasks: readonly Subtask[] = [];

    useCase.execute({ tasks, subtasks, projectId: 'p1', imported });

    expect(tasks).toHaveLength(1);
    expect(subtasks).toHaveLength(0);
  });
});
