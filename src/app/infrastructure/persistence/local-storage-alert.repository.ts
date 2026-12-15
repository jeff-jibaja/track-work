import { Injectable } from '@angular/core';
import {
  isIsoDay,
  ProjectAlert,
  toRemindDays,
} from '../../domain/entities/project-alert.model';
import { AlertRepository } from '../../domain/ports/alert.repository';

const STORAGE_KEY = 'track-work-alerts-v1';

/**
 * Browser implementation of the alerts port (the web build has no SQLite).
 * Same normalisation rules as the desktop one: unreadable rows are dropped
 * instead of poisoning the workspace.
 */
@Injectable({ providedIn: 'root' })
export class LocalStorageAlertRepository extends AlertRepository {
  load(): readonly ProjectAlert[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return [];
      }

      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed) || !Array.isArray(parsed['alerts'])) {
        return [];
      }

      return parsed['alerts']
        .map((value) => toAlert(value))
        .filter((alert): alert is ProjectAlert => alert !== null);
    } catch {
      return [];
    }
  }

  save(alerts: readonly ProjectAlert[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, alerts }));
    } catch {
      // Storage unavailable: the workspace keeps working in memory.
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toAlert(value: unknown): ProjectAlert | null {
  if (!isRecord(value)) {
    return null;
  }

  const id = typeof value['id'] === 'string' ? value['id'] : '';
  const projectId = typeof value['projectId'] === 'string' ? value['projectId'] : '';
  const title = typeof value['title'] === 'string' ? value['title'].trim() : '';
  if (!id || !projectId || !title) {
    return null;
  }
  if (!isIsoDay(value['startDate']) || !isIsoDay(value['endDate'])) {
    return null;
  }

  return {
    id,
    projectId,
    title,
    note: typeof value['note'] === 'string' ? value['note'] : '',
    startDate: value['startDate'],
    endDate: value['endDate'],
    remindDaysBefore: toRemindDays(value['remindDaysBefore']),
    muted: value['muted'] === true,
    snoozedUntil: isIsoDay(value['snoozedUntil']) ? value['snoozedUntil'] : null,
    lastNotifiedSlot:
      typeof value['lastNotifiedSlot'] === 'string' ? value['lastNotifiedSlot'] : null,
    createdAt: typeof value['createdAt'] === 'string' ? value['createdAt'] : '',
  };
}
