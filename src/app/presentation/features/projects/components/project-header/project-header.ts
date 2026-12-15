import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Project } from '../../../../../domain/entities/project.model';
import { AlertsStore } from '../../../../../application/alerts.store';
import { TaskImportStore, ImportFileResult } from '../../../../../application/task-import.store';
import { ImportRowError } from '../../../../../application/task-import.model';
import { DateLabelPipe } from '../../../../shared/pipes/date-label.pipe';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { PanelDirective } from '../../../../shared/ui/panel/panel.directive';
import { renderMarkdown } from '../../../../shared/rich-text/markdown-renderer';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

/** Result or error line shown under the import actions. */
interface ImportStatus {
  readonly ok: boolean;
  readonly text: string;
}

/**
 * Unified project overview: title/dates/description on the left, project
 * actions and the progress panel (projected) on the right. Fixes the old
 * stacked header + hero, which pushed the board out of view.
 */
@Component({
  selector: 'app-project-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, IconComponent, DateLabelPipe, PanelDirective],
  styleUrl: './project-header.css',
  template: `
    @if (project(); as current) {
      <header class="project-header" appPanel>
        <div class="project-header__main">
          <p class="project-header__kicker">
            @if (parentTitle(); as title) {
              Part of {{ title }}
            } @else {
              Project
            }
          </p>
          <h1 class="project-header__title">{{ current.title }}</h1>
          <p class="project-header__dates">
            <app-icon name="calendar" [size]="13" />
            <span>{{ current.startDate | dateLabel }}</span>
            <span class="project-header__dash" aria-hidden="true">–</span>
            <span>{{ current.endDate ? (current.endDate | dateLabel) : 'Open ended' }}</span>
          </p>

          <section
            class="project-header__description-block"
            aria-labelledby="project-description-title"
          >
            <div class="project-header__description-head">
              <h2 class="project-header__section-label" id="project-description-title">
                Description
              </h2>
              <!-- Edit/Notes belong to this section: they act on what is read here. -->
              <div class="project-header__description-actions">
                <button
                  appButton
                  variant="ghost"
                  size="sm"
                  type="button"
                  (click)="hubRequested.emit()"
                >
                  <app-icon name="note" [size]="12" />
                  Notes & history
                </button>
                <button
                  appButton
                  variant="ghost"
                  size="sm"
                  type="button"
                  (click)="editRequested.emit()"
                >
                  <app-icon name="edit" [size]="12" />
                  Edit
                </button>
              </div>
            </div>

            @if (current.description) {
              <div
                class="project-header__description markdown-body"
                [innerHTML]="renderedDescription()"
              ></div>
            } @else {
              <p class="project-header__description-empty">
                No description yet. Use <strong>Edit</strong> to add context for the team and the
                AI.
              </p>
            }
          </section>
        </div>

        <div class="project-header__aside">
          <div class="project-header__actions">
            <button
              appButton
              variant="ghost"
              size="sm"
              type="button"
              (click)="alertsRequested.emit()"
            >
              <app-icon name="bell" [size]="13" />
              Alerts
              @if (alertCounts().total > 0) {
                <span
                  class="project-header__badge"
                  [class.project-header__badge--alert]="alertCounts().actionable > 0"
                >
                  {{ alertCounts().total }}
                </span>
              }
            </button>
            @if (!isContainer()) {
              <button
                appButton
                variant="ghost"
                size="sm"
                type="button"
                (click)="aiSuggestRequested.emit()"
              >
                <app-icon name="sparkles" [size]="13" />
                Suggest with AI
              </button>
            }
            <div class="project-header__template">
              <button
                appButton
                variant="ghost"
                size="sm"
                type="button"
                [disabled]="importStore.busy()"
                (click)="toggleTemplateMenu()"
              >
                <app-icon name="download" [size]="13" />
                Download template
              </button>
              @if (templateMenuOpen()) {
                <div class="project-header__menu">
                  <button type="button" (click)="downloadTemplate('xlsx')">
                    Excel (.xlsx)
                  </button>
                  <button type="button" (click)="downloadTemplate('csv')">CSV (.csv)</button>
                </div>
              }
            </div>
            <button
              appButton
              variant="ghost"
              size="sm"
              type="button"
              [disabled]="isContainer() || importStore.busy()"
              (click)="pickFile()"
            >
              <app-icon name="upload" [size]="13" />
              Import tasks
            </button>
          </div>

          @if (status(); as currentStatus) {
            <p
              class="project-header__status"
              [class.project-header__status--error]="!currentStatus.ok"
            >
              {{ currentStatus.text }}
            </p>
          }

          <!-- The board page projects <app-board-hero> here (compact progress). -->
          <ng-content select="[project-progress]" />
        </div>
      </header>

      <input
        #fileInput
        type="file"
        accept=".xlsx,.csv"
        hidden
        (change)="onFileChanged(fileInput)"
      />
    }
  `,
})
export class ProjectHeaderComponent {
  readonly project = input<Project | null>(null);
  /** Title of the parent project; null when the open project is a root. */
  readonly parentTitle = input<string | null>(null);
  /** HU-020: containers hold no tasks, so importing is disabled there. */
  readonly isContainer = input(false);

