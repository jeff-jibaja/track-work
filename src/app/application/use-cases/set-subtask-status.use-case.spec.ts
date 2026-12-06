import { SetSubtaskStatusUseCase } from './set-subtask-status.use-case';
import { Subtask } from '../../domain/entities/subtask.model';

function subtask(id: string, status: Subtask['status']): Subtask {
  return {
    id,
    projectId: 'p1',
    taskId: 't1',
    title: id,
    points: 2,
    startDate: null,
    endDate: null,
    category: 'development',
    status,
    position: 0,
    attachments: [],
    linkedNoteIds: [],
    createdAt: '2026-11-17T10:00:00.000Z',
  };
}

describe('SetSubtaskStatusUseCase', () => {
  const useCase = new SetSubtaskStatusUseCase();

  it('sets the status of the requested subtask', () => {
    const result = useCase.execute([subtask('s1', 'todo')], 's1', 'blocked');

    expect(result[0]['status']).toBe('blocked');
  });

  it('leaves every other subtask untouched', () => {
    const base = [subtask('s1', 'todo'), subtask('s2', 'done')];

    const result = useCase.execute(base, 's1', 'in-progress');

    expect(result[1]).toBe(base[1]);
    expect(result[1]['status']).toBe('done');
  });

  it('returns the same array when the status is already set', () => {
    const base = [subtask('s1', 'done')];

    expect(useCase.execute(base, 's1', 'done')).toBe(base);
  });

  it('returns the same array when the id does not exist', () => {
    const base = [subtask('s1', 'todo')];

    expect(useCase.execute(base, 'missing', 'done')).toBe(base);
  });
});
