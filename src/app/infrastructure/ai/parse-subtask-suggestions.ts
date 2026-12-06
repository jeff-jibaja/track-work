import { isIsoDate, isValidDateRange } from '../../domain/entities/project.model';
import { DEFAULT_MEASUREMENT, Measurement } from '../../domain/entities/project.model';
import {
  DEFAULT_SUBTASK_CATEGORY,
  isSubtaskCategory,
  SubtaskSuggestion,
} from '../../domain/entities/subtask.model';
import { normalizeEstimate } from '../../domain/entities/estimate.model';

const MAX_SUGGESTIONS = 8;

/** Extracts the first JSON payload from a model answer, tolerating code fences. */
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

  const arrayStart = cleaned.indexOf('[');
  const arrayEnd = cleaned.lastIndexOf(']');
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    candidates.add(cleaned.slice(arrayStart, arrayEnd + 1));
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
 * Normalises whatever the model returned into safe suggestions: unknown
 * categories fall back, points are clamped, broken dates are dropped and
 * duplicated titles are removed.
 */
export function parseSubtaskSuggestions(
  content: string,
  measurement: Measurement = DEFAULT_MEASUREMENT,
): readonly SubtaskSuggestion[] {
  const payload = readPayload(content);
  const list = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload['subtasks'])
      ? payload['subtasks']
      : [];

  const suggestions: SubtaskSuggestion[] = [];
  const seen = new Set<string>();

  for (const item of list) {
    if (!isRecord(item)) {
      continue;
    }

    const title = typeof item['title'] === 'string' ? item['title'].trim() : '';
    const key = title.toLowerCase();
    if (!title || seen.has(key)) {
      continue;
    }

    let startDate = isIsoDate(item['startDate']) ? item['startDate'] : null;
    let endDate = isIsoDate(item['endDate']) ? item['endDate'] : null;
    if (!isValidDateRange(startDate ?? '', endDate)) {
      startDate = null;
      endDate = null;
    }

    suggestions.push({
      title,
      // HU-021: normalised in the project's unit (points or 0.5 h steps).
      points: normalizeEstimate(item['points'], measurement),
      category: isSubtaskCategory(item['category']) ? item['category'] : DEFAULT_SUBTASK_CATEGORY,
      startDate,
      endDate,
    });
    seen.add(key);

    if (suggestions.length >= MAX_SUGGESTIONS) {
      break;
    }
  }

  return suggestions;
}
