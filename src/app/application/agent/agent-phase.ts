/**
 * HU-022 Fase 3: keyword-based phase detection from a streamed output line.
 *
 * Pure module: the AgentRunStore scans its rolling log backwards and labels
 * the current phase with the most recent line that matches a heuristic.
 */

export type AgentWorkPhase = 'analyzing' | 'planning' | 'executing' | 'summarizing';

/**
 * Detects the work phase hinted by one output line, or `null` when the line
 * matches no heuristic (neutral lines like plain JSON events or progress
 * noise keep the previously detected phase).
 */
export function detectPhase(line: string): AgentWorkPhase | null {
  const text = line.toLowerCase();

  // Ordered: explicit reporting/summary markers win over generic verbs.
  if (/\b(summar\w*|final report|writing the summary|deliverables?)\b/.test(text)) {
    return 'summarizing';
  }
  if (/\b(plan|planning|task list|checklist|next steps|break(?:ing)? (?:it )?down)\b/.test(text)) {
    return 'planning';
  }
  if (
    /\b(analy\w*|reading|explor\w*|investigat\w*|searching|scanning|understanding|looking (?:at|into))\b/.test(
      text,
    )
  ) {
    return 'analyzing';
  }
  if (
    /\b(execut\w*|implement\w*|editing|writing|creating|updating|running|building|testing|fix\w*|refactor\w*|bash|npm|git (?:commit|add|diff))\b/.test(
      text,
    )
  ) {
    return 'executing';
  }
  return null;
}

/**
 * Current phase of a rolling log: the most recent line that hints a phase.
 * Returns `null` while nothing in the log has hinted one yet.
 */
export function detectPhaseFromLog(log: readonly string[]): AgentWorkPhase | null {
  for (let index = log.length - 1; index >= 0; index--) {
    const phase = detectPhase(log[index]);
    if (phase) {
      return phase;
    }
  }
  return null;
}

/**
 * HU-023: phase derived from the friendly activity timeline. Tool steps are
 * more reliable than prose (an assistant sentence after an edit should not
 * flip the UI back to "analyzing"), so `think` rows are skipped and only the
 * latest TOOL step decides.
 */
export function detectPhaseFromActivity(
  activity: readonly { readonly kind: string }[],
): AgentWorkPhase | null {
  for (let index = activity.length - 1; index >= 0; index--) {
    switch (activity[index].kind) {
      case 'command':
      case 'edit':
        return 'executing';
      case 'read':
      case 'search':
      case 'web':
        return 'analyzing';
      case 'plan':
        return 'planning';
      default:
        // `think`, `status` and `other` do not pin a phase.
        continue;
    }
  }
  return null;
}
