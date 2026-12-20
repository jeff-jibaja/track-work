import {
  buildAgentRunCommand,
  buildAgentVersionCommand,
} from '../../../../electron/agent-cli';

describe('agent command builder (electron pure module)', () => {
  it('builds the claude headless print command and sends the prompt via stdin (no permission flags by default)', () => {
    const run = buildAgentRunCommand('claude', 'do the thing');

    expect(run.command).toBe('claude');
    // No --permission-mode or --allowedTools when autoApprove is not true.
    expect(run.args).toEqual([
      '--print',
      '--output-format',
      'stream-json',
      '--verbose',
    ]);
    // `--allowedTools` is variadic and swallows a trailing prompt, so claude
    // must receive it through stdin instead of argv.
    expect(run.promptViaStdin).toBe(true);
  });

  it('builds the opencode non-interactive run command with the prompt as argv (no --auto by default)', () => {
    const run = buildAgentRunCommand('opencode', 'do the thing');

    expect(run.command).toBe('opencode');
    expect(run.args).toEqual(['run', '--format', 'json', 'do the thing']);
    expect(run.promptViaStdin).toBe(false);
  });

  it('adds permission flags only when autoApprove is explicitly true', () => {
    const claude = buildAgentRunCommand('claude', 'edit files', { autoApprove: true });
    expect(claude.args).toContain('--permission-mode');
    expect(claude.args).toContain('acceptEdits');
    // Without allowCommands: Bash is NOT in the tool list.
    const allowedIdx = claude.args.indexOf('--allowedTools');
    expect(claude.args[allowedIdx + 1]).toBe('Read,Edit,Write,Glob,Grep');

    const opencode = buildAgentRunCommand('opencode', 'edit files', { autoApprove: true });
    expect(opencode.args).not.toContain('--auto');
  });

  it('grants Bash and --auto only when allowCommands is also true', () => {
    const claude = buildAgentRunCommand('claude', 'allow shell', {
      autoApprove: true,
      allowCommands: true,
    });
    const allowedIdx = claude.args.indexOf('--allowedTools');
    expect(claude.args[allowedIdx + 1]).toBe('Bash,Read,Edit,Write,Glob,Grep');

    const opencode = buildAgentRunCommand('opencode', 'allow shell', {
      autoApprove: true,
      allowCommands: true,
    });
    expect(opencode.args).toContain('--auto');
  });

  it('does not grant Bash or --auto when allowCommands is true but autoApprove is off', () => {
    const claude = buildAgentRunCommand('claude', 'no shell', {
      allowCommands: true,
    });
    expect(claude.args).not.toContain('--permission-mode');
    expect(claude.args).not.toContain('--allowedTools');

    const opencode = buildAgentRunCommand('opencode', 'no shell', {
      allowCommands: true,
    });
    expect(opencode.args).not.toContain('--auto');
  });

  it('drops the permission flags when auto-approve is explicitly off', () => {
    const claude = buildAgentRunCommand('claude', 'read only', { autoApprove: false });
    expect(claude.args).not.toContain('--permission-mode');
    expect(claude.args).not.toContain('--allowedTools');

    const opencode = buildAgentRunCommand('opencode', 'read only', { autoApprove: false });
    expect(opencode.args).not.toContain('--auto');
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
    expect(buildAgentVersionCommand('claude')).toEqual({
      command: 'claude',
      args: ['--version'],
      promptViaStdin: false,
    });
    expect(buildAgentVersionCommand('opencode')).toEqual({
      command: 'opencode',
      args: ['--version'],
      promptViaStdin: false,
    });
  });

  it('keeps the opencode prompt as ONE argv entry (no shell re-interpretation)', () => {
    const run = buildAgentRunCommand('opencode', 'quote " and $VAR and `cmd`');

    expect(run.args[run.args.length - 1]).toBe('quote " and $VAR and `cmd`');
  });
});
