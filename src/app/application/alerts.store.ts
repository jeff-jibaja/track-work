import { inject, Injectable, signal } from '@angular/core';
import {
  ALERT_STATE_ORDER,
  alertState,
  AlertDraft,
  AlertState,
  applyAlertDraft,
  createAlert,
  isActionable,
  markNotified,
  ProjectAlert,
  setAlertMuted,
  snoozeUntilTomorrow,
} from '../domain/entities/project-alert.model';
import { AlertRepository } from '../domain/ports/alert.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';
import { ActivityStore } from './activity.store';
import {
  describeAlertCreated,
  describeAlertDeleted,
  describeAlertUpdated,
} from './describe-changes';

/** Counters shown on the project header badge. */
export interface AlertCounts {
  readonly total: number;
  readonly actionable: number;
}

/**
 * Alerts of the workspace. States are derived on read from `today`, so an
 * alert becomes "due soon" or "overdue" at midnight without any write.
 */
@Injectable({ providedIn: 'root' })
export class AlertsStore {
  private readonly repository = inject(AlertRepository);
  private readonly clock = inject(Clock);
  private readonly ids = inject(IdGenerator);
  private readonly activity = inject(ActivityStore);

  private readonly state = signal<readonly ProjectAlert[]>([]);
  private readonly todayState = signal(this.clock.today());

  readonly alerts = this.state.asReadonly();
  /** Local day used to derive states; refreshed by the reminder loop. */
  readonly today = this.todayState.asReadonly();

  hydrate(): void {
    this.state.set(this.repository.load());
    this.todayState.set(this.clock.today());
  }

  /** Rolls states over at midnight without waiting for a data change. */
  refreshToday(): void {
    const today = this.clock.today();
    if (today !== this.todayState()) {
      this.todayState.set(today);
    }
  }

  stateOf(alert: ProjectAlert): AlertState {
    return alertState(alert, this.todayState());
  }

  /** Alerts of a project, most urgent first, then by end date. */
  alertsOf(projectId: string): readonly ProjectAlert[] {
    const today = this.todayState();
    return this.state()
      .filter((alert) => alert.projectId === projectId)
      .sort((first, second) => {
        const byState =
          ALERT_STATE_ORDER[alertState(first, today)] -
          ALERT_STATE_ORDER[alertState(second, today)];
        return byState !== 0 ? byState : first.endDate.localeCompare(second.endDate);
      });
  }

  countsOf(projectId: string): AlertCounts {
    const alerts = this.alertsOf(projectId);
    return {
      total: alerts.length,
      actionable: alerts.filter((alert) => isActionable(this.stateOf(alert))).length,
    };
  }

  create(projectId: string, draft: AlertDraft): ProjectAlert | null {
    const alert = createAlert(this.ids.next(), projectId, draft, this.clock.nowIso());
    if (!alert) {
      return null;
    }

    this.commit([...this.state(), alert]);
    this.activity.record({
      projectId,
      type: 'alert.created',
      subject: alert.title,
      details: describeAlertCreated(alert),
    });

    return alert;
  }

  update(alertId: string, draft: AlertDraft): boolean {
    const before = this.find(alertId);
    if (!before) {
      return false;
    }

    const after = applyAlertDraft(before, draft);
    if (!after) {
      return false;
    }

    this.commit(this.state().map((alert) => (alert.id === alertId ? after : alert)));
    this.activity.record({
      projectId: after.projectId,
      type: 'alert.updated',
      subject: after.title,
      details: describeAlertUpdated(before, after),
    });

    return true;
  }

  remove(alertId: string): boolean {
    const before = this.find(alertId);
    if (!before) {
      return false;
    }

    this.commit(this.state().filter((alert) => alert.id !== alertId));
    this.activity.record({
      projectId: before.projectId,
      type: 'alert.deleted',
      subject: before.title,
      details: describeAlertDeleted(before),
    });

    return true;
  }

  /** "Remind me tomorrow": silences the rest of today and resumes tomorrow. */
  snooze(alertId: string): boolean {
    const before = this.find(alertId);
    if (!before) {
      return false;
    }

    return this.replace(snoozeUntilTomorrow(before, this.todayState()));
  }

  /** Silences or resumes notifications without touching the dates. */
  setMuted(alertId: string, muted: boolean): boolean {
    const before = this.find(alertId);
    if (!before) {
      return false;
    }

    return this.replace(setAlertMuted(before, muted));
  }

  /**
   * Records that the current slot was already notified for these alerts.
   * Persisted so a restart does not repeat the same reminder.
   */
  markNotified(alertIds: readonly string[], time: string): void {
    const today = this.todayState();
    const pending = new Set(alertIds);
    if (!pending.size) {
      return;
    }

    let changed = false;
    const next = this.state().map((alert) => {
      if (!pending.has(alert.id)) {
        return alert;
      }
      changed = true;
      return markNotified(alert, today, time);
    });

    if (changed) {
      this.commit(next);
    }
  }

  /** Drops every alert of a project (used when the project is deleted). */
  removeForProject(projectId: string): void {
    const remaining = this.state().filter((alert) => alert.projectId !== projectId);
    if (remaining.length !== this.state().length) {
      this.commit(remaining);
    }
  }

  private find(alertId: string): ProjectAlert | undefined {
    return this.state().find((alert) => alert.id === alertId);
  }

  /** Notification bookkeeping: persisted but not logged in the timeline. */
  private replace(alert: ProjectAlert): boolean {
    this.commit(this.state().map((candidate) => (candidate.id === alert.id ? alert : candidate)));
    return true;
  }

  private commit(alerts: readonly ProjectAlert[]): void {
    this.state.set(alerts);
    this.repository.save(alerts);
  }
}