  protected readonly importStore = inject(TaskImportStore);
  private readonly alerts = inject(AlertsStore);

  protected readonly templateMenuOpen = signal(false);
  protected readonly status = signal<ImportStatus | null>(null);

  readonly editRequested = output<void>();
  readonly hubRequested = output<void>();
  /** Opens the alerts modal of the open project. */
  readonly alertsRequested = output<void>();
  /** HU-018: opens the AI task suggestions modal (leaf projects only). */
  readonly aiSuggestRequested = output<void>();

  /** HU-016: the description is Markdown, rendered with the shared renderer. */
  protected readonly renderedDescription = computed<SafeHtml>(() =>
    // DOMPurify sanitizes first; Angular bypass keeps tables/checkboxes intact.
    this.sanitizer.bypassSecurityTrustHtml(
      renderMarkdown(this.project()?.description ?? ''),
    ),
  );

  /** Alerts of the open project; the badge highlights urgent ones. */
  protected readonly alertCounts = computed(() => {
    const project = this.project();
    return project ? this.alerts.countsOf(project.id) : { total: 0, actionable: 0 };
  });

  private readonly sanitizer = inject(DomSanitizer);
  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  protected toggleTemplateMenu(): void {
    this.templateMenuOpen.update((open) => !open);
  }

  protected downloadTemplate(format: 'xlsx' | 'csv'): void {
    this.templateMenuOpen.set(false);
    // HU-021: the template speaks the unit of the active project.
    this.importStore.downloadTemplate(format, this.project()?.measurement ?? 'points');
    this.status.set({ ok: true, text: `Template tasks-template.${format} downloaded` });
  }

  protected pickFile(): void {
    this.fileInput()?.nativeElement.click();
  }

  protected async onFileChanged(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    const project = this.project();
    if (!file || !project) {
      return;
    }

    // HU-021: the `Points` column is read in the project's unit.
    const result = await this.importStore.analyzeFile(file, project.measurement);

    if (!result.ok) {
      this.status.set({ ok: false, text: this.describeErrors(result.errors, result.errors.length) });
      return;
    }

    const tasks = result.tasks.length;
    const subtasks = result.tasks.reduce((sum, task) => sum + task.subtasks.length, 0);
    const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

    if (
      !confirm(`Add ${plural(tasks, 'task')} and ${plural(subtasks, 'subtask')} to ${project.title}?`)
    ) {
      return;
    }

    const applied: ImportFileResult = this.importStore.applyImported(
      result.tasks,
      file.name,
      project,
    );
    this.status.set({
      ok: true,
      text: `Added ${plural(applied.tasks, 'task')} and ${plural(applied.subtasks, 'subtask')}`,
    });
  }

  /** First errors with their file row, plus the total when more exist. */
  private describeErrors(errors: readonly ImportRowError[], total: number): string {
    const listed = errors
      .map((error) => `Row ${error.row}: ${error.message}`)
      .join(' · ');
    const extra = total > errors.length ? ` (+${total - errors.length} more)` : '';
    return `Import rejected — ${listed}${extra}`;
  }
}
