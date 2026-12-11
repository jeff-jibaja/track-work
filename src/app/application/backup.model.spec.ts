import { describe, expect, it } from 'vitest';
import { ActivityEntry } from '../domain/entities/activity.model';
import { AiSettings, DEFAULT_AI_SETTINGS } from '../domain/entities/ai-settings.model';
import { Project } from '../domain/entities/project.model';
import { Subtask } from '../domain/entities/subtask.model';
import { Task } from '../domain/entities/task.model';
import { TaskResult } from '../domain/entities/task-result.model';
import { assembleBackup, validateBackup, WorkspaceBackup } from './backup.model';

const project: Project = {
  id: 'p1',
  title: 'Launch sprint',
  description: '',
  startDate: '2026-11-01',
  endDate: null,
  parentId: null,
  measurement: 'points',
  createdAt: '2026-11-01T10:00:00.000Z',
};

const task: Task = {
  id: 't1',
  projectId: 'p1',
  title: 'Ship the pricing page',
  note: '',
  status: 'done',
  points: 5,
};

const taskResult: TaskResult = {
  id: 'r1',
  projectId: 'p1',
  taskId: 't1',
  body: 'Shipped the copy and linked the note.',
  createdAt: '2026-11-02T10:00:00.000Z',
};

const subtask: Subtask = {
  id: 's1',
  projectId: 'p1',
  taskId: 't1',
  title: 'Review copy',
  points: 2,
  startDate: null,
  endDate: null,
  category: 'qa',
  status: 'done',
  position: 0,
  attachments: [
    { id: 'a1', fileName: 'shot.png', mimeType: 'image/png', size: 4 },
  ],
  linkedNoteIds: [],
  createdAt: '2026-11-02T09:00:00.000Z',
};

const aiSettings: AiSettings = { ...DEFAULT_AI_SETTINGS };

const note = {
  id: 'n1',
  projectId: 'p1',
  kind: 'text' as const,
  title: 'Meeting notes',
  body: 'hello',
  attachment: null,
  createdAt: '2026-11-02T08:00:00.000Z',
};

const activity: ActivityEntry = {
  id: 'e1',
  projectId: 'p1',
  type: 'task.created',
  at: '2026-11-02T09:05:00.000Z',
  subject: 'Ship the pricing page',
  details: [{ label: 'Points', from: '', to: '5 pts' }],
};

function baseBackup(): WorkspaceBackup {
  return assembleBackup({
    projects: [project],
    tasks: [task],
    subtasks: [subtask],
    taskResults: [taskResult],
    notes: [note],
    activity: [activity],
    aiSettings,
    attachments: [
      {
        key: 'subtask:s1:a1',
        fileName: 'shot.png',
        mimeType: 'image/png',
        size: 4,
        data: btoa('data'),
      },
    ],
  });
}

