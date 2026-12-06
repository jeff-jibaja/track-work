import { MoveSubtaskUseCase } from './move-subtask.use-case';
import { Subtask } from '../../domain/entities/subtask.model';

const subtask = (id: string, taskId: string, position: number): Subtask => ({
  id,
  projectId: 'p1',
  taskId,
  title: id,
  points: 1,
  startDate: null,
  endDate: null,
  category: 'development',
  status: 'todo',
  position,
  attachments: [],
  linkedNoteIds: [],
  createdAt: '2026-11-17T10:00:00.000Z',
});

const positions = (subtasks: readonly Subtask[], taskId: string) =>
  subtasks
    .filter((item) => item.taskId === taskId)
    .sort((a, b) => a.position - b.position)
    .map((item) => `${item.id}:${item.position}`);

describe('MoveSubtaskUseCase', () => {
  const useCase = new MoveSubtaskUseCase();
  const base = [
    subtask('a', 't1', 0),
    subtask('b', 't1', 1),
    subtask('c', 't1', 2),
    subtask('x', 't2', 0),
    subtask('y', 't2', 1),
  ];

  it('moves a subtask up and keeps positions dense', () => {
    const result = useCase.execute(base, 'c', 0);

    expect(positions(result, 't1')).toEqual(['c:0', 'a:1', 'b:2']);
  });

  it('moves a subtask down and keeps positions dense', () => {
    const result = useCase.execute(base, 'a', 2);

    expect(positions(result, 't1')).toEqual(['b:0', 'c:1', 'a:2']);
  });

  it('does not touch subtasks of other tasks', () => {
    const result = useCase.execute(base, 'a', 0);

    expect(result.filter((item) => item.taskId === 't2')).toEqual([
      subtask('x', 't2', 0),
      subtask('y', 't2', 1),
    ]);
    expect(positions(result, 't2')).toEqual(['x:0', 'y:1']);
  });

  it('clamps an out of range index to the last position', () => {
    const result = useCase.execute(base, 'a', 99);

    expect(positions(result, 't1')).toEqual(['b:0', 'c:1', 'a:2']);
  });

  it('clamps a negative index to the first position', () => {
    const result = useCase.execute(base, 'c', -3);

    expect(positions(result, 't1')).toEqual(['c:0', 'a:1', 'b:2']);
  });

  it('returns the same reference when nothing changes', () => {
    expect(useCase.execute(base, 'a', 0)).toBe(base);
  });

  it('ignores unknown subtasks', () => {
    expect(useCase.execute(base, 'missing', 0)).toBe(base);
  });

  it('works when sorting positions are stored out of order', () => {
    const shuffled = [subtask('a', 't1', 1), subtask('b', 't1', 0)];

    const result = useCase.execute(shuffled, 'a', 0);

    expect(positions(result, 't1')).toEqual(['a:0', 'b:1']);
  });

  it('does not mutate the original collection', () => {
    const snapshot = [...base];
    useCase.execute(base, 'a', 2);

    expect(base).toEqual(snapshot);
  });
});
