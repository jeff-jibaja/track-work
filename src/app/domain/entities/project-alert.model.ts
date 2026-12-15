/**
 * Domain entity: an alert (reminder) that belongs to a project.
 *
 * An alert is a timebox with a warning window: it starts on `startDate`, ends
 * on `endDate`, and from `remindDaysBefore` days before the end it becomes
 * "due soon" and starts notifying. Dates are `YYYY-MM-DD`; `createdAt` and
 * `lastNotifiedSlot` are written in local wall-clock terms so no timezone
 * conversion can shift a reminder to the wrong day.
 *
 * States are derived from the dates and today's local day — never stored — so
 * they cannot go stale.
 */

/** Warning windows offered by the UI, in days before the end date. */
export const ALERT_REMIND_DAYS = [0, 1, 2, 3, 7] as const;

/** Default warning window: the day before the alert ends. */
export const DEFAULT_REMIND_DAYS_BEFORE = 1;

/**
 * Three reminders per working day: morning, mid-afternoon and end of day.
 * Local wall-clock times; the scheduler fires at most one notification per
 * slot, and one per day per alert when the app opens late.
 */
export const REMINDER_SLOTS = ['09:00', '15:00', '17:00'] as const;

export const ALERT_STATES = ['pending', 'on-track', 'due-soon', 'overdue'] as const;

export type AlertState = (typeof ALERT_STATES)[number];

export interface ProjectAlert {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  /** Optional free text shown in the modal and the notification body. */
  readonly note: string;
  readonly startDate: string;
  readonly endDate: string;
  /** Days before `endDate` when the alert becomes "due soon". 0 = same day. */
  readonly remindDaysBefore: number;
  /** Silenced by the user: no notifications, still listed. */
  readonly muted: boolean;
  /** No notifications before this local day; `null` when not snoozed. */
  readonly snoozedUntil: string | null;
  /** Local `YYYY-MM-DDTHH:mm` of the last notification, for de-duplication. */
  readonly lastNotifiedSlot: string | null;
  readonly createdAt: string;
}

export interface AlertDraft {
  readonly title: string;
  readonly note: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly remindDaysBefore: number;
}

/** `YYYY-MM-DD` day, lenient about a full ISO timestamp. */
export function isIsoDay(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** Adds (or subtracts) whole days to a `YYYY-MM-DD` day, UTC-safe. */
export function addDays(isoDay: string, days: number): string {
  const [year, month, day] = isoDay.split('-').map(Number);
  const date = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Normalises an unknown warning window into a usable, bounded integer. */
export function toRemindDays(value: unknown): number {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return DEFAULT_REMIND_DAYS_BEFORE;
  }
  const parsed = typeof value === 'number' ? value : Number(value);
  if (value === '' || !Number.isFinite(parsed)) {
    return DEFAULT_REMIND_DAYS_BEFORE;
  }
  return Math.min(30, Math.max(0, Math.trunc(parsed)));
}

/**
 * State of an alert on a given local day.
 *
 * The warning window wins over "on track", but never over "pending": an alert
 * that has not started yet is pending even if its window opened early.
 */
export function alertState(alert: ProjectAlert, today: string): AlertState {
  if (today > alert.endDate) {
    return 'overdue';
  }
  if (today < alert.startDate) {
    return 'pending';
  }
  if (today >= addDays(alert.endDate, -toRemindDays(alert.remindDaysBefore))) {
    return 'due-soon';
  }
  return 'on-track';
}

/** Whether the alert still deserves attention (badge counts, sorting). */
export function isActionable(state: AlertState): boolean {
  return state === 'due-soon' || state === 'overdue';
}

/** UI order: the most urgent first, then by end date. */
export const ALERT_STATE_ORDER: Readonly<Record<AlertState, number>> = {
  overdue: 0,
  'due-soon': 1,
  'on-track': 2,
  pending: 3,
};

/** Labels shown in the modal groups and the header badge title. */
export const ALERT_STATE_LABELS: Readonly<Record<AlertState, string>> = {
  pending: 'Pending',
  'on-track': 'On track',
  'due-soon': 'Due soon',
  overdue: 'Overdue',
};

export function isValidAlertDraft(draft: AlertDraft): boolean {
  return (
    draft.title.trim().length > 0 &&
    isIsoDay(draft.startDate) &&
    isIsoDay(draft.endDate) &&
    draft.endDate >= draft.startDate
  );
}

export function createAlert(
  id: string,
  projectId: string,
  draft: AlertDraft,
  createdAt: string,
): ProjectAlert | null {
  if (!isValidAlertDraft(draft)) {
    return null;
  }

  return {
    id,
    projectId,
    title: draft.title.trim(),
    note: draft.note.trim(),
    startDate: draft.startDate,
    endDate: draft.endDate,
    remindDaysBefore: toRemindDays(draft.remindDaysBefore),
    muted: false,
    snoozedUntil: null,
    lastNotifiedSlot: null,
    createdAt,
  };
}

export function applyAlertDraft(alert: ProjectAlert, draft: AlertDraft): ProjectAlert | null {
  if (!isValidAlertDraft(draft)) {
    return null;
  }

  const remindDaysBefore = toRemindDays(draft.remindDaysBefore);
  return {
    ...alert,
    title: draft.title.trim(),
    note: draft.note.trim(),
    startDate: draft.startDate,
    endDate: draft.endDate,
    remindDaysBefore,
    // A changed window or end date invalidates the previous notification, so
    // the new schedule is honoured the same day instead of waiting 24 h.
    lastNotifiedSlot:
      alert.remindDaysBefore === remindDaysBefore && alert.endDate === draft.endDate
        ? alert.lastNotifiedSlot
        : null,
  };
}

/** Last reminder slot already reached at `time` (`HH:mm`), or `null` before the first. */
export function lastSlotOf(time: string): string | null {
  let reached: string | null = null;
  for (const slot of REMINDER_SLOTS) {
    if (slot <= time) {
      reached = slot;
    }
  }
  return reached;
}

/** Local stamp of a slot, comparable as a string: `YYYY-MM-DDTHH:mm`. */
export function slotStamp(today: string, slot: string): string {
  return `${today}T${slot}`;
}

/** Whole days from `from` to `to`; negative when `to` is in the past. */
export function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / 86_400_000);
}

