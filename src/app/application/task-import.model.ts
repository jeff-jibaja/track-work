/**
 * HU-020: import tasks from an Excel/CSV template.
 *
 * Pure logic: raw rows -> validated and grouped tasks. ExcelJs is only used
 * for workbook reading and template building; every validation rule is plain
 * TypeScript so it can be unit tested without a browser.
 */

import { DEFAULT_MEASUREMENT, Measurement } from '../domain/entities/project.model';
import {
  DEFAULT_SUBTASK_CATEGORY,
  SUBTASK_CATEGORIES,
  SubtaskCategory,
} from '../domain/entities/subtask.model';
import { normalizeHours } from '../domain/entities/estimate.model';
import { DEFAULT_TASK_POINTS, TaskStatus } from '../domain/entities/task.model';
import ExcelJS from 'exceljs';

/** Hard cap of data rows per file (HU-020). */
export const MAX_IMPORT_ROWS = 500;

export const TEMPLATE_FILE_BASE = 'tasks-template';

/** Canonical column names of the downloadable template. */
export const TEMPLATE_HEADERS = [
  'Title',
  'Note',
  'Points',
  'Column',
  'Subtask Title',
  'Subtask Points',
  'Subtask Category',
] as const;

type TemplateHeader = (typeof TEMPLATE_HEADERS)[number];

/** One raw file row, keyed by the canonical template headers. */
export type RawRow = Readonly<Record<TemplateHeader, string>>;

/** A rejected row, numbered as in the file (header row = 1). */
export interface ImportRowError {
  readonly row: number;
  readonly message: string;
}

export interface ImportedSubtask {
  readonly title: string;
  readonly points: number;
  readonly category: SubtaskCategory;
}

export interface ImportedTask {
  readonly title: string;
  readonly note: string;
  readonly points: number;
  readonly status: TaskStatus;
  readonly subtasks: readonly ImportedSubtask[];
}

export type TaskImportResult =
  | { readonly ok: true; readonly tasks: readonly ImportedTask[] }
  | { readonly ok: false; readonly errors: readonly ImportRowError[] };

/** `Column` label -> board status. */
const COLUMN_STATUS: Readonly<Record<string, TaskStatus>> = {
  'todo': 'todo',
  'in progress': 'progress',
  'done': 'done',
};

/** One validated file row, before grouping by title. */
interface ParsedRow {
  readonly row: number;
  readonly title: string;
  readonly note: string;
  readonly points: number;
  readonly status: TaskStatus;
  /** `null` when `Subtask Title` is empty (the row defines a task). */
  readonly subtask: ImportedSubtask | null;
}

