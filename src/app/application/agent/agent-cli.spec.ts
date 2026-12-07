import {
  buildAgentRunCommand,
  buildAgentVersionCommand,
} from '../../../../electron/agent-cli';

describe('agent command builder (electron pure module)', () => {
  it('builds the claude headless print command and sends the prompt via stdin', () => {
    const run = buildAgentRunCommand('claude', 'do the thing');

    expect(run.command).toBe('claude');
    // stream-json + verbose: JSONL events so the session id is captured (Fase 2).
    // Permission flags: headless runs cannot answer prompts, so without them
    // Write/Edit/Bash are silently denied and the agent only reads.
    expect(run.args).toEqual([
      '--print',
      '--output-format',
      'stream-json',
      '--verbose',
      '--permission-mode',
      'acceptEdits',
      '--allowedTools',
      'Bash,Read,Edit,Write,Glob,Grep',
    ]);
    // `--allowedTools` is variadic and swallows a trailing prompt, so claude
    // must receive it through stdin instead of argv.
    expect(run.promptViaStdin).toBe(true);
  });

  it('builds the opencode non-interactive run command with the prompt as argv', () => {
    const run = buildAgentRunCommand('opencode', 'do the thing');

    expect(run.command).toBe('opencode');
    expect(run.args).toEqual(['run', '--format', 'json', '--auto', 'do the thing']);
    expect(run.promptViaStdin).toBe(false);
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
