import { Injectable } from '@angular/core';
import { AgentCli } from '../../domain/ports/agent-config.repository';
import {
  AgentDetectResult,
  AgentFile,
  AgentRunnerPort,
  AgentRunRequest,
  AgentRunResult,
} from '../../domain/ports/agent-runner.port';
import { desktopBridge } from './desktop-bridge';

/** Thin adapter over `bridge.agent`; the bridge does all the real work. */
@Injectable({ providedIn: 'root' })
export class IpcAgentRunner extends AgentRunnerPort {
  async detect(cli: AgentCli): Promise<AgentDetectResult> {
    const bridge = desktopBridge();
    if (!bridge) {
      return { installed: false, version: null, error: 'Desktop shell not available.' };
    }
    return bridge.agent.detect(cli);
  }

  async run(request: AgentRunRequest): Promise<AgentRunResult> {
    const bridge = desktopBridge();
    if (!bridge) {
      return { ok: false, durationMs: 0, output: '', error: 'Desktop shell not available.' };
    }
    return bridge.agent.run(request);
  }

  override onOutput(runId: string, onLine: (line: string) => void): () => void {
    const bridge = desktopBridge();
    if (!bridge) {
      return () => {};
    }
    return bridge.agent.onOutput(runId, onLine);
  }

  async cancel(runId: string): Promise<void> {
    await desktopBridge()?.agent.cancel(runId);
  }

  async readFile(workingDir: string, relativePath: string): Promise<AgentFile | null> {
    const bridge = desktopBridge();
    if (!bridge) {
      return null;
    }
    return bridge.agent.readFile(workingDir, relativePath);
  }

  async pickDirectory(): Promise<string | null> {
    const bridge = desktopBridge();
    if (!bridge) {
      return null;
    }
    return bridge.agent.pickDirectory();
  }
}
