import { MoveTaskUseCase } from './move-task.use-case';
import { Task } from '../../domain/entities/task.model';

function task(
  id: string,
  status: Task['status'],
  projectId = 'default',
  points = 1,
): Task {
  return { id, projectId, title: id, note: '', status, points };
}

const titles = (tasks: readonly Task[]) => tasks.map((item) => `${item.title}:${item.status}`);

describe('MoveTaskUseCase', () => {
  const useCase = new MoveTaskUseCase();
  const base = [
    task('a', 'todo'),
    task('b', 'todo'),
    task('c', 'progress', 'default', 5),
  ];

  it('moves a task to another column without touching its points', () => {
    const result = useCase.execute(base, 'default', 'c', 'done', 0);

    expect(result.find((item) => item.id === 'c')?.status).toBe('done');
    expect(result.find((item) => item.id === 'c')?.points).toBe(5);
    expect(result).toHaveLength(3);
  });

  it('reorders inside the same column', () => {
    const result = useCase.execute(base, 'default', 'b', 'todo', 0);

    expect(titles(result.filter((item) => item.status === 'todo'))).toEqual([
      'b:todo',
      'a:todo',
    ]);
  });

  it('appends to the end when the index is out of range', () => {
    const result = useCase.execute(base, 'default', 'c', 'todo', 99);

    expect(titles(result.filter((item) => item.status === 'todo'))).toEqual([
      'a:todo',
      'b:todo',
      'c:todo',
    ]);
  });

  it('only counts sibling tasks of the same project', () => {
    const mixed = [
      task('a', 'todo'),
      task('elsewhere', 'todo', 'other'),
      task('b', 'todo'),
    ];

    const result = useCase.execute(mixed, 'default', 'b', 'todo', 0);

    expect(titles(result.filter((item) => item.projectId === 'default'))).toEqual([
      'b:todo',
      'a:todo',
    ]);
    expect(result.filter((item) => item.projectId === 'other')).toEqual([
      task('elsewhere', 'todo', 'other'),
    ]);
  });

  it('returns the same reference when nothing changes', () => {
    expect(useCase.execute(base, 'default', 'a', 'todo', 0)).toBe(base);
  });

  it('ignores unknown tasks', () => {
    expect(useCase.execute(base, 'default', 'missing', 'done', 0)).toBe(base);
  });

  it('does not mutate the original collection', () => {
    const snapshot = [...base];
    useCase.execute(base, 'default', 'a', 'done', 0);

    expect(base).toEqual(snapshot);
  });
});
