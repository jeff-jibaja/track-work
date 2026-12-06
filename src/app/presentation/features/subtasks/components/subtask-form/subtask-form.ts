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
import { DEFAULT_TASK_POINTS } from '../../../../../domain/entities/task.model';
import {
  DEFAULT_SUBTASK_CATEGORY,
  SUBTASK_CATEGORY_DEFINITIONS,
  Subtask,
  SubtaskCategory,
  SubtaskDraft,
} from '../../../../../domain/entities/subtask.model';
import { nonBlank } from '../../../../shared/forms/non-blank.validator';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { HourPickerComponent } from '../../../../shared/ui/hour-picker/hour-picker';
import { PointPickerComponent } from '../../../../shared/ui/point-picker/point-picker';

/** Create/edit form of a subtask: title, category, estimate and dates. */
@Component({
  selector: 'app-subtask-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ButtonComponent, PointPickerComponent, HourPickerComponent],
  styleUrl: './subtask-form.css',
  template: `
    <form class="subtask-form" [formGroup]="form" (ngSubmit)="submit()">
      <div class="subtask-form__head">
        <span class="subtask-form__kicker">
          {{ subtask() ? 'Edit subtask' : 'New subtask' }}
        </span>
      </div>

      <label class="field">
        <span class="field__label">Title</span>
        <input
          #titleInput
          class="field__input"
          formControlName="title"
          type="text"
          placeholder="e.g. Write the migration script"
          autocomplete="off"
        />
      </label>

      <div class="subtask-form__grid">
        <label class="field">
          <span class="field__label">Category</span>
          <select class="field__input" formControlName="category">
            @for (category of categories; track category.id) {
              <option [value]="category.id">{{ category.label }}</option>
            }
          </select>
        </label>

        <div class="field">
          <span class="field__label">{{ unit() === 'h' ? 'Hours' : 'Points' }}</span>
          @if (unit() === 'h') {
            <app-hour-picker formControlName="points" label="Subtask hours" />
          } @else {
            <app-point-picker formControlName="points" label="Subtask points" />
          }
        </div>
      </div>

      <div class="subtask-form__grid">
        <label class="field">
          <span class="field__label">
            Start date
            <span class="field__hint">optional</span>
          </span>
          <input class="field__input" formControlName="startDate" type="date" />
        </label>

        <label class="field">
          <span class="field__label">
            End date
            <span class="field__hint">optional</span>
          </span>
          <input class="field__input" formControlName="endDate" type="date" />
        </label>
      </div>

      @if (rangeInvalid()) {
        <p class="subtask-form__error" role="alert">
          The end date must be on or after the start date.
        </p>
      }

      <footer class="subtask-form__actions">
        <button appButton variant="ghost" size="sm" type="button" (click)="cancelled.emit()">
          Cancel
        </button>
        <button
          appButton
          variant="dark"
          size="sm"
          type="submit"
          [disabled]="form.invalid || rangeInvalid()"
        >
          {{ subtask() ? 'Save' : 'Add subtask' }}
        </button>
      </footer>
    </form>
  `,
})
export class SubtaskFormComponent implements OnInit {
  readonly subtask = input<Subtask | null>(null);
  /** HU-021: unit of the owning project (`pts` / `h`). */
  readonly unit = input<'pts' | 'h'>('pts');

  readonly saved = output<SubtaskDraft>();
  readonly cancelled = output<void>();

  protected readonly categories = SUBTASK_CATEGORY_DEFINITIONS;

  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');

  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: ['', [Validators.required, nonBlank]],
    category: [DEFAULT_SUBTASK_CATEGORY as SubtaskCategory],
    points: [DEFAULT_TASK_POINTS, [Validators.required, Validators.min(0.5), Validators.max(500)]],
    startDate: [''],
    endDate: [''],
  });

  constructor() {
    afterNextRender(() => this.titleInput()?.nativeElement.focus());
  }

  ngOnInit(): void {
    const subtask = this.subtask();
    this.form.setValue({
      title: subtask?.title ?? '',
      category: subtask?.category ?? DEFAULT_SUBTASK_CATEGORY,
      points: subtask?.points ?? DEFAULT_TASK_POINTS,
      startDate: subtask?.startDate ?? '',
      endDate: subtask?.endDate ?? '',
    });
  }

  protected rangeInvalid(): boolean {
    const { startDate, endDate } = this.form.getRawValue();
    return !!startDate && !!endDate && endDate < startDate;
  }

  protected submit(): void {
    if (this.form.invalid || this.rangeInvalid()) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    this.saved.emit({
      title: value.title,
      category: value.category,
      points: value.points,
      startDate: value.startDate || null,
      endDate: value.endDate || null,
    });
  }
}
