import { SubtaskSuggestionInput } from '../../domain/ports/ai-suggestion.port';
import { projectUnit } from '../../domain/entities/project.model';

/**
 * Prompt sent to every provider. Asking for a JSON object (instead of a bare
 * array) keeps the answer valid for providers that support JSON mode.
 *
 * HU-021: the estimation rule follows the project's measurement — Fibonacci
 * options for points, 0.5 steps between 0.5 and 500 for hours. The JSON field
 * stays `points` in both cases (the stored estimate field is not renamed).
 */
export function buildSubtaskPrompt(input: SubtaskSuggestionInput): string {
  const { project, task, subtasks, today } = input;
  const unit = projectUnit(project);

  const existing = subtasks
    .map(
      (subtask) =>
        `- ${subtask.title} (${subtask.category}, ${subtask.points} ${unit}${
          subtask.status === 'done' ? ', done' : ''
        })`,
    )
    .join('\n');

  const estimateRule =
    unit === 'h'
      ? '- points must be an estimate in hours: a multiple of 0.5 between 0.5 and 500.'
      : '- points must be one of 1, 2, 3, 5, 8, 13.';

  return [
    'You are a senior delivery lead. Break one task into concrete, schedulable subtasks.',
    '',
    'Return ONLY valid JSON, with no markdown, using this shape:',
    '{"subtasks":[{"title":"Short imperative title","points":3,"category":"development","startDate":"YYYY-MM-DD","endDate":"YYYY-MM-DD"}]}',
    '',
    'Rules:',
    '- Propose 3 to 6 subtasks, ordered by priority (most important first).',
    estimateRule,
    '- category must be one of analysis, development, qa, implementation, design, ops.',
    '- startDate and endDate must be YYYY-MM-DD, inside the project window and never before today.',
    '- Use null for a date you cannot infer.',
    '- Do not repeat existing subtasks.',
    '- Write titles in the same language as the project.',
    '',
    `Today: ${today}`,
    '',
    'Project:',
    `Title: ${project.title}`,
    `Description: ${project.description || 'No description'}`,
    `Start date: ${project.startDate}`,
    `End date: ${project.endDate ?? 'Open'}`,
    '',
    'Task:',
    `Title: ${task.title}`,
    `Note: ${task.note || 'No note'}`,
    `Status: ${task.status}`,
    `Points: ${task.points}`,
    '',
    'Existing subtasks:',
    existing || 'None',
  ].join('\n');
}
