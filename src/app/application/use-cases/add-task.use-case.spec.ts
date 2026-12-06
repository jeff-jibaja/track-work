import { TestBed } from '@angular/core/testing';
import { AddTaskUseCase } from './add-task.use-case';
import { IdGenerator } from '../../domain/ports/id-generator.port';
import { Task } from '../../domain/entities/task.model';

class FixedIdGenerator extends IdGenerator {
  next(): string {
    return 'generated-id';
  }
}

describe('AddTaskUseCase', () => {
  let useCase: AddTaskUseCase;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{ provide: IdGenerator, useClass: FixedIdGenerator }],
    });
    useCase = TestBed.inject(AddTaskUseCase);
  });

  it('adds a trimmed, weighted task to the given column and project', () => {
    const result = useCase.execute([], 'launch', 'progress', {
      title: '  Ship the release  ',
      note: '  Friday  ',
      points: 5,
    });

    expect(result).toEqual([
      {
        id: 'generated-id',
        projectId: 'launch',
        title: 'Ship the release',
        note: 'Friday',
        status: 'progress',
        points: 5,
      },
    ]);
  });

  it('normalises invalid point values', () => {
    const result = useCase.execute([], 'launch', 'todo', {
      title: 'Task',
      note: '',
      points: 0,
    });

    expect(result[0].points).toBe(3);
  });

  it('rejects a blank title', () => {
    const tasks: readonly Task[] = [];
    expect(
      useCase.execute(tasks, 'launch', 'todo', { title: '   ', note: '', points: 2 }),
    ).toBe(tasks);
  });
});
