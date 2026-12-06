import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { NotesStore } from '../../../../../application/notes.store';
import { SubtasksStore } from '../../../../../application/subtasks.store';
import { ProjectNote } from '../../../../../domain/entities/project-note.model';
import { CelebrationsStore } from '../../../../shared/animations/celebrations.store';
import { celebrateRow } from '../../../../shared/animations/celebrate';
import {
  isSubtaskCategory,
  isSubtaskStatus,
  SUBTASK_CATEGORY_DEFINITIONS,
  Subtask,
  SubtaskAttachment,
  SubtaskCategory,
  subtaskCategoryColor,
  SubtaskDraft,
  SUBTASK_STATUS_DEFINITIONS,
  SubtaskStatus,
} from '../../../../../domain/entities/subtask.model';
import { DateLabelPipe } from '../../../../shared/pipes/date-label.pipe';
import { PointsPipe } from '../../../../shared/pipes/points.pipe';import { ButtonComponent } from '../../../../shared/ui/button/button';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { IconButtonComponent } from '../../../../shared/ui/icon-button/icon-button';
import { SubtaskFormComponent } from '../subtask-form/subtask-form';

export interface SubtaskFileRequest {
  readonly subtaskId: string;
  readonly file: File;
}

export interface SubtaskAttachmentRequest {
  readonly subtaskId: string;
  readonly attachmentId: string;
}

export interface SubtaskNoteLinkRequest {
  readonly subtaskId: string;
  readonly noteId: string;
  readonly noteTitle: string;
}

export interface SubtaskNoteUnlinkRequest extends SubtaskNoteLinkRequest {}

const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

/**
 * One subtask row: completion, priority, category colour, dates, own files and
 * references to project files. Emits every action so the container owns state.
 */
