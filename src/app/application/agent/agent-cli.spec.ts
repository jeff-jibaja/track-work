import {
  buildAgentRunCommand,
  buildAgentVersionCommand,
} from '../../../../electron/agent-cli';

describe('agent command builder (electron pure module)', () => {
  it('builds the claude headless print command with the prompt as argv', () => {
    const run = buildAgentRunCommand('claude', 'do the thing');

    expect(run.command).toBe('claude');
    expect(run.args).toEqual(['--print', '--output-format', 'text', 'do the thing']);
  });

  it('builds the opencode non-interactive run command', () => {
    const run = buildAgentRunCommand('opencode', 'do the thing');

    expect(run.command).toBe('opencode');
    expect(run.args).toEqual(['run', 'do the thing']);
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
