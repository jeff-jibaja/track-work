import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { SubtasksStore } from '../../../../../application/subtasks.store';
import { TaskResultsStore } from '../../../../../application/task-results.store';
import { Task, TaskDraft } from '../../../../../domain/entities/task.model';
import { CelebrationsStore } from '../../../../shared/animations/celebrations.store';
import { launchConfetti } from '../../../../shared/animations/confetti';
import { playPop } from '../../../../shared/animations/pop-sound';
import { renderMarkdown } from '../../../../shared/rich-text/markdown-renderer';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { IconButtonComponent } from '../../../../shared/ui/icon-button/icon-button';
import { PointsPipe } from '../../../../shared/pipes/points.pipe';
import { TaskEditorComponent } from '../task-editor/task-editor';

export interface TaskDragStart {
  readonly event: PointerEvent;
  readonly element: HTMLElement;
}

/**
 * Presentational task card. It renders either the task summary or the inline
 * editor and reports every interaction to its parent. HU-021: every estimate
 * is labelled with the unit of the owning project.
 */
@Component({
  selector: 'app-task-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconButtonComponent, TaskEditorComponent, PointsPipe, IconComponent],
  styleUrl: './task-card.css',
  host: {
    '[class.task-card--accent]': 'accent()',
    '[class.task-card--dragging]': 'dragging()',
    '[class.task-card--editing]': 'editing()',
    '[attr.data-task-id]': 'task().id',
    '(pointerdown)': 'onPointerDown($event)',
    '(keydown)': 'onKeydown($event)',
    role: 'group',
    '[attr.tabindex]': 'focusable() ? 0 : null',
    '[attr.aria-label]':
      'cardLabel() + ". Press Alt and left or right arrow to move between columns."',
    '[attr.title]':
      'cardLabel() + ". Press Alt + ← / → to move between columns."',
  },
  template: `
    @if (editing()) {
      <app-task-editor
        [task]="task()"
        [accent]="accent()"
        [unit]="unit()"
        (saved)="draftSaved.emit($event)"
        (cancelled)="editCancelled.emit()"
      />
    } @else {
      <div class="task-card__main">
        <div class="task-card__heading">
          <p class="task-card__title">{{ task().title || 'Untitled task' }}</p>
          <span class="task-card__points" [attr.title]="task().points | points:unit()">
            {{ task().points | points:unit() }}
          </span>
        </div>
        @if (task().note) {
          <div class="task-card__note markdown-body" [innerHTML]="noteHtml()"></div>
        }

        @if (summary().total) {
          <button
            type="button"
            class="task-card__subtasks"
            [class.task-card__subtasks--pending]="subtasksPending()"
            [attr.aria-label]="
              (subtasksPending()
                ? 'Open subtasks of ' + task().title + ', still pending'
                : 'Open subtasks of ' + task().title)
            "
            (click)="detailRequested.emit()"
          >
            <app-icon name="list" [size]="11" />
            <span>{{ summary().done }}/{{ summary().total }} subtasks</span>
            <span class="task-card__subtasks-points">
              {{ summary().donePoints }}/{{ summary().points }} {{ unit() }}
            </span>
          </button>
        }

        @if (resultCount()) {
          <button
            type="button"
            class="task-card__results"
            [attr.aria-label]="'Open results of ' + task().title"
            (click)="detailRequested.emit()"
          >
            <app-icon name="history" [size]="11" />
            <span>{{ resultCount() }} {{ resultCount() === 1 ? 'result' : 'results' }}</span>
          </button>
        }
      </div>

      <div class="task-card__tools">
        <button
          appIconButton
          icon="list"
          label="Open subtasks"
          [accent]="accent()"
          (click)="detailRequested.emit()"
        ></button>
        <button
          appIconButton
          icon="edit"
          label="Edit task"
          [accent]="accent()"
          (click)="editRequested.emit()"
        ></button>
        <button
          appIconButton
          icon="trash"
          label="Delete task"
          [accent]="accent()"
          (click)="deleteRequested.emit()"
        ></button>
      </div>
    }
  `,
})
export class TaskCardComponent {
  readonly task = input.required<Task>();
  readonly accent = input(false);
  readonly editing = input(false);
  readonly dragging = input(false);
  readonly draggable = input(true);
  /** HU-021: unit of the owning project (`pts` / `h`). */
  readonly unit = input<'pts' | 'h'>('pts');