function textOf(row: RawRow, key: TemplateHeader): string {
  const value = row[key];
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Estimate cell (task or subtask). Empty -> default; non-numeric -> invalid.
 * Points keep the current rules; hours are normalised to 0.5 steps within
 * [0.5, 500] (HU-021: the column is interpreted in the destination unit).
 */
function parseEstimateCell(
  raw: string,
  measurement: Measurement,
): { points: number } | 'invalid' | 'empty' {
  if (!raw) {
    return 'empty';
  }

  const points = Number(raw);
  if (!Number.isFinite(points)) {
    return 'invalid';
  }

  if (measurement === 'hours') {
    return { points: normalizeHours(points) };
  }

  if (points < 1) {
    return 'invalid';
  }

  return { points: Math.round(points) };
}

/** Invalid-estimate error message, worded in the destination unit. */
function estimateErrorMessage(measurement: Measurement, subject: string): string {
  return measurement === 'hours'
    ? `Hours must be a number of hours for "${subject}"`
    : `Points must be a number for "${subject}"`;
}

function parseColumnCell(raw: string): { status: TaskStatus } | 'invalid' | 'empty' {
  if (!raw) {
    return 'empty';
  }

  const status = COLUMN_STATUS[raw.toLowerCase()];
  return status ? { status } : 'invalid';
}

function parseCategoryCell(raw: string): { category: SubtaskCategory } | 'invalid' | 'empty' {
  if (!raw) {
    return 'empty';
  }

  const category = raw.toLowerCase();
  return (SUBTASK_CATEGORIES as readonly string[]).includes(category)
    ? { category: category as SubtaskCategory }
    : 'invalid';
}

/** Per-row validation: fields, defaults and subtask cells. */
export function parseWorkbookRows(
  rows: readonly RawRow[],
  measurement: Measurement = DEFAULT_MEASUREMENT,
): { ok: true; rows: readonly ParsedRow[] } | { ok: false; errors: readonly ImportRowError[] } {
  const errors: ImportRowError[] = [];
  const parsed: ParsedRow[] = [];

  rows.forEach((row, index) => {
    // The header occupies row 1 of the file.
    const rowNumber = index + 2;
    const title = textOf(row, 'Title');

    if (!title) {
      errors.push({ row: rowNumber, message: 'Title is required' });
      return;
    }

    const pointsCell = parseEstimateCell(textOf(row, 'Points'), measurement);
    if (pointsCell === 'invalid') {
      errors.push({ row: rowNumber, message: estimateErrorMessage(measurement, title) });
      return;
    }

    const columnCell = parseColumnCell(textOf(row, 'Column'));
    if (columnCell === 'invalid') {
      errors.push({
        row: rowNumber,
        message: `Column must be todo / in progress / done for "${title}"`,
      });
      return;
    }

    const subtaskTitle = textOf(row, 'Subtask Title');
    let subtask: ImportedSubtask | null = null;

    if (subtaskTitle) {
      const subtaskPoints = parseEstimateCell(textOf(row, 'Subtask Points'), measurement);
      if (subtaskPoints === 'invalid') {
        errors.push({
          row: rowNumber,
          message: estimateErrorMessage(measurement, subtaskTitle),
        });
        return;
      }

      const categoryCell = parseCategoryCell(textOf(row, 'Subtask Category'));
      if (categoryCell === 'invalid') {
        errors.push({
          row: rowNumber,
          message: `Subtask Category is not valid for "${subtaskTitle}"`,
        });
        return;
      }

      subtask = {
        title: subtaskTitle,
        points: subtaskPoints === 'empty' ? DEFAULT_TASK_POINTS : subtaskPoints.points,
        category: categoryCell === 'empty' ? DEFAULT_SUBTASK_CATEGORY : categoryCell.category,
      };
    }

    parsed.push({
      row: rowNumber,
      title,
      note: textOf(row, 'Note'),
      points: pointsCell === 'empty' ? DEFAULT_TASK_POINTS : pointsCell.points,
      status: columnCell === 'empty' ? 'todo' : columnCell.status,
      subtask,
    });
  });

  return errors.length ? { ok: false, errors } : { ok: true, rows: parsed };
}

/**
 * Groups parsed rows by exact title and checks cross-row conflicts
 * (differing task fields, duplicate subtask titles).
 */
export function groupImportedTasks(
  rows: readonly ParsedRow[],
): TaskImportResult {
  const errors: ImportRowError[] = [];
  const order: string[] = [];
  const groups = new Map<
    string,
    { task: ImportedTask; subtasks: ImportedSubtask[]; titles: Set<string> }
  >();

  for (const row of rows) {
    let group = groups.get(row.title);

    if (!group) {
      group = {
        task: {
          title: row.title,
          note: row.note,
          points: row.points,
          status: row.status,
          subtasks: [],
        },
        subtasks: [],
        titles: new Set(),
      };
      groups.set(row.title, group);
      order.push(row.title);
    } else {
      // Task fields must agree across every row of the same title.
      if (group.task.note !== row.note) {
        errors.push({ row: row.row, message: `Conflicting Note for task "${row.title}"` });
      }
      if (group.task.points !== row.points) {
        errors.push({ row: row.row, message: `Conflicting Points for task "${row.title}"` });
      }
      if (group.task.status !== row.status) {
        errors.push({ row: row.row, message: `Conflicting Column for task "${row.title}"` });
      }
    }

    if (row.subtask) {
      if (group.titles.has(row.subtask.title)) {
        errors.push({
          row: row.row,
          message: `Duplicate subtask "${row.subtask.title}" in task "${row.title}"`,
        });
      } else {
        group.titles.add(row.subtask.title);
        group.subtasks.push(row.subtask);
      }
    }
  }

  if (errors.length) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    tasks: order.map((title) => {
      const group = groups.get(title)!;
      return { ...group.task, subtasks: group.subtasks };
    }),
  };
}

