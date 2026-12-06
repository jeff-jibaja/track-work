import {
  buildAgentRunCommand,
  buildAgentVersionCommand,
} from '../../../../electron/agent-cli';

describe('agent command builder (electron pure module)', () => {
  it('builds the claude headless print command with the prompt as argv', () => {
    const run = buildAgentRunCommand('claude', 'do the thing');

    expect(run.command).toBe('claude');
    // stream-json + verbose: JSONL events so the session id is captured (Fase 2).
    expect(run.args).toEqual([
      '--print',
      '--output-format',
      'stream-json',
      '--verbose',
      'do the thing',
    ]);
  });

  it('builds the opencode non-interactive run command', () => {
    const run = buildAgentRunCommand('opencode', 'do the thing');

    expect(run.command).toBe('opencode');
    expect(run.args).toEqual(['run', '--format', 'json', 'do the thing']);
  });

  it('resumes a CLI session when a session id is given', () => {
    const claude = buildAgentRunCommand('claude', 'continue', {
      resumeSessionId: 'ses-123',
    });
    expect(claude.args).toContain('--resume');
    expect(claude.args[claude.args.indexOf('--resume') + 1]).toBe('ses-123');

    const opencode = buildAgentRunCommand('opencode', 'continue', {
      resumeSessionId: 'ses-123',
    });
    expect(opencode.args).toContain('--session');
    expect(opencode.args[opencode.args.indexOf('--session') + 1]).toBe('ses-123');
  });

  it('builds version probes for detection', () => {
    expect(buildAgentVersionCommand('claude')).toEqual({ command: 'claude', args: ['--version'] });
    expect(buildAgentVersionCommand('opencode')).toEqual({
      command: 'opencode',
      args: ['--version'],
    });
  });

  it('keeps the prompt as ONE argv entry (no shell re-interpretation)', () => {
    const run = buildAgentRunCommand('claude', 'quote " and $VAR and `cmd`');

    expect(run.args[run.args.length - 1]).toBe('quote " and $VAR and `cmd`');
  });
});
