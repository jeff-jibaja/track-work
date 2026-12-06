import {
  buildTemplateCsv,
  buildTemplateWorkbook,
  MAX_IMPORT_ROWS,
  parseCsvRows,
  RawRow,
  TEMPLATE_FILE_BASE,
  TEMPLATE_HEADERS,
  validateTaskImport,
} from './task-import.model';

const row = (overrides: Partial<RawRow> = {}): RawRow => ({
  'Title': 'Task A',
  'Note': '',
  'Points': '',
  'Column': '',
  'Subtask Title': '',
  'Subtask Points': '',
  'Subtask Category': '',
  ...overrides,
});

const csvRow = (cells: readonly string[]): string =>
  cells.map((cell) => (cell.includes(',') ? `"${cell}"` : cell)).join(',');

describe('task-import.model', () => {
  describe('validateTaskImport', () => {
    it('builds one task per title with defaults applied', () => {
      const result = validateTaskImport([row()]);

      expect(result).toEqual({
        ok: true,
        tasks: [
          { title: 'Task A', note: '', points: 3, status: 'todo', subtasks: [] },
        ],
      });
    });

    it('requires a title and reports the file row number (header = 1)', () => {
      const result = validateTaskImport([row({ Title: '   ' })]);

      expect(result).toEqual({
        ok: false,
        errors: [{ row: 2, message: 'Title is required' }],
      });
    });

    it('rejects non-numeric points with a row error', () => {
      const result = validateTaskImport([row({ Points: 'abc' })]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0].row).toBe(2);
        expect(result.errors[0].message).toContain('Points');
      }
    });

    it('rejects points below 1', () => {
      const result = validateTaskImport([row({ Points: '0' })]);

      expect(result.ok).toBe(false);
    });

    it('maps the Column labels case-insensitively, empty -> todo', () => {
      const result = validateTaskImport([
        row({ Title: 'A', Column: 'todo' }),
        row({ Title: 'B', Column: 'In progress' }),
        row({ Title: 'C', Column: 'DONE' }),
        row({ Title: 'D', Column: '' }),
      ]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.tasks.map((task) => task.status)).toEqual([
          'todo',
          'progress',
          'done',
          'todo',
        ]);
      }
    });

    it('rejects an unknown Column value', () => {
      const result = validateTaskImport([row({ Column: 'blocked' })]);

      expect(result.ok).toBe(false);
    });

    it('groups rows by exact title, keeping arrival order', () => {
      const result = validateTaskImport([
        row({ Title: 'Second', 'Subtask Title': 's1' }),
        row({ Title: 'First' }),
        row({ Title: 'Second', 'Subtask Title': 's2' }),
      ]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.tasks.map((task) => task.title)).toEqual(['Second', 'First']);
        expect(result.tasks[0].subtasks.map((subtask) => subtask.title)).toEqual(['s1', 's2']);
        expect(result.tasks[1].subtasks).toEqual([]);
      }
    });

    it('rejects conflicting task fields between rows of the same title', () => {
      const result = validateTaskImport([
        row({ Title: 'A', Note: 'one', Points: '3', Column: 'todo' }),
        row({ Title: 'A', Note: 'one', Points: '3', Column: 'done' }),
      ]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((error) => error.message.includes('Column'))).toBe(true);
      }
    });

    it('rejects a points conflict between rows of the same title', () => {
      const result = validateTaskImport([
        row({ Title: 'A', Points: '3' }),
        row({ Title: 'A', Points: '5' }),
      ]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((error) => error.message.includes('Points'))).toBe(true);
      }
    });

    it('rejects duplicate subtask titles within one task', () => {
      const result = validateTaskImport([
        row({ Title: 'A', 'Subtask Title': 'same', 'Subtask Category': 'qa' }),
        row({ Title: 'A', 'Subtask Title': 'same' }),
      ]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0].message).toContain('Duplicate subtask');
      }
    });

    it('allows subtask defaults: empty points -> 3, empty category -> development', () => {
      const result = validateTaskImport([row({ Title: 'A', 'Subtask Title': 's' })]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.tasks[0].subtasks[0]).toEqual({
          title: 's',
          points: 3,
          category: 'development',
        });
      }
    });

    it('maps subtask category friendly labels case-insensitively', () => {
      const result = validateTaskImport([
        row({ Title: 'A', 'Subtask Title': 's1', 'Subtask Category': 'qa' }),
        row({ Title: 'B', 'Subtask Title': 's1', 'Subtask Category': 'Analysis' }),
        row({ Title: 'C', 'Subtask Title': 's1', 'Subtask Category': 'implementation' }),
        row({ Title: 'D', 'Subtask Title': 's1', 'Subtask Category': 'OPS' }),
      ]);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.tasks.map((task) => task.subtasks[0].category)).toEqual([
          'qa',
          'analysis',
          'implementation',
          'ops',
        ]);
      }
    });

    it('rejects an unknown subtask category', () => {
      const result = validateTaskImport([
        row({ Title: 'A', 'Subtask Title': 's', 'Subtask Category': 'legal' }),
      ]);

      expect(result.ok).toBe(false);
    });

    it('rejects invalid subtask points', () => {
      const result = validateTaskImport([
        row({ Title: 'A', 'Subtask Title': 's', 'Subtask Points': 'many' }),
      ]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0].message).toContain('Points must be a number');
      }
    });

    it('caps the file at 500 data rows', () => {
      const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => row());
      const result = validateTaskImport(rows);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors[0].message).toContain('500');
      }
    });

    it('accepts exactly 500 rows', () => {
      const result = validateTaskImport(
        Array.from({ length: MAX_IMPORT_ROWS }, (_, index) =>
          row({ Title: `Task ${index}` }),
        ),
      );

      expect(result.ok).toBe(true);
    });

    it('rejects an empty file', () => {
      const result = validateTaskImport([]);

      expect(result.ok).toBe(false);
    });

    it('collects several row errors at once (all-or-nothing)', () => {
      const result = validateTaskImport([
        row({ Title: '' }),
        row({ Points: 'x' }),
        row({ Title: 'Good' }),
      ]);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.length).toBe(2);
      }
    });
  });

  describe('parseCsvRows', () => {
    it('parses a comma CSV with defaults and quoted cells', () => {
      const text = [
        csvRow(TEMPLATE_HEADERS as readonly string[]),
        csvRow(['Task A', 'note, with comma', '5', 'Done', '', '', '']),
      ].join('\n');

      const rows = parseCsvRows(text);

      expect(rows).toEqual([
        {
          'Title': 'Task A',
          'Note': 'note, with comma',
          'Points': '5',
          'Column': 'Done',
          'Subtask Title': '',
          'Subtask Points': '',
          'Subtask Category': '',
        },
      ]);
    });

    it('auto-detects the semicolon delimiter and ignores the BOM', () => {
      const text = `\uFEFFTitle;Subtask Title\nTask A;Sub 1`;

      const rows = parseCsvRows(text);

      expect(rows).toEqual([
        {
          'Title': 'Task A',
          'Note': '',
          'Points': '',
          'Column': '',
          'Subtask Title': 'Sub 1',
          'Subtask Points': '',
          'Subtask Category': '',
        },
      ]);
    });

    it('matches headers case-insensitively', () => {
      const rows = parseCsvRows('title,points\nA,2');

      expect(rows[0]['Title']).toBe('A');
      expect(rows[0]['Points']).toBe('2');
    });

    it('keeps escaped quotes inside quoted cells', () => {
      const rows = parseCsvRows('Title,Note\nA,"say ""hi"""');

      expect(rows[0]['Note']).toBe('say "hi"');
    });
  });

  describe('template builders', () => {
    it('builds a CSV template with headers and the example rows', () => {
      const csv = buildTemplateCsv();
      const rows = parseCsvRows(csv);

      expect(rows).toHaveLength(2);
      expect(rows[0]['Title']).toBe('Ship the pricing page');
      expect(rows[0]['Subtask Category']).toBe('Design');
      expect(rows[1]['Subtask Title']).toBe('Deploy behind a feature flag');
    });

    it('builds an xlsx template with Tasks + Instructions sheets', async () => {
      const buffer = await buildTemplateWorkbook();
      const ExcelJS = await import('exceljs');
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as never);

      expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
        'Tasks',
        'Instructions',
      ]);

      const tasks = workbook.getWorksheet('Tasks')!;
      const headerRow = tasks.getRow(1);
      expect(
        TEMPLATE_HEADERS.map((header, index) => headerRow.getCell(index + 1).value),
      ).toEqual(TEMPLATE_HEADERS as unknown as readonly string[]);

      expect(tasks.rowCount).toBe(3); // header + 2 example rows
      expect(tasks.getRow(2).getCell(1).value).toBe('Ship the pricing page');
      expect(workbook.getWorksheet('Instructions')!.rowCount).toBeGreaterThan(3);
    });
  });
});