/** Full validation: row cap, per-row parsing and grouping. */
export function validateTaskImport(
  rows: readonly RawRow[],
  measurement: Measurement = DEFAULT_MEASUREMENT,
): TaskImportResult {
  if (rows.length > MAX_IMPORT_ROWS) {
    return {
      ok: false,
      errors: [
        {
          row: 0,
          message: `A file can hold at most ${MAX_IMPORT_ROWS} rows (${rows.length} found)`,
        },
      ],
    };
  }

  if (!rows.length) {
    return { ok: false, errors: [{ row: 1, message: 'The file has no data rows' }] };
  }

  const parsed = parseWorkbookRows(rows, measurement);
  if (!parsed.ok) {
    return parsed;
  }

  return groupImportedTasks(parsed.rows);
}

/* ------------------------------------------------------------------ */
/* Template generation                                                 */
/* ------------------------------------------------------------------ */

/** Example rows of the template, in the unit of the target project. */
function exampleRows(measurement: Measurement): readonly RawRow[] {
  return measurement === 'hours'
    ? [
        {
          'Title': 'Ship the pricing page',
          'Note': 'New prices with the savings calculator',
          'Points': '4',
          'Column': 'In progress',
          'Subtask Title': 'Review the copy',
          'Subtask Points': '1.5',
          'Subtask Category': 'Design',
        },
        {
          'Title': 'Ship the pricing page',
          'Note': '',
          'Points': '',
          'Column': '',
          'Subtask Title': 'Deploy behind a feature flag',
          'Subtask Points': '2',
          'Subtask Category': 'Ops',
        },
      ]
    : [
        {
          'Title': 'Ship the pricing page',
          'Note': 'New prices with the savings calculator',
          'Points': '5',
          'Column': 'In progress',
          'Subtask Title': 'Review the copy',
          'Subtask Points': '2',
          'Subtask Category': 'Design',
        },
        {
          'Title': 'Ship the pricing page',
          'Note': '',
          'Points': '',
          'Column': '',
          'Subtask Title': 'Deploy behind a feature flag',
          'Subtask Points': '3',
          'Subtask Category': 'Ops',
        },
      ];
}

/** Instructions sheet lines, mentioning the unit of the target project. */
function instructions(measurement: Measurement): readonly string[] {
  const estimateRule =
    measurement === 'hours'
      ? 'Points and Subtask Points are HOURS: multiples of 0.5 between 0.5 and 500 (empty -> 3).'
      : 'Points empty -> 3. Column empty -> To do (todo / in progress / done).';

  return [
    'One row = one task (empty Subtask Title) or one subtask of the task whose Title repeats.',
    'A task with subtasks uses one row per subtask, repeating Title and task fields.',
    `Title is required. ${estimateRule}`,
    'Subtask Category: QA, Analysis, Development, Implementation, Design or Ops (empty -> Development).',
    'Rows with the same Title are merged into one task; conflicting fields are rejected.',
    'Maximum 500 rows. Nothing is imported if any row has an error.',
  ];
}

