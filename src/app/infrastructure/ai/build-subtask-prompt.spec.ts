import { describe, expect, it } from 'vitest';
import { buildSubtaskPrompt } from './build-subtask-prompt';
import { Project } from '../../domain/entities/project.model';
import { Subtask } from '../../domain/entities/subtask.model';
import { Task } from '../../domain/entities/task.model';
import { SubtaskSuggestionInput } from '../../domain/ports/ai-suggestion.port';
const project: Project = {
  id: 'p1',
  title: 'Website relaunch',
  description: '',
  startDate: '2026-11-01',
  endDate: '2026-12-01',
  parentId: null,
  measurement: 'points',
  createdAt: '2026-11-01T10:00:00.000Z',
};

const task: Task = {
  id: 't1',
  projectId: 'p1',
  title: 'Refresh the landing page',
  note: '',
  status: 'todo',
  points: 3,
};

const subtasks: readonly Subtask[] = [
  {
    id: 's1',
    projectId: 'p1',
    taskId: 't1',
    title: 'Draft the copy',
    points: 2,
    startDate: null,
    endDate: null,
    category: 'design',
    status: 'done',
    position: 0,
    attachments: [],
    linkedNoteIds: [],
    createdAt: '2026-11-01T10:00:00.000Z',
  },
];

const input: SubtaskSuggestionInput = { project, task, subtasks, today: '2026-11-17' };

describe('buildSubtaskPrompt', () => {
  it('describes the project, the task, the protocol and existing subtasks', () => {
    const prompt = buildSubtaskPrompt(input);

    expect(prompt).toContain('Website relaunch');
    expect(prompt).toContain('Refresh the landing page');
    expect(prompt).toContain('- Draft the copy (design, 2 pts, done)');
    expect(prompt).toContain('points must be one of 1, 2, 3, 5, 8, 13');
  });

  it('asks for 0.5 h steps and labels existing subtasks in hours (HU-021)', () => {
    const prompt = buildSubtaskPrompt({
      ...input,
      project: { ...project, measurement: 'hours' },
    });

    expect(prompt).toContain('an estimate in hours: a multiple of 0.5 between 0.5 and 500');
    expect(prompt).not.toContain('1, 2, 3, 5, 8, 13');
    expect(prompt).toContain('- Draft the copy (design, 2 h, done)');
  });
});