describe('validateBackup', () => {
  it('accepts a well-formed backup', () => {
    const result = validateBackup(JSON.parse(JSON.stringify(baseBackup())));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.backup.projects).toHaveLength(1);
      expect(result.backup.attachments).toHaveLength(1);
    }
  });

  it('rejects unknown formats and versions', () => {
    const wrong = { ...baseBackup(), format: 'other' };
    expect(validateBackup(wrong).ok).toBe(false);
    const old = { ...baseBackup(), version: 99 };
    expect(validateBackup(old).ok).toBe(false);
  });

  it('rejects malformed JSON objects', () => {
    expect(validateBackup(null).ok).toBe(false);
    expect(validateBackup('nope').ok).toBe(false);
    expect(validateBackup({}).ok).toBe(false);
  });

  it('rejects tasks pointing at unknown projects', () => {
    const backup = baseBackup();
    const broken = { ...backup, tasks: [{ ...task, projectId: 'ghost' }] };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('unknown project');
  });

  it('accepts older backups that predate task results', () => {
    const { taskResults: _omitted, ...legacy } = baseBackup();
    const result = validateBackup(JSON.parse(JSON.stringify(legacy)));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.backup.taskResults).toEqual([]);
    }
  });

  it('rejects task results referencing unknown tasks', () => {
    const backup = baseBackup();
    const broken = { ...backup, taskResults: [{ ...taskResult, taskId: 'ghost' }] };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('unknown task');
  });

  it('rejects task results whose project differs from their task project', () => {
    const backup = baseBackup();
    const broken = {
      ...backup,
      projects: [...backup.projects, { ...project, id: 'p2' }],
      taskResults: [{ ...taskResult, projectId: 'p2' }],
    };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("task's project");
  });

  it('rejects duplicate entity ids', () => {
    const backup = baseBackup();
    const broken = { ...backup, tasks: [task, { ...task }] };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('Duplicate task id');
  });

  it('rejects subtasks referencing unknown tasks', () => {
    const backup = baseBackup();
    const broken = { ...backup, subtasks: [{ ...subtask, taskId: 'ghost' }] };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('unknown task');
  });

  it('rejects subtasks whose project differs from their task project', () => {
    const other: Project = { ...project, id: 'p2' };
    const backup = baseBackup();
    const broken = {
      ...backup,
      projects: [project, other],
      subtasks: [{ ...subtask, projectId: 'p2' }],
    };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("does not belong");
  });

  it('rejects invalid subtask statuses', () => {
    const backup = baseBackup();
    const broken = { ...backup, subtasks: [{ ...subtask, status: 'paused' }] };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('invalid status');
  });

  it('rejects cyclic project hierarchies', () => {
    const child: Project = { ...project, id: 'p2', parentId: 'p3' };
    const grandchild: Project = { ...project, id: 'p3', parentId: 'p2' };
    const backup = baseBackup();
    const broken = { ...backup, projects: [project, child, grandchild] };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('own ancestor');
  });

  it('rejects notes pointing at unknown projects', () => {
    const backup = baseBackup();
    const broken = { ...backup, notes: [{ ...note, projectId: 'ghost' }] };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('unknown project');
  });

  it('rejects invalid note kinds', () => {
    const backup = baseBackup();
    const broken = { ...backup, notes: [{ ...note, kind: 'video' }] };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('invalid kind');
  });

  it('rejects activity entries with unknown types or projects', () => {
    const backup = baseBackup();
    const badType = { ...backup, activity: [{ ...activity, type: 'exploded' }] };
    expect(validateBackup(badType).ok).toBe(false);
    const badProject = { ...backup, activity: [{ ...activity, projectId: 'ghost' }] };
    expect(validateBackup(badProject).ok).toBe(false);
  });

  it('rejects AI settings with an unknown active provider', () => {
    const backup = baseBackup();
    const broken = { ...backup, aiSettings: { ...aiSettings, active: 'nope' } };
    const result = validateBackup(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('active provider');
  });

  it('rejects attachments with unknown owners or size mismatches', () => {
    const backup = baseBackup();
    const ghost = { ...baseBackup().attachments[0], key: 'subtask:ghost:a1' };
    expect(validateBackup({ ...backup, attachments: [ghost] }).ok).toBe(false);

    const badId = { ...baseBackup().attachments[0], key: 'subtask:s1:zzz' };
    expect(validateBackup({ ...backup, attachments: [badId] }).ok).toBe(false);

    const wrongSize = { ...baseBackup().attachments[0], size: 999 };
    const result = validateBackup({ ...backup, attachments: [wrongSize] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('does not match its size');

    const unknownNote = { ...baseBackup().attachments[0], key: 'ghost-note' };
    expect(validateBackup({ ...backup, attachments: [unknownNote] }).ok).toBe(false);
  });

  it('accepts note attachments keyed by note id', () => {
    const backup = baseBackup();
    const noteBinary = {
      key: 'n1',
      fileName: 'brief.md',
      mimeType: 'text/markdown',
      size: 2,
      data: btoa('hi'),
    };
    const result = validateBackup({ ...backup, attachments: [noteBinary] });
    expect(result.ok).toBe(true);
  });

  it('rejects empty tasks (points < 1)', () => {
    const backup = baseBackup();
    const broken = { ...backup, tasks: [{ ...task, points: 0 }] };
    expect(validateBackup(broken).ok).toBe(false);
  });
});

describe('assembleBackup', () => {
  it('stamps the format, version and export date', () => {
    const backup = baseBackup();
    expect(backup.format).toBe('track-work-backup');
    expect(backup.version).toBe(1);
    expect(new Date(backup.exportedAt).getTime()).not.toBeNaN();
  });

  it('survives a JSON round-trip through validation', () => {
    const backup = baseBackup();
    const result = validateBackup(JSON.parse(JSON.stringify(backup)));
    expect(result.ok).toBe(true);
  });
});
