/**
 * Row celebration (HU-015): subtle completion animation for a subtask row.
 * All keyframes live in the component stylesheet; this helper just toggles
 * the `subtask--celebrating` class, forcing a reflow between bursts so rapid
 * completions retrigger the animation instead of stacking.
 */

const CELEBRATION_CLASS = 'subtask--celebrating';
/** Longest keyframe in the row celebration (+ margin). */
export const ROW_CELEBRATION_MS = 320;

export function celebrateRow(row: HTMLElement, timeoutMs: number = ROW_CELEBRATION_MS): void {
  if (!row) {
    return;
  }

  row.classList.remove(CELEBRATION_CLASS);
  // Force a style flush so re-adding the class restarts the keyframes.
  void row.offsetWidth;
  row.classList.add(CELEBRATION_CLASS);
  window.setTimeout(() => row.classList.remove(CELEBRATION_CLASS), timeoutMs);
}
