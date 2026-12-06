import {
  MAX_CLARIFICATION_ROUNDS,
  MAX_TASK_SUGGESTIONS,
  ProjectTaskReply,
  snapPoints,
  TaskSuggestion,
} from '../../domain/entities/project-task-suggestion.model';
import { DEFAULT_MEASUREMENT, Measurement } from '../../domain/entities/project.model';
import { normalizeHours } from '../../domain/entities/estimate.model';

/** Extracts the first JSON object from a model answer, tolerating code fences. */
function readPayload(content: string): unknown {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();

  const candidates = new Set<string>([cleaned]);

  const objectStart = cleaned.indexOf('{');
  const objectEnd = cleaned.lastIndexOf('}');
  if (objectStart >= 0 && objectEnd > objectStart) {
    candidates.add(cleaned.slice(objectStart, objectEnd + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate) as unknown;
    } catch {
      // Try the next candidate.
    }
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Normalises whatever the model returned: questions (capped at the round
 * budget) or safe task proposals, deduplicated against existing titles and
 * each other, with points snapped to 1/2/3/5/8/13 and capped at 8.
 */
export function parseProjectTaskReply(
  content: string,
  existingTitles: readonly string[] = [],
  measurement: Measurement = DEFAULT_MEASUREMENT,
): ProjectTaskReply {
  const payload = readPayload(content);
  if (!isRecord(payload)) {
    return { kind: 'tasks', tasks: [] };
  }

  const rawQuestions = payload['questions'];
  if (Array.isArray(rawQuestions)) {
    const questions = rawQuestions
      .filter((question): question is string => typeof question === 'string')
      .map((question) => question.trim())
      .filter((question) => question.length > 0)
      .slice(0, MAX_CLARIFICATION_ROUNDS);
    if (questions.length > 0) {
      return { kind: 'questions', questions };
    }
  }

  const rawTasks = payload['tasks'];
  const list = Array.isArray(rawTasks) ? rawTasks : [];

  const existing = new Set(existingTitles.map((title) => title.trim().toLowerCase()));
  const tasks: TaskSuggestion[] = [];
  const seen = new Set<string>();

  for (const item of list) {
    if (!isRecord(item)) {
      continue;
    }

    const title = typeof item['title'] === 'string' ? item['title'].trim() : '';
    const key = title.toLowerCase();
    if (!title || seen.has(key) || existing.has(key)) {
      continue;
    }

    const note = typeof item['note'] === 'string' ? item['note'].trim() : '';
    // HU-021: snapped to Fibonacci points, or normalised to 0.5 h steps.
    const points =
      measurement === 'hours'
        ? normalizeHours(typeof item['points'] === 'number' ? item['points'] : Number(item['points']))
        : snapPoints(
            typeof item['points'] === 'number' ? item['points'] : Number(item['points']),
          );

    tasks.push({ title, note, points: Number.isFinite(points) ? points : 3 });
    seen.add(key);

    if (tasks.length >= MAX_TASK_SUGGESTIONS) {
      break;
    }
  }

  return { kind: 'tasks', tasks };
}
