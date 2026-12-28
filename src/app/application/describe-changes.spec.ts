import {
  describeProjectCreated,
  describeProjectUpdated,
  describeSubtaskCompleted,
  describeSubtaskCreated,
  describeSubtaskDeleted,
  describeSubtaskMoved,
  describeSubtaskUpdated,
  describeTaskCreated,
  describeTaskDeleted,
  describeTaskMoved,
  describeTaskUpdated,
} from './describe-changes';
import { Project } from '../domain/entities/project.model';
import { Subtask } from '../domain/entities/subtask.model';
import { Task } from '../domain/entities/task.model';
import { ActivityDetail } from '../domain/entities/activity.model';
import { formatIsoDate } from './format/format-date';

// microdiff reports keys in insertion order; compare by label so assertions
// stay independent of field order.
const byLabel = (details: readonly ActivityDetail[]) =>
  [...details].sort((a, b) => a.label.localeCompare(b.label));
const day = (iso: string) => formatIsoDate(iso);

const task = (overrides: Partial<Task> = {}): Task => ({
  id: 't1',
  projectId: 'p1',
  title: 'Review the brief',
  note: '',
  status: 'todo',
  points: 3,
  ...overrides,
});

const project = (overrides: Partial<Project> = {}): Project => ({
  id: 'p1',
  title: 'Launch sprint',
  description: '',
  startDate: '2026-11-17',
  endDate: null,
  parentId: null,
  measurement: 'points',
  createdAt: '2026-11-17T10:00:00.000Z',
  ...overrides,
});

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

