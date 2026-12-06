import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  forwardRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { Editor } from '@tiptap/core';
import Link from '@tiptap/extension-link';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import { Table } from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from 'tiptap-markdown';
import { renderMarkdown } from '../markdown-renderer';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

/**
 * WYSIWYG Markdown editor (HU-016). TipTap on top, Markdown underneath: the
 * value bound to forms / parents is always the serialized Markdown, which is
 * the single source of truth. Optional live split view (editor | rendered
 * preview, stacked on narrow screens) driven by the shared renderer.
 */
@Component({
  selector: 'app-rich-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [],
  styleUrl: './rich-editor.css',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => RichEditorComponent),
      multi: true,
    },
  ],
  template: `
    <div class="rich-editor">
      @if (ready()) {
        <div class="rich-editor__toolbar" role="toolbar" aria-label="Formatting">
          <button
            type="button"
            class="rich-editor__tool"
            title="Bold (Ctrl+B)"
            aria-label="Bold"
            (click)="bold()"
          >
            B
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Italic (Ctrl+I)"
            aria-label="Italic"
            (click)="italic()"
          >
            <i>I</i>
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Strikethrough"
            aria-label="Strikethrough"
            (click)="strike()"
          >
            <s>S</s>
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Heading"
            aria-label="Heading"
            (click)="heading()"
          >
            H2
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Bullet list"
            aria-label="Bullet list"
            (click)="bulletList()"
          >
            •
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Numbered list"
            aria-label="Numbered list"
            (click)="orderedList()"
          >
            1.
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Checklist"
            aria-label="Checklist"
            (click)="taskList()"
          >
            ☑
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Quote"
            aria-label="Quote"
            (click)="blockquote()"
          >
            ”
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Code block"
            aria-label="Code block"
            (click)="codeBlock()"
          >
            Code
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Link"
            aria-label="Insert link"
            (click)="link()"
          >
            Link
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Table"
            aria-label="Insert table"
            (click)="table()"
          >
            Table
          </button>
          <button
            type="button"
            class="rich-editor__tool"
            title="Separator"
            aria-label="Insert separator"
            (click)="hr()"
          >
            ―
          </button>
        </div>
      }

      <div class="rich-editor__panes" [class.rich-editor__panes--split]="showPreview()">
        <div class="rich-editor__area">
          <div #host class="rich-editor__input" [attr.aria-label]="label()"></div>
        </div>
        @if (showPreview()) {
          <div
            class="rich-editor__preview markdown-body"
            [innerHTML]="previewHtml()"
            aria-label="Rendered preview"
          ></div>
        }
      </div>
    </div>
  `,
})
export class RichEditorComponent implements ControlValueAccessor {
  /** Accessible label for the editable region. */
  readonly label = input('Rich text');
  /** Live split view: editor on the left, rendered preview on the right. */
  readonly showPreview = input(false);

  /** Screenshots pasted into the editor; the caller stores them as attachments. */
  readonly filesPasted = output<readonly File[]>();

  private readonly destroyRef = inject(DestroyRef);
  private readonly host = viewChild<ElementRef<HTMLDivElement>>('host');

  private editor: Editor | null = null;
  private readonly ready = signal(false);

  private readonly sanitizer = inject(DomSanitizer);

  /** The Markdown source of truth, kept in sync with the editor document. */
  private readonly markdown = signal('');

  protected readonly previewHtml = computed<SafeHtml>(() =>
    // DOMPurify-sanitized inside renderMarkdown; bypassing Angular afterwards.
    this.sanitizer.bypassSecurityTrustHtml(renderMarkdown(this.markdown())),
  );

  private onChange: (value: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;
  private lastWritten: string | null = null;
  private disabled = false;

  constructor() {
    afterNextRender(() => {
      const host = this.host()?.nativeElement;
      if (!host) {
        return;
      }

      const editor = new Editor({
        element: host,
        content: this.markdown(),
        editable: !this.disabled,
        extensions: [
          StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
          Link.configure({
            openOnClick: false,
            autolink: true,
            linkOnPaste: true,
          }),
          TaskList,
          TaskItem.configure({ nested: true }),
          Table.configure({ resizable: false, renderWrapper: true }),
          TableRow,
          TableHeader,
          TableCell,
          Markdown.configure({
            html: false,
            breaks: true,
            linkify: true,
          }),
        ],
        editorProps: {
          // Screenshot pastes become attachments (HU-016); never inline binary.
          handlePaste: (_view, event) => {
            const files = event.clipboardData?.files;
            if (files && files.length > 0) {
              event.preventDefault();
              this.filesPasted.emit(Array.from(files));
              return true;
            }
            return false;
          },
          handleDOMEvents: {
            blur: () => {
              this.onTouched();
              return false;
            },
          },
        },
        onUpdate: ({ editor }) => {
          const value = editor.storage['markdown'].getMarkdown() as string;
          this.markdown.set(value);
          this.lastWritten = value;
          this.onChange(value);
        },
      });

      this.editor = editor;
      this.ready.set(true);

      this.destroyRef.onDestroy(() => editor.destroy());
    });
  }

  /** Appends a plain-text reference (used for pasted screenshot notes). */
  insertText(text: string): void {
    const editor = this.editor;
    if (!editor) {
      return;
    }
    const end = editor.state.doc.content.size;
    editor
      .chain()
      .focus()
      .insertContentAt(end, {
        type: 'paragraph',
        content: [{ type: 'text', text }],
      })
      .run();
  }

  // --- Toolbar commands -----------------------------------------------------

  private chain() {
    return this.editor!.chain().focus();
  }

  protected bold(): void {
    this.chain().toggleBold().run();
  }

  protected italic(): void {
    this.chain().toggleItalic().run();
  }

  protected strike(): void {
    this.chain().toggleStrike().run();
  }

  protected heading(): void {
    this.chain().toggleHeading({ level: 2 }).run();
  }

  protected bulletList(): void {
    this.chain().toggleBulletList().run();
  }

  protected orderedList(): void {
    this.chain().toggleOrderedList().run();
  }

  protected taskList(): void {
    this.chain().toggleTaskList().run();
  }

  protected blockquote(): void {
    this.chain().toggleBlockquote().run();
  }

  protected codeBlock(): void {
    this.chain().toggleCodeBlock().run();
  }

  protected link(): void {
    const editor = this.editor;
    if (!editor) {
      return;
    }
    const url = window.prompt('Link URL');
    if (url === null) {
      return;
    }
    if (!url.trim()) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  }

  protected table(): void {
    this.chain()
      .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
      .run();
  }

  protected hr(): void {
    this.chain().setHorizontalRule().run();
  }

  // --- ControlValueAccessor -------------------------------------------------

  writeValue(value: string | null): void {
    const markdown = value ?? '';
    if (markdown === this.lastWritten) {
      return;
    }
    this.lastWritten = markdown;
    this.markdown.set(markdown);
    // setContent(..., false): do not emit an update round-trip.
    this.editor?.commands.setContent(markdown, false);
  }

  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled = isDisabled;
    this.editor?.setEditable(!isDisabled);
  }
}
