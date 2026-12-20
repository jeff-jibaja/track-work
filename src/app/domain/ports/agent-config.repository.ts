/** CLI agents the app can delegate work to (HU-022 Fase 1). */
export const AGENT_CLIS = ['claude', 'opencode'] as const;

export type AgentCli = (typeof AGENT_CLIS)[number];

/** Per-project agent configuration, stored outside the entity tables. */
export interface AgentConfig {
  /** Local directory the agent operates (and runs) in. */
  readonly workingDir: string;
  readonly cli: AgentCli;
  /**
   * Let the CLI edit files without asking (headless runs cannot answer
   * permission prompts). Defaults to `false`: without it the agent is
   * read-only.
   */
  readonly autoApprove?: boolean;
  /**
   * Opt-in to allow shell commands (Bash). Only effective when autoApprove
   * is also true (default false).
   */
  readonly allowCommands?: boolean;
}

/** Persistence port for the per-project agent configuration. */
export abstract class AgentConfigRepository {
  abstract get(projectId: string): Promise<AgentConfig | null>;
  abstract save(projectId: string, config: AgentConfig): Promise<void>;
}

/** Type guard for CLI names coming from storage or IPC. */
export function isAgentCli(value: unknown): value is AgentCli {
  return typeof value === 'string' && (AGENT_CLIS as readonly string[]).includes(value);
}

/** Normalises an unknown value into a usable config, or `null` when unusable. */
export function toAgentConfig(value: unknown): AgentConfig | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const workingDir = record['workingDir'];
  if (!isAgentCli(record['cli']) || typeof workingDir !== 'string' || !workingDir.trim()) {
    return null;
  }

  return {
    workingDir: workingDir.trim(),
    cli: record['cli'],
    ...(record['autoApprove'] === true && { autoApprove: true }),
    ...(record['allowCommands'] === true && { allowCommands: true }),
  };
}
