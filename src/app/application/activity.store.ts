import { computed, inject, Injectable, signal } from '@angular/core';
import {
  ActivityDetail,
  ActivityEntry,
  ActivityType,
  MAX_ACTIVITY_ENTRIES,
} from '../domain/entities/activity.model';
import { ActivityRepository } from '../domain/ports/activity.repository';
import { Clock } from '../domain/ports/clock.port';
import { IdGenerator } from '../domain/ports/id-generator.port';

export interface ActivityInput {
  readonly projectId: string;
  readonly type: ActivityType;
  readonly subject: string;
  readonly details: readonly ActivityDetail[];
}

const NO_ENTRIES: readonly ActivityEntry[] = [];

/**
 * Append only timeline of the workspace.
 *
 * The store keeps the newest entries first, capped at `MAX_ACTIVITY_ENTRIES`, so
 * reading the history of a project is O(entries) and storage stays bounded.
 */
@Injectable({ providedIn: 'root' })
export class ActivityStore {
  private readonly repository = inject(ActivityRepository);
  private readonly clock = inject(Clock);
  private readonly ids = inject(IdGenerator);

  private readonly state = signal<readonly ActivityEntry[]>([]);

  readonly entries = this.state.asReadonly();

  private readonly grouped = computed<ReadonlyMap<string, readonly ActivityEntry[]>>(() => {
    const grouped = new Map<string, ActivityEntry[]>();

    for (const entry of this.state()) {
      const list = grouped.get(entry.projectId);
      if (list) {
        list.push(entry);
      } else {
        grouped.set(entry.projectId, [entry]);
      }
    }

    return grouped;
  });

  hydrate(): void {
    this.state.set(this.repository.load().slice(0, MAX_ACTIVITY_ENTRIES));
  }

  entriesFor(projectId: string): readonly ActivityEntry[] {
    return this.grouped().get(projectId) ?? NO_ENTRIES;
  }

  /** Entries of a set of projects (e.g. a subtree), newest first. */
  entriesForProjects(projectIds: readonly string[]): readonly ActivityEntry[] {
    const ids = new Set(projectIds);
    return this.state().filter((entry) => ids.has(entry.projectId));
  }

  record(input: ActivityInput): void {
    const entry: ActivityEntry = {
      id: this.ids.next(),
      at: this.clock.nowIso(),
      ...input,
    };

    const next = [entry, ...this.state()].slice(0, MAX_ACTIVITY_ENTRIES);
    this.state.set(next);
    this.repository.save(next);
  }

  /** Drops every entry of one project; used when a creation is rolled back. */
  removeAllFor(projectId: string): void {
    const next = this.state().filter((entry) => entry.projectId !== projectId);
    if (next.length === this.state().length) {
      return;
    }

    this.state.set(next);
    this.repository.save(next);
  }

  /** Drops every entry of a set of projects; used by the project cascade delete. */
  removeAllForProjects(projectIds: readonly string[]): void {
    const ids = new Set(projectIds);
    const next = this.state().filter((entry) => !ids.has(entry.projectId));
    if (next.length === this.state().length) {
      return;
    }

    this.state.set(next);
    this.repository.save(next);
  }
}
