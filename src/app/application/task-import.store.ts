import { inject, Injectable, signal } from '@angular/core';
import { ActivityStore } from './activity.store';
import { BoardStore } from './board.store';
import {
  buildTemplateCsv,
  buildTemplateWorkbook,
  ImportRowError,
  ImportedTask,
  parseCsvRows,
  readWorkbookRows,
  RawRow,
  TaskImportResult,
  TEMPLATE_FILE_BASE,
  validateTaskImport,
} from './task-import.model';
import { SubtasksStore } from './subtasks.store';
import { ImportTasksUseCase } from './use-cases/import-tasks.use-case';
import { Measurement, Project, projectUnit } from '../domain/entities/project.model';
import { formatEstimate } from '../domain/entities/estimate.model';
import { estimateUnitWord } from './describe-changes';

/** Outcome of one applied import, for the UI status line. */
export interface ImportFileResult {
  readonly ok: boolean;
  readonly tasks: number;
  readonly subtasks: number;
  /** First few validation errors when the file was rejected. */
  readonly errors: readonly ImportRowError[];
  /** Total number of validation errors. */
  readonly errorCount: number;
}

const MAX_REPORTED_ERRORS = 3;

/**
 * HU-020 orchestrator: template download and Excel/CSV import into the
 * active project. Validation (analyze) is all-or-nothing and happens before
 * the confirmation; a rejected file never mutates tasks, subtasks or activity.
 */
@Injectable({ providedIn: 'root' })
export class TaskImportStore {
  private readonly board = inject(BoardStore);
  private readonly subtasks = inject(SubtasksStore);
  private readonly activity = inject(ActivityStore);
  private readonly importTasks = inject(ImportTasksUseCase);

  /** True while a file is being read, validated or applied. */
  readonly busy = signal(false);

  downloadTemplate(format: 'xlsx' | 'csv', measurement: Measurement = 'points'): void {
    void (async () => {
      const blob =
        format === 'csv'
          ? new Blob([buildTemplateCsv(measurement)], { type: 'text/csv;charset=utf-8' })
          : new Blob([await buildTemplateWorkbook(measurement)], {
              type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            });

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${TEMPLATE_FILE_BASE}.${format}`;
      anchor.click();
      URL.revokeObjectURL(url);
    })();
  }

  /**
   * Reads and validates the file without touching any state. Returns the
   * parsed tasks (to confirm with the user) or the row errors.
   */
  async analyzeFile(
    file: File,
    measurement: Measurement = 'points',
  ): Promise<TaskImportResult> {
    this.busy.set(true);
    try {
      return validateTaskImport(await this.readRows(file), measurement);
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Appends previously validated tasks to the given project and records ONE
   * summary activity entry. Only called after the user confirms.
   */
  applyImported(
    imported: readonly ImportedTask[],
    fileName: string,
    project: Project,
  ): ImportFileResult {
    const beforeTasks = this.board.tasks().length;
    const beforeSubtasks = this.subtasks.subtasks().length;

    const output = this.importTasks.execute({
      tasks: this.board.tasks(),
      subtasks: this.subtasks.subtasks(),
      projectId: project.id,
      imported,
      measurement: project.measurement,
    });

    this.board.applyImport(
      output.tasks.slice(beforeTasks),
      output.subtasks.slice(beforeSubtasks),
    );

    // HU-021: the summary reports the total estimate in the project's unit.
    const totalEstimate = imported.reduce(
      (sum, task) =>
        sum + task.points + task.subtasks.reduce((inner, subtask) => inner + subtask.points, 0),
      0,
    );

    this.activity.record({
      projectId: project.id,
      type: 'task.imported',
      subject: fileName,
      details: [
        { label: 'Tasks', from: '', to: String(output.taskCount) },
        { label: 'Subtasks', from: '', to: String(output.subtaskCount) },
        {
          label: estimateUnitWord(projectUnit(project)),
          from: '',
          to: formatEstimate(totalEstimate, project.measurement),
        },
      ],
    });

    return {
      ok: true,
      tasks: output.taskCount,
      subtasks: output.subtaskCount,
      errors: [],
      errorCount: 0,
    };
  }

  /** UI helper: builds the result line of a rejected file. */
  rejectedResult(errors: readonly ImportRowError[]): ImportFileResult {
    return {
      ok: false,
      tasks: 0,
      subtasks: 0,
      errors: errors.slice(0, MAX_REPORTED_ERRORS),
      errorCount: errors.length,
    };
  }

  private async readRows(file: File): Promise<readonly RawRow[]> {
    return file.name.toLowerCase().endsWith('.csv')
      ? parseCsvRows(await file.text())
      : readWorkbookRows(await file.arrayBuffer());
  }
}
