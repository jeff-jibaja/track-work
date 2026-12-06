import { Injectable } from '@angular/core';
import {
  AgentConfig,
  AgentConfigRepository,
  toAgentConfig,
} from '../../domain/ports/agent-config.repository';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the agent config port: JSON in the SQLite `meta`
 * table under `agent_config:<projectId>` (HU-022 Fase 1, no schema change).
 */
@Injectable({ providedIn: 'root' })
export class IpcAgentConfigRepository extends AgentConfigRepository {
  async get(projectId: string): Promise<AgentConfig | null> {
    const bridge = desktopBridge();
    if (!bridge) {
      return null;
    }
    return toAgentConfig(await bridge.agent.getConfig(projectId));
  }

  async save(projectId: string, config: AgentConfig): Promise<void> {
    const bridge = desktopBridge();
    if (bridge) {
      await bridge.agent.saveConfig(projectId, config);
    }
  }
}