@Component({
  selector: 'app-subtask-item',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SubtaskFormComponent,
    ButtonComponent,
    IconComponent,
    IconButtonComponent,
    PointsPipe,
    DateLabelPipe,
  ],
  styleUrl: './subtask-item.css',
  template: `
    <article
      class="subtask"
      [class.subtask--done]="subtask().status === 'done'"
      [class.subtask--blocked]="subtask().status === 'blocked'"
      [style.--category-color]="categoryColor()"
    >
      @if (editing()) {
        <app-subtask-form
          [subtask]="subtask()"
          [unit]="unit()"
          (saved)="saved.emit($event)"
          (cancelled)="cancelled.emit()"
        />
      } @else {
        <header class="subtask__header">
          <select
            class="subtask__status"
            [attr.data-status]="subtask().status"
            [attr.aria-label]="'Status of ' + subtask().title"
            (change)="changeStatus($event)"
          >
            @for (state of statuses; track state.id) {
              <!-- [selected] per option: binding [value] on the select fires
                   before the options exist, so it silently resets to the first
                   option after a reload (the reported bug). -->
              <option [value]="state.id" [selected]="state.id === subtask().status">
                {{ state.label }}
              </option>
            }
          </select>

          <div class="subtask__main">
            <div class="subtask__title-row">
              <span class="subtask__priority">#{{ index() + 1 }}</span>
              <h4 class="subtask__title">{{ subtask().title }}</h4>
              <span class="subtask__points">{{ subtask().points | points:unit() }}</span>
            </div>

            <div class="subtask__meta">
              <select
                class="subtask__category"
                [attr.aria-label]="'Category of ' + subtask().title"
                (change)="changeCategory($event)"
              >
                @for (category of categories; track category.id) {
                  <option
                    [value]="category.id"
                    [selected]="category.id === subtask().category"
                  >
                    {{ category.label }}
                  </option>
                }
              </select>

              @if (subtask().startDate || subtask().endDate) {
                <span class="subtask__dates">
                  <app-icon name="calendar" [size]="11" />
                  @if (subtask().startDate) {
                    {{ subtask().startDate | dateLabel }}
                  }
                  @if (subtask().endDate) {
                    @if (subtask().startDate) {
                      <span aria-hidden="true">–</span>
                    }
                    {{ subtask().endDate | dateLabel }}
                  }
                </span>
              }
            </div>
          </div>

          <div class="subtask__actions">
            <button
              appIconButton
              icon="arrow-up"
              [label]="'Move ' + subtask().title + ' up'"
              [disabled]="index() === 0"
              (click)="moveRequested.emit(index() - 1)"
            ></button>
            <button
              appIconButton
              icon="arrow-down"
              [label]="'Move ' + subtask().title + ' down'"
              [disabled]="index() >= total() - 1"
              (click)="moveRequested.emit(index() + 1)"
            ></button>
            <button
              appIconButton
              icon="edit"
              [label]="'Edit subtask ' + subtask().title"
              (click)="editRequested.emit()"
            ></button>
            <button
              appIconButton
              icon="sparkles"
              [label]="'Run agent on ' + subtask().title"
              (click)="runRequested.emit()"
            ></button>
            <button
              appIconButton
              icon="trash"
              [label]="'Delete subtask ' + subtask().title"
              (click)="deleteRequested.emit()"
            ></button>
          </div>
        </header>
      }

      <div class="subtask__files">
        @for (attachment of subtask().attachments; track attachment.id) {
          <span class="file-chip">
            <button
              type="button"
              class="file-chip__name"
              [attr.title]="'Download ' + attachment.fileName"
              (click)="downloadAttachment(attachment)"
            >
              <app-icon name="paperclip" [size]="10" />
              {{ attachment.fileName }}
            </button>
            <button
              type="button"
              class="file-chip__remove"
              [attr.aria-label]="'Remove ' + attachment.fileName"
              (click)="removeAttachment.emit({ subtaskId: subtask().id, attachmentId: attachment.id })"
            >
              <app-icon name="close" [size]="9" />
            </button>
          </span>
        }

        @for (note of linkedNotes(); track note.id) {
          <span class="file-chip file-chip--linked">
            <button
              type="button"
              class="file-chip__name"
              [attr.title]="'Download ' + note.title"
              (click)="downloadNote(note)"
            >
              <app-icon name="link" [size]="10" />
              {{ note.title }}
            </button>
            <button
              type="button"
              class="file-chip__remove"
              [attr.aria-label]="'Unlink ' + note.title"
              (click)="
                unlinkNote.emit({
                  subtaskId: subtask().id,
                  noteId: note.id,
                  noteTitle: note.title,
                })
              "
            >
              <app-icon name="close" [size]="9" />
            </button>
          </span>
        }

        <input #fileInput type="file" hidden (change)="onFile($event)" />
        <button
          appButton
          variant="ghost"
          size="sm"
          type="button"
          class="subtask__file-action"
          (click)="fileInput.click()"
        >
          <app-icon name="paperclip" [size]="10" />
          Attach
        </button>

        @if (linkableNotes().length) {
          <span class="subtask__link">
            <select
              class="subtask__select"
              [value]="selectedNoteId()"
              aria-label="Project file to link"
              (change)="onNoteSelect($event)"
            >
              <option value="">Link project file…</option>
              @for (note of linkableNotes(); track note.id) {
                <option [value]="note.id">{{ note.title }}</option>
              }
            </select>
            <button
              appButton
              variant="ghost"
              size="sm"
              type="button"
              [disabled]="!selectedNoteId()"
              (click)="linkSelected()"
            >
              Link
            </button>
          </span>
        }
      </div>

      @if (fileError()) {
        <p class="subtask__error" role="alert">{{ fileError() }}</p>
      }
    </article>
  `,
})
export class SubtaskItemComponent {
  readonly subtask = input.required<Subtask>();
  readonly index = input.required<number>();
  readonly total = input.required<number>();
  readonly editing = input(false);
  readonly projectNotes = input<readonly ProjectNote[]>([]);
  /** HU-021: unit of the owning project (`pts` / `h`). */
  readonly unit = input<'pts' | 'h'>('pts');