/** Human label of a warning window, shared by the UI and the activity log. */
export function remindDaysLabel(days: number): string {
  const value = toRemindDays(days);
  if (value === 0) {
    return 'Same day';
  }
  if (value === 7) {
    return '1 week before';
  }
  return value === 1 ? '1 day before' : `${value} days before`;
}

/** Short status of the alert for lists and notification bodies. */
export function alertDeadlineLabel(alert: ProjectAlert, today: string): string {
  const remaining = daysBetween(today, alert.endDate);
  if (remaining === 0) {
    return 'Ends today';
  }
  if (remaining === 1) {
    return 'Ends tomorrow';
  }
  if (remaining > 0) {
    return `Ends in ${remaining} days`;
  }
  return remaining === -1 ? 'Overdue since yesterday' : `Overdue by ${-remaining} days`;
}

/**
 * Whether the alert should notify now.
 *
 * Rules agreed for the product: reminders only inside the warning window
 * (never before the start date, never after the end date), one notification
 * per slot, none while muted or snoozed.
 */
export function isReminderDue(alert: ProjectAlert, today: string, time: string): boolean {
  if (alert.muted) {
    return false;
  }
  if (alert.snoozedUntil !== null && today < alert.snoozedUntil) {
    return false;
  }
  if (today < alert.startDate || today > alert.endDate) {
    return false;
  }
  if (today < addDays(alert.endDate, -toRemindDays(alert.remindDaysBefore))) {
    return false;
  }

  const slot = lastSlotOf(time);
  if (slot === null) {
    return false;
  }

  return alert.lastNotifiedSlot === null || alert.lastNotifiedSlot < slotStamp(today, slot);
}

/** Marks the current slot as notified, so the same slot never repeats. */
export function markNotified(alert: ProjectAlert, today: string, time: string): ProjectAlert {
  const slot = lastSlotOf(time);
  if (slot === null) {
    return alert;
  }
  return { ...alert, lastNotifiedSlot: slotStamp(today, slot) };
}

/** Snoozes the alert until the next local day ("Remind me tomorrow"). */
export function snoozeUntilTomorrow(alert: ProjectAlert, today: string): ProjectAlert {
  return { ...alert, snoozedUntil: addDays(today, 1), lastNotifiedSlot: null };
}

/** Silences or resumes an alert without touching its dates. */
export function setAlertMuted(alert: ProjectAlert, muted: boolean): ProjectAlert {
  return { ...alert, muted, lastNotifiedSlot: muted ? alert.lastNotifiedSlot : null };
}
