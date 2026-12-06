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
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { NotesStore } from '../../../../../application/notes.store';
import { NoteKind, ProjectNote } from '../../../../../domain/entities/project-note.model';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { IconComponent, IconName } from '../../../../shared/ui/icon/icon';
import { RichEditorComponent } from '../../../../shared/rich-text/rich-editor/rich-editor';

const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const DOCUMENT_ACCEPT =
  '.pdf,.doc,.docx,.odt,.rtf,.txt,.md,.markdown,.csv,.xls,.xlsx,.ods,.ppt,.pptx,.odp,.json,.xml,.yaml,.yml';
const DOCUMENT_EXTENSIONS = new Set(
  DOCUMENT_ACCEPT.split(',').map((extension) => extension.slice(1)),
);
const IMAGE_EXTENSIONS = new Set([
  'avif',
  'bmp',
  'gif',
  'heic',
  'heif',
  'jpeg',
  'jpg',
  'png',
  'svg',
  'webp',
]);

interface KindOption {
  readonly value: NoteKind;
  readonly label: string;
  readonly icon: IconName;
}

const KIND_OPTIONS: readonly KindOption[] = [
  { value: 'text', label: 'Text', icon: 'note' },
  { value: 'secret', label: 'Secret', icon: 'lock' },
  { value: 'image', label: 'Image', icon: 'image' },
  { value: 'document', label: 'Document', icon: 'file' },
];

/** Creates and edits text, secret, image and document notes for a project. */
@Component({
  selector: 'app-note-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ButtonComponent, IconComponent, RichEditorComponent],
  styleUrl: './note-composer.css',
  template: `
    <form class="composer" [formGroup]="form" (ngSubmit)="submit()">
      @if (!noteToEdit()) {
        <div class="composer__kinds" role="group" aria-label="Note type">
          @for (option of kinds; track option.value) {
            <button
              type="button"
              class="composer__kind"
              [class.composer__kind--active]="kind() === option.value"
              [attr.aria-pressed]="kind() === option.value"
              (click)="selectKind(option.value)"
            >
              <app-icon [name]="option.icon" [size]="12" />
              {{ option.label }}
            </button>
          }
        </div>
      } @else {
        <p class="composer__editing-type">
          @if (originTitle()) {
            Editing inherited {{ noteToEdit()?.kind }} note from
            <strong>{{ originTitle() }}</strong>; changes save there.
          } @else {
            Editing {{ noteToEdit()?.kind }} note. Its type and project stay the same.
          }
        </p>
      }

      <div class="composer__fields">
        <label class="field">
          <span class="field__label">
            Title
            <span class="field__hint">optional</span>
          </span>
          <input
            class="field__input"
            formControlName="title"
            type="text"
            [placeholder]="titlePlaceholder()"
            autocomplete="off"
          />
        </label>

        @if (isFile()) {
          <label class="field">
            <span class="field__label">
              @if (noteToEdit()) {
                {{ kind() === 'image' ? 'Replace image' : 'Replace document' }}
              } @else {
                {{ kind() === 'image' ? 'Image file' : 'Document' }}
              }
            </span>
            <input
              #fileInput
              class="field__input field__file"
              type="file"
              [attr.accept]="accept()"
              (change)="onFile($event)"
            />
          </label>
          @if (noteToEdit()?.attachment; as attachment) {
            <p class="composer__file-hint">
              Current file: <strong>{{ attachment.fileName }}</strong>. Leave the picker empty to
              keep it.
            </p>
          }
          @if (file(); as replacement) {
            <p class="composer__file-hint" role="status">
              Replacement selected: <strong>{{ replacement.name }}</strong>
            </p>
          }
        } @else if (isText()) {
          <div class="field">
            <div class="composer__editor-head">
              <span class="field__label">Note</span>
              <button
                type="button"
                class="composer__import"
                (click)="importMdInput()?.nativeElement.click()"
              >
                <app-icon name="file" [size]="12" />
                Import .md
              </button>
              <input
                #importMdInputEl
                class="composer__import-input"
                type="file"
                accept=".md,.markdown,text/markdown,text/plain"
                (change)="onImportMd($event)"
              />
            </div>
            <app-rich-editor
              formControlName="body"
              label="Note"
              [showPreview]="true"
              (filesPasted)="onPastedFiles($event)"
            ></app-rich-editor>
          </div>
        } @else {
          <label class="field">
            <span class="field__label">Secret value</span>
            <textarea
              class="field__input field__textarea"
              formControlName="body"
              rows="2"
              placeholder="Paste the value you need to keep at hand"
            ></textarea>
          </label>
        }
      </div>

      @if (error()) {
        <p class="composer__error" role="alert">{{ error() }}</p>
      }

      <div class="composer__actions">
        <span class="composer__hint">{{ hint() }}</span>
        <div class="composer__action-buttons">
          @if (noteToEdit()) {
            <button
              appButton
              variant="ghost"
              size="sm"
              type="button"
              [disabled]="busy()"
              (click)="cancelled.emit()"
            >
              Cancel
            </button>
          }
          <button appButton variant="dark" size="sm" type="submit" [disabled]="busy()">
            {{ busy() ? 'Saving…' : noteToEdit() ? 'Save changes' : 'Add note' }}
          </button>
        </div>
      </div>
    </form>
  `,
})
export class NoteComposerComponent {
  readonly projectId = input.required<string>();
  readonly noteToEdit = input<ProjectNote | null>(null);
  readonly originTitle = input<string | null>(null);

