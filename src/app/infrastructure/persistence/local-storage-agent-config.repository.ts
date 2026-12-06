import { Injectable } from '@angular/core';
import {
  AgentConfig,
  AgentConfigRepository,
  toAgentConfig,
} from '../../domain/ports/agent-config.repository';

const STORAGE_KEY = 'track-work-agent-configs';

/** Map `projectId → config` in localStorage (web build). */
@Injectable({ providedIn: 'root' })
export class LocalStorageAgentConfigRepository extends AgentConfigRepository {
  async get(projectId: string): Promise<AgentConfig | null> {
    return toAgentConfig(this.readAll()[projectId]);
  }

  async save(projectId: string, config: AgentConfig): Promise<void> {
    try {
      const all = this.readAll();
      all[projectId] = config;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
    } catch {
      // Storage unavailable: the config just does not persist.
    }
  }

  private readAll(): Record<string, unknown> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return {};
      }
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
}
