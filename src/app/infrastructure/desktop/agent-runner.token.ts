import { InjectionToken } from '@angular/core';
import { AgentRunnerPort } from '../../domain/ports/agent-runner.port';
import { IpcAgentRunner } from './ipc-agent-runner';

/**
 * The agent runner is desktop-only: `null` on web so the feature degrades to
 * a disabled button with an explanation instead of a runtime error.
 */
export const AGENT_RUNNER = new InjectionToken<AgentRunnerPort | null>('AGENT_RUNNER', {
  factory: () => (typeof window !== 'undefined' && window.trackwork ? new IpcAgentRunner() : null),
});
