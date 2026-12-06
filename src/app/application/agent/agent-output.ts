/**
 * HU-022 Fase 1: tolerant parser of the agent CLI output.
 *
 * Pure module (renderer side): the Electron main process only returns the raw
 * combined stdout/stderr; extracting the summary, blockers and touched files
 * happens here so it stays unit-testable with Vitest and the bridge stays dumb.
 */

export interface ParsedAgentOutput {
  /** Body of the last `## Summary` section, or `null` when absent. */
  readonly summary: string | null;
  /** Body of the last `## Blockers` section, or `null` when absent. */
  readonly blockers: string | null;
  /** Best-effort list of files the agent created or modified. */
  readonly filesTouched: readonly string[];
  /** Fase 3: checklist steps of the last `## Plan` section (max 20). */
  readonly plan: readonly string[];
}

/** Cap on plan steps mirrored by the plan → subtasks guard (Fase 3). */
export const MAX_PLAN_STEPS = 20;

const MAX_FILES = 100;

/** Splits the LAST occurrence of a `## <name>` section out of the output. */
function extractSection(output: string, name: string): string | null {
  const pattern = new RegExp(`^##\\s*${name}\\s*$`, 'gim');
  const matches = [...output.matchAll(pattern)];
  if (!matches.length) {
    return null;
  }

  // The LAST section wins: the report contract makes it the final report.
  const match = matches[matches.length - 1];
  const start = match.index + match[0].length;
  const rest = output.slice(start);
  const nextHeading = /^##\s/m.exec(rest);
  return (nextHeading ? rest.slice(0, nextHeading.index) : rest).trim();
}

/**
 * Extracts touched files from tolerant patterns:
 * - prose lines: `Created src/x.ts`, `Modified: src/y.ts`, "Updated `z.ts`"…
 * - git porcelain lines: `M  src/x.ts`, `?? src/new.ts`.
 */
function extractFiles(output: string): readonly string[] {
  const files = new Set<string>();

  const prose =
    /\b(?:created|modified|updated|added|wrote|edited|deleted)\s*:?\s*`?((?:[\w.@-]+[/\\])+[\w.@-]+|[\w.@-]+\.\w{1,8})`?/gi;
  const porcelain = /^(?:[MAD?]{1,2}|\s[MAD])\s+(`?[\w./\\@-]+`?)\s*$/gm;

  for (const match of output.matchAll(prose)) {
    const path = match[1].replace(/[).,;'"]+$/, '').replace(/`/g, '');
    if (path) {
      files.add(path);
    }
  }
  for (const match of output.matchAll(porcelain)) {
    files.add(match[1].replace(/`/g, ''));
  }

  return [...files].slice(0, MAX_FILES);
}

/**
 * Fase 3: extracts the checklist steps of a `## Plan` section body. Tolerant:
 * accepts `- [ ] step`, `- [x] step` and plain `- step` bullets; skips empty
 * lines, prose and numbered steps keeps their text. Capped at MAX_PLAN_STEPS.
 */
export function parsePlan(output: string): readonly string[] {
  const body = extractSection(output, 'Plan');
  if (!body) {
    return [];
  }

  const steps: string[] = [];
  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim();
    const bullet = /^[-*]\s+\[( |x|X)?\]\s*(.+)$/.exec(line) ?? /^[-*]\s+(.+)$/.exec(line);
    const step = (bullet?.[2] ?? bullet?.[1] ?? '').trim();
    if (step) {
      steps.push(step);
    }
    if (steps.length >= MAX_PLAN_STEPS) {
      break;
    }
  }
  return steps;
}

/** Parses the raw agent output into summary, blockers, files and plan. */
export function parseAgentOutput(output: string): ParsedAgentOutput {
  const summary = extractSection(output, 'Summary');
  const blockers = extractSection(output, 'Blockers');
  const filesTouched = extractFiles(output);
  const plan = parsePlan(output);
  return { summary, blockers, filesTouched, plan };
}

/** Builds the Markdown body of the `Agent summary — …` note. */
export function buildSummaryNoteBody(
  parsed: ParsedAgentOutput,
  result: { durationMs: number; ok: boolean; cancelled?: boolean },
): string {
  const lines: string[] = [];
  lines.push(parsed.summary ?? '_(the agent did not report a summary)_');
  lines.push('', '## Files');
  lines.push(
    parsed.filesTouched.length
      ? parsed.filesTouched.map((file) => `- ${file}`).join('\n')
      : '_(no files reported)_',
  );
  if (parsed.blockers) {
    lines.push('', '## Blockers', parsed.blockers);
  }
  const outcome = result.cancelled ? 'cancelled' : result.ok ? 'ok' : 'failed';
  lines.push(
    '',
    `Duration: ${Math.round(result.durationMs / 1000)}s · Result: ${outcome}`,
  );
  return lines.join('\n');
}
