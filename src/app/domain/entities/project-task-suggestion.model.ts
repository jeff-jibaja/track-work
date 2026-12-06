/**
 * Domain entities for HU-018: AI suggested tasks for the active leaf project.
 *
 * The model answers with a JSON object of either clarifying questions or task
 * proposals; the parser turns that raw answer into these safe types.
 */

import { POINT_OPTIONS } from './task.model';

/** Maximum number of task proposals shown for review. */
export const MAX_TASK_SUGGESTIONS = 8;

/** After this many question rounds the model must answer with tasks. */
export const MAX_CLARIFICATION_ROUNDS = 3;

export interface TaskSuggestion {
  readonly title: string;
  readonly note: string;
  readonly points: number;
}

/** One turn of the clarifying conversation with the model. */
export interface ChatMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export type ProjectTaskReply =
  | { readonly kind: 'questions'; readonly questions: readonly string[] }
  | { readonly kind: 'tasks'; readonly tasks: readonly TaskSuggestion[] };

/** Snaps any number to the closest allowed point value (1/2/3/5/8/13). */
export function snapPoints(value: number): number {
  let best: number = POINT_OPTIONS[0];
  for (const option of POINT_OPTIONS) {
    if (Math.abs(option - value) < Math.abs(best - value)) {
      best = option;
    }
  }
  return best;
}
