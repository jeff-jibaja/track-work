import { buildProjectTaskMessages } from './build-project-task-prompt';
import { ChatMessage, MAX_CLARIFICATION_ROUNDS } from '../../domain/entities/project-task-suggestion.model';
import { ProjectTaskSuggestionContext } from '../../domain/ports/project-task-suggestion.port';
import { Project } from '../../domain/entities/project.model';
import { Task } from '../../domain/entities/task.model';
import { ProjectNote } from '../../domain/entities/project-note.model';

const project: Project = {
  id: 'leaf',
  title: 'Website relaunch',
  description: 'Refresh the public site',
  startDate: '2026-11-01',
  endDate: '2026-12-01',
  parentId: 'root',
  measurement: 'points',
  createdAt: '2026-11-01T10:00:00.000Z',
};

const root: Project = {
  id: 'root',
  title: 'Growth program',
  description: 'Grow signups',
  startDate: '2026-10-01',
  endDate: '2027-01-01',
  parentId: null,
  measurement: 'points',
  createdAt: '2026-10-01T10:00:00.000Z',
};

const existingTasks: readonly Task[] = [
  { id: 't1', projectId: 'leaf', title: 'Audit content', note: '', status: 'todo', points: 3 },
];

const context: ProjectTaskSuggestionContext = {
  project,
  ancestors: [root],
  existingTasks,
  notes: [],
  contextText: 'Note "Kickoff":\nAgreed on scope',
  today: '2026-11-17',
};

describe('buildProjectTaskMessages', () => {
  it('includes the active project, ancestors, existing tasks, notes and today', () => {
    const messages = buildProjectTaskMessages(context);
    const text = messages.map((message) => message.content).join('\n');

    expect(text).toContain('Website relaunch');
    expect(text).toContain('Refresh the public site');
    expect(text).toContain('Growth program');
    expect(text).toContain('Audit content');
    expect(text).toContain('Agreed on scope');
    expect(text).toContain('Today: 2026-11-17');
  });

  it('describes the JSON protocol with both shapes', () => {
    const text = buildProjectTaskMessages(context)
      .map((message) => message.content)
      .join('\n');

    expect(text).toContain('"questions"');
    expect(text).toContain('"tasks"');
    expect(text).toContain('1, 2, 3, 5, 8, 13');
  });

  it('appends the clarifying history in order', () => {
    const history: readonly ChatMessage[] = [
      { role: 'assistant', content: '{"questions":["Who designs?"]}' },
      { role: 'user', content: 'The in-house designer.' },
    ];

    const messages = buildProjectTaskMessages(context, history);

    expect(messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
    ]);
    expect(messages[3].content).toBe('The in-house designer.');
  });

  it('forces the task list after the clarification cap', () => {
    const history: readonly ChatMessage[] = Array.from(
      { length: MAX_CLARIFICATION_ROUNDS },
      (_, index): ChatMessage[] => [
        { role: 'assistant', content: `{"questions":["Q${index}"]}` },
        { role: 'user', content: `A${index}` },
      ],
    ).flat();

    const messages = buildProjectTaskMessages(context, history);
    const last = messages[messages.length - 1];

    expect(last.role).toBe('user');
    expect(last.content).toContain('Has alcanzado el número máximo de rondas de aclaración');
  });

  it('does not add the force instruction before the cap', () => {
    const messages = buildProjectTaskMessages(context);

    expect(messages.some((message) => message.content.includes('Do not ask more questions'))).toBe(
      false,
    );
  });

  it('asks for Fibonacci points for points projects (HU-021)', () => {
    const text = buildProjectTaskMessages(context)
      .map((message) => message.content)
      .join('\n');

    expect(text).toContain('points must be one of 1, 2, 3, 5, 8, 13');
    expect(text).toContain('(3 pts, todo)');
  });

  it('asks for 0.5 h steps for hours projects (HU-021)', () => {
    const hoursContext: ProjectTaskSuggestionContext = {
      ...context,
      project: { ...project, measurement: 'hours' },
    };

    const text = buildProjectTaskMessages(hoursContext)
      .map((message) => message.content)
      .join('\n');

    expect(text).toContain('a multiple of 0.5 between 0.5 and 500');
    expect(text).not.toContain('1, 2, 3, 5, 8, 13');
    expect(text).toContain('(3 h, todo)');
  });
});