describe('describeChanges', () => {
  it('describes a created task with points and status only', () => {
    expect(byLabel(describeTaskCreated(task()))).toEqual([
      { label: 'Points', from: '', to: '3 pts' },
      { label: 'Status', from: '', to: 'To do' },
    ]);
  });

  it('describes every edited field of a task with labels', () => {
    const details = byLabel(
      describeTaskUpdated(
        task({ title: 'Review the brief', note: '', points: 3, status: 'todo' }),
        task({ title: 'Review the design brief', note: 'Urgent', points: 5, status: 'done' }),
      ),
    );

    expect(details).toEqual([
      { label: 'Note', from: '', to: 'Urgent' },
      { label: 'Points', from: '3 pts', to: '5 pts' },
      { label: 'Status', from: 'To do', to: 'Done' },
      { label: 'Title', from: 'Review the brief', to: 'Review the design brief' },
    ]);
  });

  it('describes a deleted task with empty new values', () => {
    expect(
      byLabel(describeTaskDeleted(task({ points: 8, status: 'progress' }))),
    ).toEqual([
      { label: 'Points', from: '8 pts', to: '' },
      { label: 'Status', from: 'In progress', to: '' },
    ]);
  });

  it('describes a column move instead of a plain status diff', () => {
    expect(describeTaskMoved(task({ status: 'todo' }), task({ status: 'done' }), 0)).toEqual([
      { label: 'Status', from: 'To do', to: 'Done' },
    ]);
  });

  it('describes a priority change when only the position changes', () => {
    expect(describeTaskMoved(task(), task(), 2)).toEqual([
      { label: 'Priority', from: '', to: 'Position 3' },
    ]);
  });

  it('describes a created project with dates and description', () => {
    expect(
      byLabel(describeProjectCreated(project({ endDate: '2026-12-01' }))),
    ).toEqual([
      { label: 'Description', from: '', to: '' },
      { label: 'End date', from: '', to: day('2026-12-01') },
      { label: 'Start date', from: '', to: day('2026-11-17') },
    ]);
  });

  it('describes project edits, reporting "No date" for cleared dates', () => {
    expect(
      byLabel(
        describeProjectUpdated(
          project({ title: 'Launch sprint', endDate: '2026-12-01' }),
          project({ title: 'Q4 launch', endDate: null }),
        ),
      ),
    ).toEqual([
      { label: 'End date', from: day('2026-12-01'), to: 'No date' },
      { label: 'Title', from: 'Launch sprint', to: 'Q4 launch' },
    ]);
  });

  it('describes a parent change with project titles', () => {
    const projects = [
      project({ id: 'p1', title: 'Root' }),
      project({ id: 'p2', title: 'Child', parentId: 'p1' }),
      project({ id: 'p3', title: 'Other', parentId: null }),
    ];

    expect(
      describeProjectUpdated(
        project({ id: 'p2', title: 'Child', parentId: 'p1' }),
        project({ id: 'p2', title: 'Child', parentId: 'p3' }),
        projects,
      ),
    ).toEqual([{ label: 'Parent', from: 'Root', to: 'Other' }]);

    expect(
      describeProjectUpdated(
        project({ id: 'p2', title: 'Child', parentId: 'p1' }),
        project({ id: 'p2', title: 'Child', parentId: null }),
        projects,
      ),
    ).toEqual([{ label: 'Parent', from: 'Root', to: '' }]);
  });

  it('describes a created subtask with category and dates', () => {
    expect(
      byLabel(
        describeSubtaskCreated(
          subtask({ category: 'qa', startDate: '2026-11-18', endDate: '2026-11-20' }),
        ),
      ),
    ).toEqual([
      { label: 'Category', from: '', to: 'QA' },
      { label: 'End date', from: '', to: day('2026-11-20') },
      { label: 'Points', from: '', to: '2 pts' },
      { label: 'Start date', from: '', to: day('2026-11-18') },
    ]);
  });

  it('describes subtask edits, including a status change', () => {
    expect(
      byLabel(
        describeSubtaskUpdated(
          subtask({ points: 2, status: 'todo' }),
          subtask({ points: 5, status: 'blocked' }),
        ),
      ),
    ).toEqual([
      { label: 'Points', from: '2 pts', to: '5 pts' },
      { label: 'Status', from: 'To do', to: 'Blocked' },
    ]);
  });

  it('describes the completion of a subtask as a status change', () => {
    expect(
      describeSubtaskCompleted(subtask({ status: 'todo' }), subtask({ status: 'done' })),
    ).toEqual([{ label: 'Status', from: 'To do', to: 'Done' }]);
  });

  it('describes a deleted subtask with empty new values', () => {
    expect(byLabel(describeSubtaskDeleted(subtask({ category: 'design' })))).toEqual([
      { label: 'Category', from: 'Design', to: '' },
      { label: 'Points', from: '2 pts', to: '' },
    ]);
  });

  it('describes a subtask reorder as a priority change', () => {
    expect(describeSubtaskMoved(subtask({ position: 0 }), subtask({ position: 2 }))).toEqual([
      { label: 'Priority', from: '#1', to: '#3' },
    ]);
  });
});

describe('estimate units in activity details (HU-021)', () => {
  it('labels created tasks in hours with the Hours field', () => {
    expect(byLabel(describeTaskCreated(task(), 'h'))).toEqual([
      { label: 'Hours', from: '', to: '3 h' },
      { label: 'Status', from: '', to: 'To do' },
    ]);
  });

  it('formats hour estimates with 0.5 steps', () => {
    expect(byLabel(describeTaskUpdated(task({ points: 2.5 }), task({ points: 4 }), 'h'))).toEqual([
      { label: 'Hours', from: '2.5 h', to: '4 h' },
    ]);
  });

  it('labels deleted subtasks in hours', () => {
    expect(byLabel(describeSubtaskDeleted(subtask(), 'h'))).toEqual([
      { label: 'Category', from: 'Development', to: '' },
      { label: 'Hours', from: '2 h', to: '' },
    ]);
  });

  it('records a measurement change on project.updated', () => {
    const details = byLabel(
      describeProjectUpdated(project({ measurement: 'points' }), project({ measurement: 'hours' })),
    );

    expect(details).toEqual([{ label: 'Measurement', from: 'Points', to: 'Hours' }]);
  });
});
