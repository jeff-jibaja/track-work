import { Injectable } from '@angular/core';
import {
  isIsoDay,
  ProjectAlert,
  toRemindDays,
} from '../../domain/entities/project-alert.model';
import { AlertRepository } from '../../domain/ports/alert.repository';
import type { AlertPayload } from '../../../../electron/bridge-model';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the alerts port, backed by the encrypted SQLite
 * database over IPC. Cached in memory so the synchronous port holds; the app
 * initializer warms it before hydration.
 */
@Injectable({ providedIn: 'root' })
export class IpcAlertRepository extends AlertRepository {
  private cache: readonly ProjectAlert[] | null = null;

  /** Loads the persisted alerts into memory; awaited before hydration. */
  async warmup(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    const alerts = (await bridge.alerts.load()).flatMap((payload) => {
      const alert = toAlert(payload);
      return alert ? [alert] : [];
    });

    this.cache = alerts;
  }

  load(): readonly ProjectAlert[] {
    return this.cache ?? [];
  }

  save(alerts: readonly ProjectAlert[]): void {
    this.cache = alerts;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.alerts.save(alerts).catch(() => undefined);
    }
  }
}

/** Rejects rows that lost their dates; fills in defaults for the rest. */
function toAlert(payload: AlertPayload): ProjectAlert | null {
  if (
    !payload.id ||
    !payload.projectId ||
    !isIsoDay(payload.startDate) ||
    !isIsoDay(payload.endDate)
  ) {
    return null;
  }

  return {
    id: payload.id,
    projectId: payload.projectId,
    title: payload.title,
    note: payload.note,
    startDate: payload.startDate,
    endDate: payload.endDate,
    remindDaysBefore: toRemindDays(payload.remindDaysBefore),
    muted: payload.muted === true,
    snoozedUntil: isIsoDay(payload.snoozedUntil) ? payload.snoozedUntil : null,
    lastNotifiedSlot:
      typeof payload.lastNotifiedSlot === 'string' ? payload.lastNotifiedSlot : null,
    createdAt: payload.createdAt,
  };
}
