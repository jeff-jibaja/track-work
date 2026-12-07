import {
  MAX_ACTIVITY_ITEMS,
  appendActivity,
  parseActivityLine,
} from './agent-activity';

describe('agent activity parser (HU-023)', () => {
  function claudeTool(name: string, input: Record<string, unknown>): string {
    return JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name, input }] },
    });
  }

  it('maps claude file tools to friendly read/edit steps', () => {
    expect(
      parseActivityLine(claudeTool('Read', { file_path: '/repo/src/app/button.ts' })),
    ).toMatchObject({
      kind: 'read',
      label: 'Reading app/button.ts',
      detail: '/repo/src/app/button.ts',
    });

    expect(
      parseActivityLine(claudeTool('Edit', { file_path: '/repo/src/app/button.ts' })),
    ).toMatchObject({ kind: 'edit', label: 'Editing app/button.ts' });
  });

  it('maps shell commands, searches and the plan tool', () => {
    expect(parseActivityLine(claudeTool('Bash', { command: 'npm test --watch=false' }))).toMatchObject({
      kind: 'command',
      label: 'Running npm test --watch=false',
    });
    expect(parseActivityLine(claudeTool('Grep', { pattern: 'todo' }))).toMatchObject({
      kind: 'search',
      label: 'Searching for “todo”',
    });
    expect(parseActivityLine(claudeTool('TodoWrite', { todos: [] }))).toMatchObject({
      kind: 'plan',
      label: 'Updating the plan',
    });
  });

  it('turns assistant prose into a thinking step, truncated to one line', () => {
    const line = JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'text', text: 'I will inspect\nthe UI first' }] },
    });

    expect(parseActivityLine(line)).toMatchObject({
      kind: 'think',
      label: 'I will inspect the UI first',
    });
  });

  it('parses opencode text and running tool events', () => {
    expect(
      parseActivityLine(JSON.stringify({ type: 'text', part: { type: 'text', text: 'Planning…' } })),
    ).toMatchObject({ kind: 'think', label: 'Planning…' });

    const running = JSON.stringify({
      type: 'tool',
      part: { tool: 'bash', state: { status: 'running', input: { command: 'npm run build' } } },
    });
    expect(parseActivityLine(running)).toMatchObject({
      kind: 'command',
      label: 'Running npm run build',
    });

    // Completed events repeat the same tool and are skipped.
    const completed = JSON.stringify({
      type: 'tool',
      part: { tool: 'bash', state: { status: 'completed', input: { command: 'npm run build' } } },
    });
    expect(parseActivityLine(completed)).toBeNull();
  });

  it('ignores hook noise, tool results and empty lines', () => {
    expect(
      parseActivityLine(
        JSON.stringify({ type: 'system', subtype: 'hook_started', hook_name: 'SessionStart' }),
      ),
    ).toBeNull();
    expect(
      parseActivityLine(JSON.stringify({ type: 'user', message: { content: [] } })),
    ).toBeNull();
    expect(parseActivityLine('   ')).toBeNull();
  });

  it('falls back to plain text for non-JSON output', () => {
    expect(parseActivityLine('Working on the export button')).toMatchObject({
      kind: 'status',
      label: 'Working on the export button',
    });
  });

  it('merges consecutive identical steps and counts them', () => {
    const draft = { kind: 'read' as const, label: 'Reading a file' };

    const once = appendActivity([], draft);
    const twice = appendActivity(once, draft);

    expect(twice).toHaveLength(1);
    expect(twice[0].count).toBe(2);
  });

  it('keeps different steps apart and caps the timeline', () => {
    let items = appendActivity([], { kind: 'read', label: 'Reading a' });
    items = appendActivity(items, { kind: 'edit', label: 'Editing b' });
    expect(items.map((item) => item.kind)).toEqual(['read', 'edit']);

    for (let index = 0; index < MAX_ACTIVITY_ITEMS + 10; index++) {
      items = appendActivity(items, { kind: 'think', label: `Step ${index}` });
    }
    expect(items).toHaveLength(MAX_ACTIVITY_ITEMS);
    expect(items[items.length - 1].label).toBe(`Step ${MAX_ACTIVITY_ITEMS + 9}`);
  });
});
