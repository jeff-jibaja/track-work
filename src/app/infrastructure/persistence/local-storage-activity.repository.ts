import { Injectable } from '@angular/core';
import {
  ActivityDetail,
  ActivityEntry,
  ActivityType,
  isActivityType,
  MAX_ACTIVITY_ENTRIES,
} from '../../domain/entities/activity.model';
import { ActivityRepository } from '../../domain/ports/activity.repository';

const STORAGE_KEY = 'track-work-activity-v1';

@Injectable({ providedIn: 'root' })
export class LocalStorageActivityRepository extends ActivityRepository {
  load(): readonly ActivityEntry[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return [];
      }

      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed) || !Array.isArray(parsed['entries'])) {
        return [];
      }

      return parsed['entries']
        .map((value) => toEntry(value))
        .filter((entry): entry is ActivityEntry => entry !== null)
        .slice(0, MAX_ACTIVITY_ENTRIES);
    } catch {
      return [];
    }
  }

  save(entries: readonly ActivityEntry[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, entries }));
    } catch {
      // History is best effort: losing it must never break the board.
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toEntry(value: unknown): ActivityEntry | null {
  if (
    !isRecord(value) ||
    typeof value['id'] !== 'string' ||
    typeof value['projectId'] !== 'string' ||
    typeof value['at'] !== 'string' ||
    typeof value['subject'] !== 'string' ||
    !isActivityType(value['type'])
  ) {
    return null;
  }

  const type: ActivityType = value['type'];
  const details = Array.isArray(value['details'])
    ? value['details'].map((detail) => toDetail(detail)).filter((detail): detail is ActivityDetail => detail !== null)
    : [];

  return {
    id: value['id'],
    projectId: value['projectId'],
    type,
    at: value['at'],
    subject: value['subject'],
    details,
  };
}

function toDetail(value: unknown): ActivityDetail | null {
  if (!isRecord(value) || typeof value['label'] !== 'string') {
    return null;
  }

  return {
    label: value['label'],
    from: typeof value['from'] === 'string' ? value['from'] : '',
    to: typeof value['to'] === 'string' ? value['to'] : '',
  };
}