/** Plain-text CSV template (Tasks sheet only). */
export function buildTemplateCsv(measurement: Measurement = DEFAULT_MEASUREMENT): string {
  const escape = (value: string): string =>
    /[",;\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

  const rows = exampleRows(measurement);
  const lines = [TEMPLATE_HEADERS.join(',')];
  for (const row of rows) {
    lines.push(TEMPLATE_HEADERS.map((header) => escape(row[header])).join(','));
  }

  return `${lines.join('\n')}\n`;
}

/** Xlsx template with the Tasks sheet and an Instructions sheet. */
export async function buildTemplateWorkbook(
  measurement: Measurement = DEFAULT_MEASUREMENT,
): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();

  const tasks = workbook.addWorksheet('Tasks');
  tasks.columns = TEMPLATE_HEADERS.map((header) => ({ header, key: header }));
  for (const row of exampleRows(measurement)) {
    tasks.addRow(TEMPLATE_HEADERS.map((header) => row[header]));
  }

  const instructionsSheet = workbook.addWorksheet('Instructions');
  instructionsSheet.getColumn(1).width = 90;
  for (const line of instructions(measurement)) {
    instructionsSheet.addRow([line]);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  // ExcelJS returns its own Buffer-like type backed by an ArrayBuffer.
  return buffer as ArrayBuffer;
}

/* ------------------------------------------------------------------ */
/* File reading                                                        */
/* ------------------------------------------------------------------ */

function canonicalHeader(value: string): TemplateHeader | null {
  const header = TEMPLATE_HEADERS.find(
    (candidate) => candidate.toLowerCase() === value.trim().toLowerCase(),
  );
  return header ?? null;
}

function toRawRow(cells: readonly string[], headers: readonly (TemplateHeader | null)[]): RawRow {
  const row: Record<TemplateHeader, string> = {
    'Title': '',
    'Note': '',
    'Points': '',
    'Column': '',
    'Subtask Title': '',
    'Subtask Points': '',
    'Subtask Category': '',
  };

  headers.forEach((header, index) => {
    if (header) {
      row[header] = cells[index] ?? '';
    }
  });

  return row;
}

/** Reads the first sheet (or the `Tasks` sheet) of an xlsx workbook. */
export async function readWorkbookRows(buffer: ArrayBuffer): Promise<readonly RawRow[]> {
  const workbook = new ExcelJS.Workbook();
  // ExcelJS types the payload as its own Buffer-like; an ArrayBuffer works.
  await workbook.xlsx.load(buffer as never);

  const sheet =
    workbook.worksheets.find((sheet) => sheet.name.toLowerCase() === 'tasks') ??
    workbook.worksheets[0];
  if (!sheet) {
    return [];
  }

  const headers: (TemplateHeader | null)[] = [];
  sheet.getRow(1).eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber - 1] = canonicalHeader(String(cell.value ?? ''));
  });

  const rows: RawRow[] = [];
  sheet.eachRow({ includeEmpty: false }, (sheetRow, rowNumber) => {
    if (rowNumber === 1) {
      return;
    }

    const cells: string[] = [];
    sheetRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const value = cell.value;
      cells[colNumber - 1] =
        value === null || value === undefined
          ? ''
          : typeof value === 'object' && 'text' in (value as object)
            ? String((value as { text: unknown }).text ?? '')
            : String(value);
    });

    rows.push(toRawRow(cells, headers));
  });

  return rows;
}

/** Quote aware split of one CSV line. */
function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let index = 0; index < line.length; index++) {
    const char = line[index];

    if (char === '"') {
      if (inQuotes && line[index + 1] === '"') {
        current += '"';
        index++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      cells.push(current);
      current = '';
    } else {
      current += char;
    }
  }

  cells.push(current);
  return cells;
}

/** CSV file -> rows. Delimiter (`,` or `;`) auto-detected from the header line. */
export function parseCsvRows(text: string): readonly RawRow[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) {
    return [];
  }

  const headerLine = lines[0];
  const delimiter =
    (headerLine.match(/;/g)?.length ?? 0) > (headerLine.match(/,/g)?.length ?? 0) ? ';' : ',';

  const headers = splitCsvLine(headerLine, delimiter).map(canonicalHeader);
  return lines.slice(1).map((line) => toRawRow(splitCsvLine(line, delimiter), headers));
}
