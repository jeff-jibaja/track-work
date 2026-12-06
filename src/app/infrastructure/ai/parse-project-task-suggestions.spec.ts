import { parseProjectTaskReply } from './parse-project-task-suggestions';

describe('parseProjectTaskReply', () => {
  it('parses a questions answer', () => {
    const reply = parseProjectTaskReply(
      '{"questions":["Who owns QA?","Which framework?"]}',
    );

    expect(reply).toEqual({
      kind: 'questions',
      questions: ['Who owns QA?', 'Which framework?'],
    });
  });

  it('parses tasks and normalizes points to allowed values', () => {
    const reply = parseProjectTaskReply(
      '{"tasks":[{"title":"Draft copy","note":"Home and pricing","points":4},{"title":"Design hero","note":"","points":2}]}',
    );

    expect(reply).toEqual({
      kind: 'tasks',
      tasks: [
        // 4 is equidistant from 3 and 5; ties snap to the lower option.
        { title: 'Draft copy', note: 'Home and pricing', points: 3 },
        { title: 'Design hero', note: '', points: 2 },
      ],
    });
  });

  it('tolerates code fences and surrounding prose', () => {
    const reply = parseProjectTaskReply(
      'Here you go:\n```json\n{"tasks":[{"title":"Ship it","note":"n","points":13}]}\n```',
    );

    expect(reply).toEqual({
      kind: 'tasks',
      tasks: [{ title: 'Ship it', note: 'n', points: 13 }],
    });
  });

  it('deduplicates against existing titles (case-insensitive) and itself', () => {
    const reply = parseProjectTaskReply(
      '{"tasks":[{"title":"audit content","note":"","points":1},{"title":"Audit Content","note":"","points":1},{"title":"Fresh work","note":"","points":1},{"title":"Fresh work","note":"","points":1}]}',
      ['Audit Content'],
    );

    expect(reply.kind === 'tasks' && reply.tasks.map((task) => task.title)).toEqual([
      'Fresh work',
    ]);
  });

  it('caps the task list at 8 and drops broken entries', () => {
    const items = Array.from({ length: 12 }, (_, index) => ({
      title: `Task ${index + 1}`,
      note: '',
      points: 3,
    }));
    items.splice(3, 0, { title: '', note: '', points: 3 }, 'junk' as never);

    const reply = parseProjectTaskReply(JSON.stringify({ tasks: items }));

    expect(reply.kind === 'tasks' && reply.tasks.length).toBe(8);
    expect(reply.kind === 'tasks' && reply.tasks[3].title).toBe('Task 4');
  });

  it('falls back to an empty task list on unusable output', () => {
    expect(parseProjectTaskReply('not json at all')).toEqual({ kind: 'tasks', tasks: [] });
    expect(parseProjectTaskReply('{"questions":[]}')).toEqual({ kind: 'tasks', tasks: [] });
  });
});

// HU-021: hours projects normalise estimates to 0.5 h steps.
describe('parseProjectTaskReply (hours)', () => {
  it('normalises task points as hours instead of Fibonacci snapping', () => {
    const reply = parseProjectTaskReply(
      JSON.stringify({
        tasks: [
          { title: 'Wire the form', note: '', points: 2.4 },
          { title: 'Review copy', note: '', points: 900 },
          { title: 'Ship it', note: '', points: 0 },
        ],
      }),
      [],
      'hours',
    );

    expect(reply.kind === 'tasks' && reply.tasks.map((task) => task.points)).toEqual([
      2.5, 500, 0.5,
    ]);
  });

  it('keeps Fibonacci snapping for points projects', () => {
    const reply = parseProjectTaskReply(
      JSON.stringify({ tasks: [{ title: 'Wire the form', note: '', points: 4 }] }),
      [],
      'points',
    );

    expect(reply.kind === 'tasks' && reply.tasks[0].points).toBe(3);
  });
});
