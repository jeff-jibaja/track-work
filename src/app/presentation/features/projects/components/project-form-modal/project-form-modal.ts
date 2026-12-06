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
import {
  DEFAULT_MEASUREMENT,
  MEASUREMENTS,
  Measurement,
  Project,
  ProjectDraft,
} from '../../../../../domain/entities/project.model';
import { Clock } from '../../../../../domain/ports/clock.port';
import { nonBlank } from '../../../../shared/forms/non-blank.validator';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { ModalComponent } from '../../../../shared/ui/modal/modal';
import { RichEditorComponent } from '../../../../shared/rich-text/rich-editor/rich-editor';

/**
 * Centered create/edit project form. The start date defaults to the day the
 * project is created, and the end date is optional. In subproject mode (a
 * parent is given) both dates are required and must fit the parent's window.
 */
@Component({
  selector: 'app-project-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ButtonComponent, ModalComponent, RichEditorComponent],
  styleUrl: './project-form-modal.css',
  template: `
    <app-modal
      [title]="
        project()
          ? 'Edit project'
          : parent()
            ? 'New subproject of ' + parent()!.title
            : 'New project'
      "
      (closed)="closed.emit()"
    >
      <form class="project-form" [formGroup]="form" (ngSubmit)="submit()">
        <label class="field">
          <span class="field__label">Title</span>
          <input
            #titleInput
            class="field__input"
            formControlName="title"
            type="text"
            placeholder="Launch sprint"
            autocomplete="off"
            autofocus
          />
          @if (form.controls.title.invalid && form.controls.title.touched) {
            <span class="field__error">A title is required.</span>
          }
        </label>

        <div class="field">
          <span class="field__label">
            Description
            <span class="field__hint">optional · Markdown</span>
          </span>
          <app-rich-editor
            formControlName="description"
            label="Description"
          ></app-rich-editor>
        </div>

        <div class="project-form__dates">
          <label class="field">
            <span class="field__label">Start date</span>
            <input class="field__input" formControlName="startDate" type="date" />
          </label>

          <label class="field">
            <span class="field__label">
              End date
              @if (parent()) {
                <span class="field__hint">required</span>
              } @else {
                <span class="field__hint">optional</span>
              }
            </span>
            <input class="field__input" formControlName="endDate" type="date" />
          </label>
        </div>

        <!-- HU-021: how effort is measured. Exclusive; switching never
             converts stored numbers, only the labels. -->
        <label class="field">
          <span class="field__label">
            Measurement
            <span class="field__hint">points by default</span>
          </span>
          <select class="field__input" formControlName="measurement">
            @for (option of measurementOptions; track option) {
              <option [value]="option">{{ option === 'hours' ? 'Hours' : 'Points' }}</option>
            }
          </select>
        </label>

        @if (missingEnd()) {
          <p class="project-form__error" role="alert">
            Subprojects are timeboxed: an end date is required.
          </p>
        } @else if (rangeInvalid()) {
          <p class="project-form__error" role="alert">
            The end date must be on or after the start date.
          </p>
        } @else if (outsideParent()) {
          <p class="project-form__error" role="alert">
            The dates must stay within {{ parent()!.title }}'s window
            ({{ parent()!.startDate }} → {{ parent()!.endDate ?? 'open' }}).
          </p>
        }

        <footer class="project-form__actions">
          <button appButton variant="ghost" type="button" (click)="closed.emit()">
            Cancel
          </button>
          <button
            appButton
            variant="dark"
            type="submit"
            [disabled]="form.invalid || invalidAgainstParent()"
          >
            {{ project() ? 'Save changes' : parent() ? 'Create subproject' : 'Create project' }}
          </button>
        </footer>
      </form>
    </app-modal>
  `,
})
export class ProjectFormModalComponent implements OnInit {
  readonly project = input<Project | null>(null);
  /** Set when creating a subproject of this parent (subproject mode). */
  readonly parent = input<Project | null>(null);

  readonly saved = output<ProjectDraft>();
  readonly closed = output<void>();

  private readonly clock = inject(Clock);
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');

  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: ['', [Validators.required, nonBlank]],
    description: [''],
    startDate: ['', Validators.required],
    endDate: [''],
    measurement: [DEFAULT_MEASUREMENT as Measurement],
  });

  protected readonly measurementOptions = MEASUREMENTS;

  constructor() {
    afterNextRender(() => this.titleInput()?.nativeElement.focus());
  }

  ngOnInit(): void {
    const project = this.project();
    const parent = this.parent();
    const startDefault = parent ? clampToParentStart(parent, this.clock.today()) : this.clock.today();
    this.form.setValue({
      title: project?.title ?? '',
      description: project?.description ?? '',
      startDate: project?.startDate ?? startDefault,
      endDate: project?.endDate ?? '',
      measurement: project?.measurement ?? parent?.measurement ?? DEFAULT_MEASUREMENT,
    });
  }

  /** Subprojects must be timeboxed. */
  protected missingEnd(): boolean {
    return !!this.parent() && !this.form.getRawValue().endDate;
  }

  protected rangeInvalid(): boolean {
    const { startDate, endDate } = this.form.getRawValue();
    return !!startDate && !!endDate && endDate < startDate;
  }

  /** The subproject window must sit inside the parent's window. */
  protected outsideParent(): boolean {
    const parent = this.parent();
    if (!parent) {
      return false;
    }

    const { startDate, endDate } = this.form.getRawValue();
    if (!startDate || !endDate) {
      return false;
    }

    return startDate < parent.startDate || (!!parent.endDate && endDate > parent.endDate);
  }

  protected invalidAgainstParent(): boolean {
    return this.missingEnd() || this.rangeInvalid() || this.outsideParent();
  }

  protected submit(): void {
    if (this.form.invalid || this.invalidAgainstParent()) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    this.saved.emit({
      title: value.title,
      description: value.description,
      startDate: value.startDate,
      endDate: value.endDate || null,
      parentId: this.parent()?.id ?? this.project()?.parentId ?? null,
      measurement: value.measurement,
    });
  }
}

/** Never proposes a start date earlier than the parent's own start. */
function clampToParentStart(parent: Project, today: string): string {
  return today < parent.startDate ? parent.startDate : today;
}
