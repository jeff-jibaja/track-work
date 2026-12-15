import { inject, Injectable } from '@angular/core';
import { AlertsStore } from './alerts.store';
import { alertDeadlineLabel, isReminderDue } from '../domain/entities/project-alert.model';
import { ProjectRepository } from '../domain/ports/project.repository';
import { Clock } from '../domain/ports/clock.port';
import { desktopBridge } from '../infrastructure/desktop/desktop-bridge';
import { toLocalIsoTime } from '../infrastructure/time/local-date';

/**
 * Reminder loop.
 *
 * The main process owns the heartbeat (a minimized window has its timers
 * throttled) and renders the last mile: the native banner. Every rule — when
 * an alert is due, which slot it belongs to, mute, snooze — lives in the
 * domain model, so this service only wires the two together.
 */
@Injectable({ providedIn: 'root' })
export class AlertReminderService {
  private readonly alerts = inject(AlertsStore);
  private readonly projects = inject(ProjectRepository);
  private readonly clock = inject(Clock);

  private unsubscribe: (() => void) | null = null;

  /** Subscribes to the heartbeat; no-op in the browser build. */
  start(): void {
    const bridge = desktopBridge();
    if (!bridge || this.unsubscribe) {
      return;
    }

    this.unsubscribe = bridge.alerts.onTick(() => this.check());
    // The main process also ticks on start and after the machine resumes, but
    // an immediate pass covers the window that opened mid-slot.
    this.check();
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** Notifies every alert whose current slot has not been announced yet. */
  check(): void {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    // Midnight rollover: states must flip even if nothing else changes.
    this.alerts.refreshToday();
    const today = this.alerts.today();
    const time = toLocalIsoTime(new Date(this.clock.nowIso()));

    const due = this.alerts.alerts().filter((alert) => isReminderDue(alert, today, time));
    if (!due.length) {
      return;
    }

    // One write for the whole batch, before the banners go out: a crash in
    // between must not repeat the reminder forever.
    this.alerts.markNotified(
      due.map((alert) => alert.id),
      time,
    );

    for (const alert of due) {
      const project = this.projects
        .load()
        .find((candidate) => candidate.id === alert.projectId);
      void bridge.alerts.notify({
        title: alert.title,
        body: `${project?.title ?? 'Project'} · ${alertDeadlineLabel(alert, today)}`,
        projectId: alert.projectId,
        alertId: alert.id,
      });
    }
  }
}
