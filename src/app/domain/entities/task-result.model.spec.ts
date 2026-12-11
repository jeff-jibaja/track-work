import { describe, expect, it } from 'vitest';
import {
  MAX_TASK_RESULT_LENGTH,
  isBlankTaskResult,
  normalizeTaskResultBody,
  sortTaskResults,
  TaskResult,
} from './task-result.model';

function result(id: string, createdAt: string, body = 'done'): TaskResult {
  return { id, projectId: 'p1', taskId: 't1', body, createdAt };
}

describe('task result model', () => {
  it('normalises line endings and trims the outer whitespace', () => {
    expect(normalizeTaskResultBody('  first\r\nsecond\r\n  ')).toBe('first\nsecond');
  });

  it('clamps long bodies instead of rejecting them', () => {
    const body = normalizeTaskResultBody('x'.repeat(MAX_TASK_RESULT_LENGTH + 25));
    expect(body).toHaveLength(MAX_TASK_RESULT_LENGTH);
  });

  it('detects blank drafts', () => {
    expect(isBlankTaskResult({ body: ' \n\t ' })).toBe(true);
    expect(isBlankTaskResult({ body: 'Changed the copy' })).toBe(false);
  });

  it('sorts newest first and breaks ties by id', () => {
    const sorted = sortTaskResults([
      result('b', '2026-11-02T09:00:00.000Z'),
      result('a', '2026-11-02T09:00:00.000Z'),
      result('c', '2026-11-03T09:00:00.000Z'),
    ]);
    expect(sorted.map((entry) => entry.id)).toEqual(['c', 'a', 'b']);
  });

  it('does not mutate the input array', () => {
    const input = [
      result('a', '2026-11-02T09:00:00.000Z'),
      result('b', '2026-11-03T09:00:00.000Z'),
    ];
    sortTaskResults(input);
    expect(input.map((entry) => entry.id)).toEqual(['a', 'b']);
  });
});
