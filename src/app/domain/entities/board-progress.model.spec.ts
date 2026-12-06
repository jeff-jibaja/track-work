import { summarizeProgress, summarizeWorkspaceProgress } from './board-progress.model';
import { Subtask } from './subtask.model';
import { effectiveTask } from './task-progress.model';
import { Task } from './task.model';

function task(id: string, status: Task['status'], points: number): Task {
  return { id, projectId: 'default', title: id, note: '', status, points };
}

function subtask(id: string, taskId: string, points: number, status: Subtask['status']): Subtask {
  return {
    id,
    projectId: 'default',
    taskId,
    title: id,
    points,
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

function mapOf(subtasks: readonly Subtask[]): ReadonlyMap<string, readonly Subtask[]> {
  const map = new Map<string, readonly Subtask[]>();
  for (const subtask of subtasks) {
    const list = map.get(subtask.taskId);
    map.set(subtask.taskId, list ? [...list, subtask] : [subtask]);
  }
  return map;
}

const zeroCounts = { todo: 0, progress: 0, done: 0 };

describe('summarizeProgress', () => {
  it('returns an empty summary for an empty board', () => {
    expect(summarizeProgress([])).toEqual({
      total: 0,
      done: 0,
      percent: 0,
      totalPoints: 0,
      donePoints: 0,
      counts: zeroCounts,
      points: zeroCounts,
    });
  });

  it('weights progress by points and keeps task counts', () => {
    const tasks = [
      task('a', 'todo', 3),
      task('b', 'todo', 1),
      task('c', 'progress', 5),
      task('d', 'done', 5),
    ];

    expect(summarizeProgress(tasks)).toEqual({
      total: 4,
      done: 1,
      percent: 36,
      totalPoints: 14,
      donePoints: 5,
      counts: { todo: 2, progress: 1, done: 1 },
      points: { todo: 4, progress: 5, done: 5 },
    });
  });

  it('is finer than counting tasks: one heavy done task can beat three cheap ones', () => {
    const tasks = [
      task('heavy', 'done', 8),
      task('cheap-a', 'todo', 1),
      task('cheap-b', 'todo', 1),
      task('cheap-c', 'todo', 1),
    ];

    const progress = summarizeProgress(tasks);

    expect(progress.percent).toBe(73);
    expect(progress.done / progress.total).toBe(0.25);
  });

  it('rounds to the closest integer', () => {
    const tasks = [task('a', 'done', 7), task('b', 'todo', 3)];

    expect(summarizeProgress(tasks).percent).toBe(70);
  });
});

describe('effectiveTask', () => {
  it('falls back to column status when the task has no subtasks', () => {
    expect(effectiveTask(task('a', 'done', 5), [])).toEqual({ donePoints: 5, totalPoints: 5 });
    expect(effectiveTask(task('a', 'todo', 5), [])).toEqual({ donePoints: 0, totalPoints: 5 });
  });

  it('derives points from subtask progress when they carry points', () => {
    const subtasks = [subtask('s1', 'a', 3, 'done'), subtask('s2', 'a', 2, 'todo')];

    expect(effectiveTask(task('a', 'done', 8), subtasks)).toEqual({
      donePoints: 3,
      totalPoints: 5,
    });
  });

  it('never counts blocked or in-progress subtasks as done', () => {
    const subtasks = [
      subtask('s1', 'a', 3, 'blocked'),
      subtask('s2', 'a', 2, 'in-progress'),
    ];

    expect(effectiveTask(task('a', 'done', 8), subtasks)).toEqual({
      donePoints: 0,
      totalPoints: 5,
    });
  });

  it('falls back to column status when every subtask has zero points', () => {
    const subtasks = [subtask('s1', 'a', 0, 'done')];

    // Zero points normalize away, but the total is still 0: column rule wins.
    expect(effectiveTask(task('a', 'todo', 5), subtasks)).toEqual({
      donePoints: 0,
      totalPoints: 5,
    });
  });
});

describe('summarizeWorkspaceProgress', () => {
  it('mixes subtask-driven tasks with column-driven ones', () => {
    const tasks = [
      task('with-subtasks', 'done', 8),
      task('plain', 'done', 2),
    ];
    const subtasksByTask = mapOf([
      subtask('s1', 'with-subtasks', 3, 'done'),
      subtask('s2', 'with-subtasks', 3, 'todo'),
    ]);

    const progress = summarizeWorkspaceProgress(tasks, subtasksByTask);

    expect(progress.donePoints).toBe(5); // 3 from subtasks + 2 from the plain done task
    expect(progress.totalPoints).toBe(8); // 6 from subtasks + 2 from the plain task
    expect(progress.percent).toBe(63); // 5 / 8 rounded
    // Column metrics stay untouched.
    expect(progress.counts).toEqual({ todo: 0, progress: 0, done: 2 });
    expect(progress.points).toEqual({ todo: 0, progress: 0, done: 10 });
  });

  it('ignores the column status of a task driven by subtasks', () => {
    const tasks = [task('a', 'done', 13)];
    const subtasksByTask = mapOf([subtask('s1', 'a', 5, 'done'), subtask('s2', 'a', 5, 'blocked')]);

    const progress = summarizeWorkspaceProgress(tasks, subtasksByTask);

    expect(progress.donePoints).toBe(5);
    expect(progress.percent).toBe(50);
  });

  it('falls back to column status when a task has no subtasks', () => {
    const progress = summarizeWorkspaceProgress([task('a', 'done', 3)], new Map());

    expect(progress.donePoints).toBe(3);
    expect(progress.totalPoints).toBe(3);
    expect(progress.percent).toBe(100);
  });
});