  readonly created = output<ProjectNote>();
  readonly updated = output<ProjectNote>();
  readonly cancelled = output<void>();

  private readonly notes = inject(NotesStore);
  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');
  private readonly importMdInput = viewChild<ElementRef<HTMLInputElement>>('importMdInputEl');
  private readonly editor = viewChild(RichEditorComponent);

  protected readonly kinds = KIND_OPTIONS;
  protected readonly kind = signal<NoteKind>('text');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: [''],
    body: [''],
  });

  protected readonly isFile = computed(() => {
    const kind = this.kind();
    return kind === 'image' || kind === 'document';
  });

  protected readonly isText = computed(() => this.kind() === 'text');

  protected readonly file = signal<File | null>(null);
  private readonly fileValidationFailed = signal(false);
  private initializedNoteId: string | null = null;

  constructor() {
    effect(() => {
      const note = this.noteToEdit();
      if (!note || note.id === this.initializedNoteId) {
        return;
      }

      this.initializedNoteId = note.id;
      this.kind.set(note.kind);
      this.form.setValue({ title: note.title, body: note.body });
      this.file.set(null);
      this.fileValidationFailed.set(false);
      this.error.set(null);
    });
  }

  protected selectKind(kind: NoteKind): void {
    if (this.noteToEdit()) {
      return;
    }

    this.kind.set(kind);
    this.error.set(null);
    this.file.set(null);
    this.fileValidationFailed.set(false);
    const input = this.fileInput()?.nativeElement;
    if (input) {
      input.value = '';
    }
  }

  protected accept(): string | null {
    return this.kind() === 'image' ? 'image/*' : DOCUMENT_ACCEPT;
  }

  protected titlePlaceholder(): string {
    return this.kind() === 'secret'
      ? 'e.g. Staging credentials'
      : this.kind() === 'image'
        ? 'e.g. Brand board'
        : this.kind() === 'document'
          ? 'e.g. Signed contract'
          : 'e.g. Meeting notes';
  }

  protected hint(): string {
    if (this.kind() === 'secret') {
      return 'Masked in the UI. Stored locally, not encrypted.';
    }
    if (this.isFile()) {
      return this.noteToEdit()
        ? 'Files up to 8 MB. Leave the replacement empty to keep the current file.'
        : 'Files up to 8 MB, stored locally.';
    }
    return 'Markdown supported. Paste a screenshot to attach it.';
  }

  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    if (!file) {
      this.file.set(null);
      this.fileValidationFailed.set(false);
      this.error.set(null);
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      this.error.set('That file is larger than 8 MB.');
      this.file.set(null);
      this.fileValidationFailed.set(true);
      input.value = '';
      return;
    }

    if (!isValidFileForKind(file, this.kind())) {
      this.error.set(
        this.kind() === 'image'
          ? 'Choose an image file.'
          : 'Choose a document file such as PDF, Word, spreadsheet or text.',
      );
      this.file.set(null);
      this.fileValidationFailed.set(true);
      input.value = '';
      return;
    }

    this.file.set(file);
    this.fileValidationFailed.set(false);
    this.error.set(null);
    if (!this.form.controls.title.value.trim()) {
      this.form.controls.title.setValue(file.name);
    }
  }

  /**
   * HU-016: screenshots pasted in the editor become image attachments of the
   * project through the regular attachment flow (never inline binary).
   */
  protected async onPastedFiles(files: readonly File[]): Promise<void> {
    if (this.noteToEdit()) {
      this.error.set(
        'Pasted screenshots create a separate image note; they cannot be added while editing.',
      );
      return;
    }

    const file = files.find((candidate) => candidate.type.startsWith('image/'));
    if (!file) {
      this.error.set('Only image pastes can be attached.');
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      this.error.set('That image is larger than 8 MB.');
      return;
    }

    const fallbackTitle = file.name && file.name !== 'image.png' ? file.name : 'Pasted screenshot';
    const note = await this.notes.create(
      this.projectId(),
      {
        kind: 'image',
        title: this.form.controls.title.value.trim() || fallbackTitle,
        body: '',
        attachment: {
          fileName: file.name || 'screenshot.png',
          mimeType: file.type || 'image/png',
          size: file.size,
        },
      },
      file,
    );

    if (!note) {
      this.error.set('Could not store that screenshot.');
      return;
    }

    this.editor()?.insertText(`📎 Screenshot attached as note “${note.title}”.`);
    this.created.emit(note);
  }

  /**
   * HU-016: an .md file becomes a new text note (title = filename, 8 MB cap,
   * same sanitizer as everything else).
   */
  protected async onImportMd(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }

    if (file.size > MAX_ATTACHMENT_BYTES) {
      this.error.set('That Markdown file is larger than 8 MB.');
      return;
    }

    this.busy.set(true);
    this.error.set(null);

    let body = '';
    try {
      body = await file.text();
    } catch {
      this.busy.set(false);
      this.error.set('Could not read that file.');
      return;
    }

    if (this.noteToEdit()) {
      this.form.controls.body.setValue(body);
      this.error.set(null);
      this.busy.set(false);
      return;
    }

    const note = await this.notes.create(
      this.projectId(),
      {
        kind: 'text',
        title: this.form.controls.title.value.trim() || file.name.replace(/\.(md|markdown)$/i, ''),
        body,
        attachment: null,
      },
      null,
    );

    this.busy.set(false);

    if (!note) {
      this.error.set('Could not import that file.');
      return;
    }

    this.form.setValue({ title: '', body: '' });
    this.created.emit(note);
  }

  protected async submit(): Promise<void> {
    if (this.busy()) {
      return;
    }
    if (this.fileValidationFailed()) {
      return;
    }

    const kind = this.kind();
    const file = this.isFile() ? this.file() : null;
    const existing = this.noteToEdit();
    const body = this.form.controls.body.value;

    if (this.isFile() && !file && !existing?.attachment) {
      this.error.set('Choose a file first.');
      return;
    }

    if (!this.isFile() && !body.trim()) {
      this.error.set('Write something first.');
      return;
    }

    this.busy.set(true);
    this.error.set(null);

    const attachment = file
      ? {
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
        }
      : (existing?.attachment ?? null);
    const draft = { kind, title: this.form.controls.title.value, body, attachment };

    const note = existing
      ? await this.notes.update(existing.id, draft, file)
      : await this.notes.create(this.projectId(), draft, file);

    this.busy.set(false);

    if (!note) {
      this.error.set(
        existing
          ? 'Could not save the changes. The existing note and file were kept.'
          : 'Could not save that note. Try a smaller file.',
      );
      return;
    }

    if (existing) {
      this.updated.emit(note);
      return;
    }

    this.form.setValue({ title: '', body: '' });
    this.file.set(null);
    const input = this.fileInput()?.nativeElement;
    if (input) {
      input.value = '';
    }
    this.created.emit(note);
  }
}

function isValidFileForKind(file: File, kind: NoteKind): boolean {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (kind === 'image') {
    return file.type.startsWith('image/') || IMAGE_EXTENSIONS.has(extension);
  }

  if (kind !== 'document') {
    return false;
  }

  return DOCUMENT_EXTENSIONS.has(extension) || file.type.startsWith('text/');
}
