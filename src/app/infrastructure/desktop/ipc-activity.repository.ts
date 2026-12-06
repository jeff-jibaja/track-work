import { Injectable } from '@angular/core';
import { isActivityType, ActivityEntry } from '../../domain/entities/activity.model';
import { ActivityRepository } from '../../domain/ports/activity.repository';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the activity log port. Cached in memory so the
 * synchronous port holds; the app initializer warms it before hydration.
 */
@Injectable({ providedIn: 'root' })
export class IpcActivityRepository extends ActivityRepository {
  private cache: readonly ActivityEntry[] | null = null;

  /** Loads the persisted timeline into memory; awaited before hydration. */
  async warmup(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    this.cache = (await bridge.activity.load()).flatMap((entry) =>
      isActivityType(entry.type)
        ? [
            {
              id: entry.id,
              projectId: entry.projectId,
              type: entry.type,
              at: entry.at,
              subject: entry.subject,
              details: entry.details,
            },
          ]
        : [],
    );
  }

  load(): readonly ActivityEntry[] {
    return this.cache ?? [];
  }

  save(entries: readonly ActivityEntry[]): void {
    this.cache = entries;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.activity.save(entries).catch(() => undefined);
    }
  }
}
