import { buildSummaryNoteBody, parseAgentOutput } from './agent-output';

describe('parseAgentOutput', () => {
  it('extracts the summary and files from prose patterns', () => {
    const output = [
      'Working…',
      'Created src/export/button.ts',
      'Modified: src/export/button.css',
      'Updated `README.md` with usage',
      '',
      '## Summary',
      'Added the export button and wired the CSV download.',
      '',
      '## Blockers',
      '',
    ].join('\n');

    const parsed = parseAgentOutput(output);

    expect(parsed.summary).toBe('Added the export button and wired the CSV download.');
    expect(parsed.blockers).toBe('');
    expect(parsed.filesTouched).toContain('src/export/button.ts');
    expect(parsed.filesTouched).toContain('src/export/button.css');
    expect(parsed.filesTouched).toContain('README.md');
  });

  it('extracts git porcelain lines', () => {
    const parsed = parseAgentOutput('M  src/app/app.ts\n?? src/new-file.ts');

    expect(parsed.filesTouched).toContain('src/app/app.ts');
    expect(parsed.filesTouched).toContain('src/new-file.ts');
  });

  it('returns null sections when the agent omits them', () => {
    const parsed = parseAgentOutput('just some logs, no headings');

    expect(parsed.summary).toBeNull();
    expect(parsed.blockers).toBeNull();
  });

  it('extracts the LAST summary section', () => {
    const output = '## Summary\nfirst draft\n\n## Summary\nfinal version';

    expect(parseAgentOutput(output).summary).toBe('final version');
  });

  it('stops the summary at the next heading', () => {
    const output = '## Summary\ndid things\n## Blockers\nnone';

    expect(parseAgentOutput(output).summary).toBe('did things');
    expect(parseAgentOutput(output).blockers).toBe('none');
  });
});

describe('buildSummaryNoteBody', () => {
  it('composes summary, files, blockers and the outcome line', () => {
    const body = buildSummaryNoteBody(
      {
        summary: 'Added the export button.',
        blockers: 'Missing test credentials.',
        filesTouched: ['src/a.ts', 'src/b.ts'],
        plan: [],
      },
      { durationMs: 65_000, ok: true },
    );

    expect(body).toContain('Added the export button.');
    expect(body).toContain('- src/a.ts');
    expect(body).toContain('- src/b.ts');
    expect(body).toContain('## Blockers');
    expect(body).toContain('Missing test credentials.');
    expect(body).toContain('65s');
    expect(body).toContain('ok');
  });

  it('marks a cancelled run', () => {
    const body = buildSummaryNoteBody(
      { summary: null, blockers: null, filesTouched: [], plan: [] },
      { durationMs: 1_000, ok: false, cancelled: true },
    );

    expect(body).toContain('did not report a summary');
    expect(body).toContain('no files reported');
    expect(body).toContain('cancelled');
  });
});
