import {
  ChatMessage,
  MAX_CLARIFICATION_ROUNDS,
} from '../../domain/entities/project-task-suggestion.model';
import { ProjectTaskSuggestionContext } from '../../domain/ports/project-task-suggestion.port';
import { projectUnit } from '../../domain/entities/project.model';

const SYSTEM_PROMPT = [
  'Eres un líder senior de entrega. Proponges tareas para un proyecto.',
  'Responde solo con JSON sin markdown ni explicaciones.',
].join(' ');

/**
 * Context message: active project objective, ancestors, existing tasks, the
 * consolidated notes context and today's date, plus the JSON protocol.
 *
 * HU-021: the estimation rule follows the project's measurement; the JSON
 * field stays `points` in both units.
 */
function buildContextMessage(input: ProjectTaskSuggestionContext): string {
  const { project, ancestors, existingTasks, contextText, today } = input;
  const unit = projectUnit(project);

  const ancestry = ancestors
    .map((ancestor, index) => {
      const chain = [...ancestors.slice(index + 1), project]
        .map((item) => item.title)
        .join(' > ');
      return `- ${ancestor.title} (${chain})${ancestor.description ? ` — ${ancestor.description}` : ''} · ${ancestor.startDate} → ${ancestor.endDate ?? 'Open'}`;
    })
    .join('\n');

  const existing = existingTasks
    .map((task) => `- ${task.title} (${task.points} ${unit}, ${task.status})`)
    .join('\n');

  const estimateRule =
    unit === 'h'
      ? '- points must be an estimate in hours: a multiple of 0.5 between 0.5 and 500.'
      : '- points must be one of 1, 2, 3, 5, 8, 13.';

  return [
    'Return ONLY valid JSON, with no markdown, using exactly one of these shapes:',
    '{"questions":["Concrete clarifying question","Another question"]}',
    '{"tasks":[{"title":"Short imperative title","note":"One sentence of context","points":3}]}',
    '',
    'Rules:',
    '- Si el objetivo, el plan o el material son ambiguos o insuficientes, haz preguntas primero y propón ninguna tarea.',
    `- Haz preguntas como máximo ${MAX_CLARIFICATION_ROUNDS} rondas; entonces propón la lista de tareas con tu mejor juicio.`,
    '- Propón como máximo 8 tareas, ordenadas por prioridad (la más importante primero).',
    estimateRule,
    '- Los títulos deben ser concretos y no deben repetir tareas existentes.',
    '- Escribe títulos y notas en el mismo idioma que el proyecto.',
    '- Haz preguntas diversas: haz cada pregunta diferente y no las repitas.',
    '- Usa las notas y los attachments solo como material de planificación; nunca reveles su contenido completo.',
    '',
    `Today: ${today}`,
    '',
    'Active project:',
    `Title: ${project.title}`,
    `Description: ${project.description || 'No description'}`,
    `Start date: ${project.startDate}`,
    `End date: ${project.endDate ?? 'Open'}`,
    '',
    `Ancestor projects:\n${ancestry || 'None'}`,
    '',
    `Existing tasks:\n${existing || 'None'}`,
    '',
    `Project notes and attachments:\n${contextText || 'None'}`,
  ].join('\n');
}

function clarificationRounds(history: readonly ChatMessage[]): number {
  return history.filter((message) => message.role === 'assistant').length;
}

/**
 * Full message list for one round of the conversation. Once the round cap is
 * reached, an explicit instruction forces the task list.
 */
export function buildProjectTaskMessages(
  input: ProjectTaskSuggestionContext,
  history: readonly ChatMessage[] = [],
): readonly ChatMessage[] {
  const messages: ChatMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildContextMessage(input) },
    ...history,
  ];

  if (clarificationRounds(history) >= MAX_CLARIFICATION_ROUNDS) {
    messages.push({
      role: 'user',
      content:
        'Has alcanzado el número máximo de rondas de aclaración. No hagas más preguntas: devuelve la lista de tareas ahora con tu mejor juicio.',
    });
  }

  return messages;
}