// HU-021: the `Points` column is interpreted in the destination unit.
describe('task-import.model (hours projects)', () => {
  it('normalises task and subtask estimates to hours', () => {
    const result = validateTaskImport([
      row({ Title: 'A', Points: '2.4', 'Subtask Title': 's', 'Subtask Points': '900' }),
    ], 'hours');

    expect(result.ok).toBe(true);
    expect(result.ok && result.tasks[0].points).toBe(2.5);
    expect(result.ok && result.tasks[0].subtasks[0].points).toBe(500);
  });

  it('keeps rejecting non-numeric estimates with the hours wording', () => {
    const result = validateTaskImport(
      [row({ Title: 'A', Points: 'many' })],
      'hours',
    );

    expect(result.ok).toBe(false);
    expect(!result.ok && result.errors[0].message).toContain('Hours must be a number');
  });

  it('rejects points-mode values below 1 but accepts them as hours', () => {
    expect(validateTaskImport([row({ Title: 'A', Points: '0.5' })], 'points').ok).toBe(false);
    expect(validateTaskImport([row({ Title: 'A', Points: '0.5' })], 'hours').ok).toBe(true);
  });

  it('builds a CSV template with hours examples', () => {
    const rows = parseCsvRows(buildTemplateCsv('hours'));

    expect(rows[0]['Points']).toBe('4');
    expect(rows[0]['Subtask Points']).toBe('1.5');
  });

  it('builds the points template as before', () => {
    const rows = parseCsvRows(buildTemplateCsv('points'));

    expect(rows[0]['Points']).toBe('5');
    expect(rows[0]['Subtask Points']).toBe('2');
  });

  it('mentions the unit in the workbook instructions for hours projects', async () => {
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await buildTemplateWorkbook('hours')) as never);

    const text = JSON.stringify(
      workbook.getWorksheet('Instructions')!.getSheetValues(),
    );

    expect(text).toContain('multiples of 0.5 between 0.5 and 500');
    expect(text).not.toContain('Points empty -> 3');
  });

  it('keeps the points wording in the workbook instructions', async () => {
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await buildTemplateWorkbook('points')) as never);

    const text = JSON.stringify(
      workbook.getWorksheet('Instructions')!.getSheetValues(),
    );

    expect(text).toContain('Points empty -> 3');
  });
});
