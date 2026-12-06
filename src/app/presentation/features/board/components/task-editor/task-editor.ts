import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  OnInit,
  output,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Task, TaskDraft, DEFAULT_TASK_POINTS } from '../../../../../domain/entities/task.model';
import { nonBlank } from '../../../../shared/forms/non-blank.validator';import { ButtonComponent } from '../../../../shared/ui/button/button';
import { HourPickerComponent } from '../../../../shared/ui/hour-picker/hour-picker';
import { PointPickerComponent } from '../../../../shared/ui/point-picker/point-picker';

/**
 * Inline editor for a task. Knows nothing about the board: it receives the task
 * and emits the edited draft (or a cancellation). HU-021: the estimate control
 * follows the project's unit — Fibonacci chips for points, a 0.5-step number
 * input for hours.
 */
@Component({
  selector: 'app-task-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ButtonComponent, PointPickerComponent, HourPickerComponent],
  styleUrl: './task-editor.css',
  host: {
    '[class.task-editor--accent]': 'accent()',
  },
  template: `
    <form class="task-editor__form" [formGroup]="form" (ngSubmit)="submit()">
      <input
        #titleInput
        class="task-editor__field task-editor__title"
        formControlName="title"
        type="text"
        placeholder="Task name"
        aria-label="Task name"
        autocomplete="off"
        spellcheck="false"
        (keydown.escape)="cancelled.emit()"
      />
      <input
        class="task-editor__field task-editor__note"
        formControlName="note"
        type="text"
        placeholder="Add a note"
        aria-label="Task note"
        autocomplete="off"
        spellcheck="false"
        (keydown.escape)="cancelled.emit()"
      />

      <div class="task-editor__points">
        <span class="task-editor__points-label">{{ unit() === 'h' ? 'Hours' : 'Points' }}</span>
        @if (unit() === 'h') {
          <app-hour-picker formControlName="points" label="Task hours" />
        } @else {
          <app-point-picker formControlName="points" />
        }
      </div>

      <div class="task-editor__actions">
        <button appButton variant="ghost" size="sm" type="button" (click)="cancelled.emit()">
          Cancel
        </button>
        <button appButton variant="dark" size="sm" type="submit" [disabled]="form.invalid">
          Save
        </button>
      </div>
    </form>
  `,
})
export class TaskEditorComponent implements OnInit {
  readonly task = input.required<Task>();
  readonly accent = input(false);
  /** HU-021: unit of the owning project (`pts` / `h`). */
  readonly unit = input<'pts' | 'h'>('pts');

  readonly saved = output<TaskDraft>();
  readonly cancelled = output<void>();

  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: ['', [Validators.required, nonBlank]],
    note: [''],
    // Bounds cover both units: points >= 1 via the picker, hours in [0.5, 500].
    points: [DEFAULT_TASK_POINTS, [Validators.required, Validators.min(0.5), Validators.max(500)]],
  });

  private readonly titleInput = viewChild.required<ElementRef<HTMLInputElement>>('titleInput');

  constructor() {
    afterNextRender(() => {
      const input = this.titleInput().nativeElement;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    });
  }

  ngOnInit(): void {
    this.form.setValue({
      title: this.task().title,
      note: this.task().note,
      points: this.task().points,
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      return;
    }

    this.saved.emit({
      title: this.form.controls.title.value,
      note: this.form.controls.note.value,
      points: this.form.controls.points.value,
    });
  }
}
