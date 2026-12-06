import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ProjectNote } from '../../../../../domain/entities/project-note.model';
import { NotesStore } from '../../../../../application/notes.store';
import { FileSizePipe } from '../../../../shared/pipes/file-size.pipe';
import { TimestampPipe } from '../../../../shared/pipes/timestamp.pipe';
import { IconComponent, IconName } from '../../../../shared/ui/icon/icon';
import { IconButtonComponent } from '../../../../shared/ui/icon-button/icon-button';
import { renderMarkdown, toggleTaskItem } from '../../../../shared/rich-text/markdown-renderer';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

const KIND_ICONS: Readonly<Record<ProjectNote['kind'], IconName>> = {
  text: 'note',
  secret: 'lock',
  image: 'image',
  document: 'file',
};

/** Renders one project note: text, masked secret, image preview or download. */
@Component({
  selector: 'app-note-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, IconButtonComponent, FileSizePipe, TimestampPipe],
  styleUrl: './note-card.css',
  template: `
    <article class="note" [attr.data-kind]="note().kind">
      <header class="note__header">
        <span class="note__kind">
          <app-icon [name]="icon()" [size]="13" />
        </span>
        <h3 class="note__title">{{ note().title }}</h3>
        @if (originTitle(); as origin) {
          <span class="note__origin">{{ origin }}</span>
        }
        <button
          appIconButton
          icon="edit"
          [label]="'Edit note ' + note().title"
          (click)="requestEdit()"
        ></button>
        @if (isText()) {
          <button
            appIconButton
            [icon]="showSource() ? 'eye' : 'eye-off'"
            [label]="showSource() ? 'Show rendered' : 'Show Markdown source'"
            (click)="showSource.set(!showSource())"
          ></button>
        }
        @if (deletable()) {
          <button
            appIconButton
            icon="trash"
            [label]="'Delete note ' + note().title"
            (click)="deleteRequested.emit(note().id)"
          ></button>
        }
      </header>

      @switch (note().kind) {
        @case ('secret') {
          <div class="note__secret">
            <code class="note__value">{{ revealed() ? note().body : masked() }}</code>
            <div class="note__tools">
              <button
                appIconButton
                [icon]="revealed() ? 'eye-off' : 'eye'"
                [label]="revealed() ? 'Hide secret' : 'Reveal secret'"
                (click)="revealed.set(!revealed())"
              ></button>
              <button
                appIconButton
                icon="copy"
                [label]="copied() ? 'Copied' : 'Copy secret'"
                (click)="copy()"
              ></button>
            </div>
          </div>
          @if (copied()) {
            <p class="note__hint" role="status">Copied to clipboard.</p>
          }
        }
        @case ('image') {
          @if (url(); as src) {
            <img class="note__image" [src]="src" [alt]="note().title" loading="lazy" />
          } @else if (failed()) {
            <p class="note__hint">The image is no longer available.</p>
          } @else {
            <p class="note__hint">Loading image…</p>
          }
        }
        @case ('document') {
          <div class="note__document">
            <app-icon name="file" [size]="18" />
            <div class="note__document-meta">
              <span class="note__filename">{{ note().attachment?.fileName }}</span>
              <span class="note__size">{{ note().attachment?.size | fileSize }}</span>
            </div>
            @if (url(); as href) {
              <a
                class="note__download"
                [href]="href"
                [download]="note().attachment?.fileName || 'document'"
              >
                <app-icon name="download" [size]="12" />
                Download
              </a>
            } @else if (failed()) {
              <span class="note__hint">Unavailable</span>
            } @else {
              <span class="note__hint">Loading…</span>
            }
          </div>
        }
        @default {
          @if (showSource()) {
            <pre class="note__body note__body--source"><code>{{ note().body }}</code></pre>
          } @else {
            <div
              #rendered
              class="note__body markdown-body"
              [innerHTML]="renderedHtml()"
              (change)="onCheckboxChange($event)"
            ></div>
          }
        }
      }

      <p class="note__time">{{ note().createdAt | timestamp }}</p>
    </article>
  `,
})
export class NoteCardComponent implements OnDestroy {
  readonly note = input.required<ProjectNote>();
  /** Title of the project the note was inherited from (consolidated views). */
  readonly originTitle = input<string | null>(null);
  readonly deletable = input(true);

