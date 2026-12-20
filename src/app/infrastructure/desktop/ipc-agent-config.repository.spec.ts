import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IpcAgentConfigRepository } from './ipc-agent-config.repository';

/** Structural mirror of the bridge's agent-config surface. */
interface AgentConfigBridge {
  readonly agent: {
    getConfig(projectId: string): Promise<unknown>;
    saveConfig(projectId: string, config: unknown): Promise<void>;
  };
}

class FakeBridge implements AgentConfigBridge {
  stored: Record<string, unknown> = {};
  lastSaved: { projectId: string; config: unknown } | null = null;

  readonly agent = {
    getConfig: (projectId: string) => Promise.resolve(this.stored[projectId] ?? null),
    saveConfig: (projectId: string, config: unknown) => {
      this.lastSaved = { projectId, config };
      this.stored[projectId] = config;
      return Promise.resolve();
    },
  };
}

describe('IpcAgentConfigRepository', () => {
  let repository: IpcAgentConfigRepository;
  let bridge: FakeBridge;

  beforeEach(() => {
    bridge = new FakeBridge();
    Object.defineProperty(window, 'trackwork', { value: bridge, configurable: true });
    TestBed.configureTestingModule({});
    repository = TestBed.inject(IpcAgentConfigRepository);
  });

  // A partial bridge on the shared `window` would make every later spec think
  // it runs inside Electron.
  afterEach(() => {
    delete (window as { trackwork?: unknown }).trackwork;
    TestBed.resetTestingModule();
  });

  it('round-trips a config through the bridge', async () => {
    await repository.save('p1', { workingDir: '/repo', cli: 'opencode', autoApprove: true });

    expect(bridge.lastSaved).toEqual({
      projectId: 'p1',
      config: { workingDir: '/repo', cli: 'opencode', autoApprove: true },
    });
    expect(await repository.get('p1')).toEqual({ workingDir: '/repo', cli: 'opencode', autoApprove: true });
  });

  it('round-trips allowCommands alongside autoApprove', async () => {
    await repository.save('p1', {
      workingDir: '/repo',
      cli: 'claude',
      autoApprove: true,
      allowCommands: true,
    });

    expect(bridge.lastSaved).toEqual({
      projectId: 'p1',
      config: { workingDir: '/repo', cli: 'claude', autoApprove: true, allowCommands: true },
    });
    expect(await repository.get('p1')).toEqual({
      workingDir: '/repo',
      cli: 'claude',
      autoApprove: true,
      allowCommands: true,
    });
  });

  it('returns null when the bridge has no config for the project', async () => {
    expect(await repository.get('missing')).toBeNull();
  });

  it('rejects stored payloads without a working directory', async () => {
    bridge.stored['p1'] = { cli: 'claude' };

    expect(await repository.get('p1')).toBeNull();
  });
});
