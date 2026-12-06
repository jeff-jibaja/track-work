import { parseSubtaskSuggestions } from './parse-subtask-suggestions';

describe('parseSubtaskSuggestions', () => {
  it('parses an object payload wrapped in a code fence', () => {
    const content = [
      'Here are my suggestions:',
      '```json',
      JSON.stringify({
        subtasks: [{ title: 'Draft outline', points: 5, category: 'analysis' }],
      }),
      '```',
    ].join('\n');

    expect(parseSubtaskSuggestions(content)).toEqual([
      {
        title: 'Draft outline',
        points: 5,
        category: 'analysis',
        startDate: null,
        endDate: null,
      },
    ]);
  });

  it('parses a bare array without a wrapper object', () => {
    const content = JSON.stringify([
      { title: 'Design mockups', points: 3, category: 'design' },
    ]);

    expect(parseSubtaskSuggestions(content)).toEqual([
      {
        title: 'Design mockups',
        points: 3,
        category: 'design',
        startDate: null,
        endDate: null,
      },
    ]);
  });

  it('falls back to the default category for unknown categories', () => {
    const content = JSON.stringify([
      { title: 'Mystery work', points: 2, category: 'procrastinating' },
    ]);

    expect(parseSubtaskSuggestions(content)[0].category).toBe('development');
  });

  it('clamps bad points to a usable value', () => {
    const content = JSON.stringify([
      { title: 'Zero', points: 0 },
      { title: 'Not a number', points: 'many' },
      { title: 'Huge', points: 999 },
    ]);

    const points = parseSubtaskSuggestions(content).map((item) => item.points);

    expect(points).toEqual([3, 3, 100]);
  });

  it('drops duplicated titles, keeping the first occurrence', () => {
    const content = JSON.stringify([
      { title: 'Draft outline', points: 2 },
      { title: 'draft Outline', points: 8 },
      { title: 'Other work', points: 3 },
    ]);

    const suggestions = parseSubtaskSuggestions(content);

    expect(suggestions.map((item) => item.title)).toEqual(['Draft outline', 'Other work']);
    expect(suggestions[0].points).toBe(2);
  });

  it('drops broken dates instead of producing an invalid range', () => {
    const content = JSON.stringify([
      { title: 'Bad formats', startDate: '18/11/2026', endDate: '2026-11-20' },
      { title: 'Backwards', startDate: '2026-11-20', endDate: '2026-11-18' },
      { title: 'Good', startDate: '2026-11-18', endDate: '2026-11-20' },
    ]);

    expect(parseSubtaskSuggestions(content)).toEqual([
      // A missing start date leaves a valid end date intact.
      {
        title: 'Bad formats',
        points: 3,
        category: 'development',
        startDate: null,
        endDate: '2026-11-20',
      },
      { title: 'Backwards', points: 3, category: 'development', startDate: null, endDate: null },
      {
        title: 'Good',
        points: 3,
        category: 'development',
        startDate: '2026-11-18',
        endDate: '2026-11-20',
      },
    ]);
  });

  it('skips entries without a usable title', () => {
    const content = JSON.stringify([{ title: '   ' }, { points: 2 }, { title: 'Valid' }]);

    expect(parseSubtaskSuggestions(content).map((item) => item.title)).toEqual(['Valid']);
  });

  it('returns nothing for unparseable content', () => {
    expect(parseSubtaskSuggestions('I cannot help with that.')).toEqual([]);
  });
});

// HU-021: hours projects normalise estimates to 0.5 h steps.
describe('parseSubtaskSuggestions (hours)', () => {
  it('normalises suggestion points as hours', () => {
    const suggestions = parseSubtaskSuggestions(
      JSON.stringify({
        subtasks: [{ title: 'Draft outline', points: 1.2, category: 'design' }],
      }),
      'hours',
    );

    expect(suggestions[0].points).toBe(1);
  });
});