  readonly deleteRequested = output<string>();
  readonly editRequested = output<string>();

  private readonly notes = inject(NotesStore);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly rendered = viewChild<ElementRef<HTMLDivElement>>('rendered');

  protected readonly revealed = signal(false);
  protected readonly copied = signal(false);
  protected readonly url = signal<string | null>(null);
  protected readonly failed = signal(false);
  /** HU-016: toggle between the rendered view and the raw Markdown source. */
  protected readonly showSource = signal(false);

  protected readonly icon = computed(() => KIND_ICONS[this.note().kind]);
  protected readonly isText = computed(() => this.note().kind === 'text');

  /**
   * Sanitized by DOMPurify first (the single shared renderer); the Angular
   * sanitizer is bypassed afterwards because DOMPurify output is trusted and
   * Angular would otherwise strip the interactive task checkboxes.
   */
  protected readonly renderedHtml = computed<SafeHtml>(() =>
    this.sanitizer.bypassSecurityTrustHtml(this.isText() ? renderMarkdown(this.note().body) : ''),
  );

  protected readonly masked = computed(() =>
    '•'.repeat(Math.min(24, Math.max(8, this.note().body.length))),
  );

  private copiedTimer: number | null = null;

  constructor() {
    effect((onCleanup) => {
      const note = this.note();
      if (!note.attachment) {
        this.url.set(null);
        return;
      }

      let cancelled = false;
      let objectUrl: string | null = null;
      this.failed.set(false);

      void this.notes
        .readAttachment(note.id)
        .then((blob) => {
          if (cancelled) {
            return;
          }
          if (!blob) {
            this.failed.set(true);
            return;
          }
          objectUrl = URL.createObjectURL(blob);
          this.url.set(objectUrl);
        })
        .catch(() => {
          if (!cancelled) {
            this.failed.set(true);
          }
        });

      onCleanup(() => {
        cancelled = true;
        if (objectUrl) {
          URL.revokeObjectURL(objectUrl);
        }
      });
    });
  }

  ngOnDestroy(): void {
    if (this.copiedTimer !== null) {
      clearTimeout(this.copiedTimer);
    }
  }

  protected requestEdit(): void {
    this.revealed.set(false);
    this.editRequested.emit(this.note().id);
  }

  /**
   * HU-016: ticking a rendered checklist checkbox rewrites the nth task item
   * of the stored Markdown and persists it through the store.
   */
  protected onCheckboxChange(event: Event): void {
    const target = event.target as HTMLElement | null;
    if (!target?.classList.contains('task-list-item-checkbox')) {
      return;
    }

    const boxes = this.rendered()?.nativeElement.querySelectorAll('.task-list-item-checkbox') ?? [];
    let index = -1;
    boxes.forEach((box, position) => {
      if (box === target) {
        index = position;
      }
    });

    if (index < 0) {
      return;
    }

    const next = toggleTaskItem(this.note().body, index);
    if (next !== null) {
      this.notes.updateBody(this.note().id, next);
    } else {
      // Keep the visual state consistent with the stored Markdown.
      (target as HTMLInputElement).checked = !(target as HTMLInputElement).checked;
    }
  }

  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.note().body);
      this.copied.set(true);
      if (this.copiedTimer !== null) {
        clearTimeout(this.copiedTimer);
      }
      this.copiedTimer = window.setTimeout(() => this.copied.set(false), 1600);
    } catch {
      this.copied.set(false);
    }
  }
}