  readonly editRequested = output<void>();
  readonly deleteRequested = output<void>();
  readonly detailRequested = output<void>();
  readonly draftSaved = output<TaskDraft>();
  readonly editCancelled = output<void>();
  readonly dragStarted = output<TaskDragStart>();
  /** Keyboard move: -1 = previous column, +1 = next column. */
  readonly moveStep = output<-1 | 1>();

  private readonly subtasks = inject(SubtasksStore);
  private readonly taskResults = inject(TaskResultsStore);
  private readonly celebrations = inject(CelebrationsStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly summary = computed(() => this.subtasks.summary(this.task().id));
  protected readonly resultCount = computed(() => this.taskResults.count(this.task().id));

  /**
   * Done, but the subtask points don't add up yet: the card sits in Done
   * without its full weight counted in the board's total (§6.1). Flagged so
   * the pill gets the same amber treatment as a blocked subtask instead of
   * looking like a plain done card.
   */
  protected readonly subtasksPending = computed(() => {
    const status = this.task().status;
    const summary = this.summary();
    return status === 'done' && summary.points > 0 && summary.donePoints < summary.points;
  });

  /** Task details are Markdown; rendered through the shared sanitized pipeline. */
  protected readonly noteHtml = computed<SafeHtml>(() =>
    // DOMPurify-sanitized inside renderMarkdown; bypassing Angular afterwards.
    this.sanitizer.bypassSecurityTrustHtml(renderMarkdown(this.task().note)),
  );

  /** Accessible name of the card (drag ghosts and drafts may lack a title). */
  protected readonly cardLabel = computed(() => this.task().title.trim() || 'Untitled task');

  /** Cards being dragged, edited or rendered inside the ghost are not movers. */
  protected readonly focusable = computed(
    () => this.draggable() && !this.editing() && !this.dragging(),
  );

  /** Previously observed status; `null` = card just mounted (no history yet). */
  private previousStatus: Task['status'] | null = null;

  constructor() {
    // HU-015: detect the transition *into* Done from already-persisted state
    // changes. Mounting inside Done only celebrates during a live session
    // (created directly in Done), never when restoring the board on boot.
    // Reordering within Done keeps the component instance, so its transition
    // is done → done and never fires; leaving Done is ignored.
    effect(() => {
      const status = this.task().status;
      const previous = this.previousStatus;
      this.previousStatus = status;

      const enteredDone =
        previous === null
          ? status === 'done' && this.celebrations.shouldCelebrateOnMount()
          : previous !== 'done' && status === 'done';

      if (!enteredDone || !this.celebrations.animationsAllowed()) {
        return;
      }

      launchConfetti(this.host.nativeElement);
      if (this.celebrations.sound()) {
        playPop();
      }
    });
  }

  /**
   * Keyboard move affordance: Alt/⌘ + ArrowLeft/ArrowRight moves the task to
   * the previous/next column. Ignored while editing or when the focus is
   * inside a text field, so text navigation shortcuts keep working.
   */
  protected onKeydown(event: KeyboardEvent): void {
    if (!this.focusable() || event.shiftKey || event.ctrlKey) {
      return;
    }
    if (!(event.altKey || event.metaKey)) {
      return;
    }

    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, [contenteditable="true"]')) {
      return;
    }

    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (step === 0) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.moveStep.emit(step as -1 | 1);
  }

  protected onPointerDown(event: PointerEvent): void {    if (!this.draggable() || this.editing() || event.button !== 0) {
      return;
    }

    const target = event.target;
    if (target instanceof Element && target.closest('button, input, textarea, a')) {
      return;
    }

    const element = event.currentTarget;
    if (!(element instanceof HTMLElement)) {
      return;
    }

    this.dragStarted.emit({ event, element });
  }
}