  readonly statusChanged = output<SubtaskStatus>();
  readonly moveRequested = output<number>();
  readonly editRequested = output<void>();
  readonly deleteRequested = output<void>();
  readonly saved = output<SubtaskDraft>();
  readonly cancelled = output<void>();
  readonly categoryChanged = output<SubtaskCategory>();
  readonly attachFile = output<SubtaskFileRequest>();
  readonly removeAttachment = output<SubtaskAttachmentRequest>();
  readonly linkNote = output<SubtaskNoteLinkRequest>();
  readonly unlinkNote = output<SubtaskNoteUnlinkRequest>();
  /** HU-022: per-row "Run agent" on this subtask. */
  readonly runRequested = output<void>();

  private readonly notes = inject(NotesStore);
  private readonly subtasksStore = inject(SubtasksStore);
  private readonly celebrations = inject(CelebrationsStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Previously observed status; `null` = row just mounted. */
  private previousStatus: Subtask['status'] | null = null;

  constructor() {
    // HU-015: subtle celebration when the row *enters* done via the status
    // flow (already-persisted change, no polling). Reverting never celebrates;
    // mounting inside done is a restore, not a completion.
    effect(() => {
      const status = this.subtask().status;
      const previous = this.previousStatus;
      this.previousStatus = status;

      const enteredDone =
        previous !== null && previous !== 'done' && status === 'done';

      if (!enteredDone || !this.celebrations.animationsAllowed()) {
        return;
      }

      const row = this.host.nativeElement.querySelector('.subtask');
      if (row instanceof HTMLElement) {
        celebrateRow(row);
      }
    });
  }

  protected readonly categories = SUBTASK_CATEGORY_DEFINITIONS;
  protected readonly statuses = SUBTASK_STATUS_DEFINITIONS;
  protected readonly selectedNoteId = signal('');
  protected readonly fileError = signal<string | null>(null);

  protected readonly categoryColor = computed(() =>
    subtaskCategoryColor(this.subtask().category),
  );

  protected readonly linkedNotes = computed(() => {
    const ids = new Set(this.subtask().linkedNoteIds);
    return this.projectNotes().filter((note) => ids.has(note.id));
  });

  protected readonly linkableNotes = computed(() => {
    const linked = new Set(this.subtask().linkedNoteIds);
    return this.projectNotes().filter((note) => !linked.has(note.id));
  });

  protected changeStatus(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (isSubtaskStatus(value)) {
      this.statusChanged.emit(value);
    }
  }

  protected changeCategory(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (isSubtaskCategory(value)) {
      this.categoryChanged.emit(value);
    }
  }

  protected onNoteSelect(event: Event): void {
    this.selectedNoteId.set((event.target as HTMLSelectElement).value);
  }

  protected linkSelected(): void {
    const noteId = this.selectedNoteId();
    const note = this.linkableNotes().find((candidate) => candidate.id === noteId);
    if (!note) {
      return;
    }

    this.linkNote.emit({
      subtaskId: this.subtask().id,
      noteId: note.id,
      noteTitle: note.title,
    });
    this.selectedNoteId.set('');
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    if (!file) {
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      this.fileError.set('That file is larger than 8 MB.');
      input.value = '';
      return;
    }

    this.fileError.set(null);
    this.attachFile.emit({ subtaskId: this.subtask().id, file });
    input.value = '';
  }

  protected async downloadAttachment(attachment: SubtaskAttachment): Promise<void> {
    const blob = await this.subtasksStore.readAttachment(this.subtask().id, attachment.id);
    if (blob) {
      this.downloadBlob(blob, attachment.fileName);
    }
  }

  protected async downloadNote(note: ProjectNote): Promise<void> {
    const blob = await this.notes.readAttachment(note.id);
    if (blob) {
      this.downloadBlob(blob, note.attachment?.fileName ?? note.title);
    }
  }

  private downloadBlob(blob: Blob, fileName: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}
