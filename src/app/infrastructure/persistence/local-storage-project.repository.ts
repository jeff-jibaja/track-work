import { inject, Injectable } from '@angular/core';
import {
  DEFAULT_PROJECT_ID,
  isIsoDate,
  Project,
  ProjectDraft,
  toMeasurement,
} from '../../domain/entities/project.model';
import { Clock } from '../../domain/ports/clock.port';
import { ProjectRepository } from '../../domain/ports/project.repository';
import { createId } from '../id/create-id';

const STORAGE_KEY = 'track-work-projects-v1';

@Injectable({ providedIn: 'root' })
export class LocalStorageProjectRepository extends ProjectRepository {
  private readonly clock = inject(Clock);

  load(): readonly Project[] {
    return this.read() ?? [this.createDefaultProject()];
  }

  save(projects: readonly Project[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, projects }));
    } catch {
      // Storage unavailable: the workspace keeps working in memory.
    }
  }

  private read(): readonly Project[] | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return null;
      }

      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed) || !Array.isArray(parsed['projects'])) {
        return null;
      }

      const projects = parsed['projects']
        .map((value) => toProject(value, this.clock.nowIso()))
        .filter((project): project is Project => project !== null);

      return projects.length ? projects : null;
    } catch {
      return null;
    }
  }

  private createDefaultProject(): Project {
    return {
      id: DEFAULT_PROJECT_ID,
      title: 'Launch sprint',
      description: 'Everything for the Q4 launch.',
      startDate: this.clock.today(),
      endDate: null,
      parentId: null,
      measurement: 'points',
      createdAt: this.clock.nowIso(),
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toProject(value: unknown, now: string): Project | null {
  if (!isRecord(value)) {
    return null;
  }

  const title = typeof value['title'] === 'string' ? value['title'].trim() : '';
  if (!title || !isIsoDate(value['startDate'])) {
    return null;
  }

  return {
    id: typeof value['id'] === 'string' && value['id'] ? value['id'] : createId(),
    title,
    description: typeof value['description'] === 'string' ? value['description'] : '',
    startDate: value['startDate'],
    endDate: isIsoDate(value['endDate']) ? value['endDate'] : null,
    // Legacy records predate subprojects: a missing parent means root.
    parentId: typeof value['parentId'] === 'string' && value['parentId'] ? value['parentId'] : null,
    // HU-021: legacy records without `measurement` read as points.
    measurement: toMeasurement(value['measurement']),
    createdAt: typeof value['createdAt'] === 'string' ? value['createdAt'] : now,
  };
}

export type { ProjectDraft };
