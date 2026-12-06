/** Port for the current date and time, so the application stays testable. */
export abstract class Clock {
  /** Full ISO timestamp, e.g. `2026-11-17T14:32:00.000Z`. */
  abstract nowIso(): string;
  /** Local calendar day, e.g. `2026-11-17`. */
  abstract today(): string;
}
