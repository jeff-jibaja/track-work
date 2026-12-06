import { ActivityEntry } from '../entities/activity.model';

/** Persistence port for the append only activity log. */
export abstract class ActivityRepository {
  abstract load(): readonly ActivityEntry[];
  abstract save(entries: readonly ActivityEntry[]): void;
}
