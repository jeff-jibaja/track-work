import {
  countDoneWithPendingSubtasks,
  summarizeProgress,
  summarizeWorkspaceProgress,
} from './board-progress.model';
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
    // Column counts stay column based, but column points are now effective:
    // 'with-subtasks' contributes its subtasks' 6 pts (not its own 8), so
    // Done adds up to 8, matching totalPoints exactly.
    expect(progress.counts).toEqual({ todo: 0, progress: 0, done: 2 });
    expect(progress.points).toEqual({ todo: 0, progress: 0, done: 8 });
  });

  it('keeps todo + in-progress + done equal to the total, even with subtask-driven tasks', () => {
    const tasks = [
      task('todo-plain', 'todo', 2),
      task('progress-plain', 'progress', 5),
      task('done-plain', 'done', 3),
      task('done-with-subtasks', 'done', 13),
    ];
    const subtasksByTask = mapOf([
      subtask('s1', 'done-with-subtasks', 4, 'done'),
      subtask('s2', 'done-with-subtasks', 4, 'todo'),
    ]);

    const progress = summarizeWorkspaceProgress(tasks, subtasksByTask);

    // 'done-with-subtasks' counts its subtasks' 8 pts, not its own 13.
    expect(progress.points).toEqual({ todo: 2, progress: 5, done: 11 });
    expect(progress.totalPoints).toBe(18);
    expect(
      progress.points['todo'] + progress.points['progress'] + progress.points['done'],
    ).toBe(progress.totalPoints);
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

  it('demonstrates the motivating case: 17 tasks, 3 done with pending subtasks, 103 total points', () => {
    // 14 plain tasks (no subtasks): 7 todo, 4 in progress, 3 done.
    const plainTasks = [
      ...Array.from({ length: 7 }, (_, i) => task(`todo-${i}`, 'todo', 5)),
      ...Array.from({ length: 4 }, (_, i) => task(`progress-${i}`, 'progress', 5)),
      ...Array.from({ length: 3 }, (_, i) => task(`done-plain-${i}`, 'done', 6)),
    ];
    // 3 done tasks whose subtasks are NOT all finished (4 done + 6 pending
    // each), the exact shape that used to vanish from the hero's total.
    const pendingDoneTasks = Array.from({ length: 3 }, (_, i) =>
      task(`done-pending-${i}`, 'done', 15),
    );
    const tasks = [...plainTasks, ...pendingDoneTasks];
    expect(tasks).toHaveLength(17);

    const subtasksByTask = mapOf(
      pendingDoneTasks.flatMap((pending) => [
        subtask(`${pending.id}-s1`, pending.id, 4, 'done'),
        subtask(`${pending.id}-s2`, pending.id, 6, 'todo'),
      ]),
    );

    const progress = summarizeWorkspaceProgress(tasks, subtasksByTask);

    expect(progress.total).toBe(17);
    expect(progress.totalPoints).toBe(103);
    // Columns add up to the hero's total exactly: 35 + 20 + 48 = 103.
    expect(progress.points).toEqual({ todo: 35, progress: 20, done: 48 });
    expect(
      progress.points['todo'] + progress.points['progress'] + progress.points['done'],
    ).toBe(progress.totalPoints);

    // The notice the hero shows names exactly these 3 tasks.
    expect(countDoneWithPendingSubtasks(tasks, subtasksByTask)).toBe(3);
  });
});

describe('countDoneWithPendingSubtasks', () => {
  it('counts a done task whose subtasks are not all finished', () => {
    const tasks = [task('a', 'done', 8)];
    const subtasksByTask = mapOf([subtask('s1', 'a', 3, 'done'), subtask('s2', 'a', 3, 'todo')]);

    expect(countDoneWithPendingSubtasks(tasks, subtasksByTask)).toBe(1);
  });

  it('ignores a done task without subtasks', () => {
    const tasks = [task('a', 'done', 5)];

    expect(countDoneWithPendingSubtasks(tasks, new Map())).toBe(0);
  });

  it('ignores a done task whose subtasks are all finished', () => {
    const tasks = [task('a', 'done', 8)];
    const subtasksByTask = mapOf([subtask('s1', 'a', 3, 'done'), subtask('s2', 'a', 3, 'done')]);

    expect(countDoneWithPendingSubtasks(tasks, subtasksByTask)).toBe(0);
  });

  it('ignores tasks outside Done, even with pending subtasks', () => {
    const tasks = [task('a', 'progress', 8)];
    const subtasksByTask = mapOf([subtask('s1', 'a', 3, 'done'), subtask('s2', 'a', 3, 'todo')]);

    expect(countDoneWithPendingSubtasks(tasks, subtasksByTask)).toBe(0);
  });
});
