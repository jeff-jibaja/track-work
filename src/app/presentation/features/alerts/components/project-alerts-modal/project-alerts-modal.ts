import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  OnInit,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AlertsStore } from '../../../../../application/alerts.store';
import {
  ALERT_REMIND_DAYS,
  ALERT_STATE_LABELS,
  ALERT_STATE_ORDER,
  alertDeadlineLabel,
  AlertState,
  DEFAULT_REMIND_DAYS_BEFORE,
  ProjectAlert,
  remindDaysLabel,
} from '../../../../../domain/entities/project-alert.model';
import { Project } from '../../../../../domain/entities/project.model';
import { nonBlank } from '../../../../shared/forms/non-blank.validator';
import { DateLabelPipe } from '../../../../shared/pipes/date-label.pipe';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { EmptyStateComponent } from '../../../../shared/ui/empty-state/empty-state';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { ModalComponent } from '../../../../shared/ui/modal/modal';

/** One state block of the list: "Overdue", "Due soon", … */
interface AlertGroup {
  readonly state: AlertState;
  readonly label: string;
  readonly alerts: readonly ProjectAlert[];
}

/**
 * Alerts of a project: the list grouped by derived state on top, the
 * create/edit form below it. The form doubles as the edit surface, so there is
 * one place where dates and the warning window are written.
 */
@Component({
  selector: 'app-project-alerts-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ModalComponent, ButtonComponent, IconComponent, DateLabelPipe, EmptyStateComponent],
  styleUrl: './project-alerts-modal.css',
  template: `
    <app-modal [title]="'Alerts · ' + project().title" [wide]="true" (closed)="closed.emit()">
      <div class="alerts">
        <p class="alerts__intro">
          Deadlines for this project. While an alert is inside its warning window we
          notify you at 09:00, 15:00 and 17:00, every day until it ends.
        </p>

        @if (!alerts().length) {
          <app-empty-state label="No alerts yet. Add one below to track this project's deadlines." />
        } @else {
          @for (group of groups(); track group.state) {
            <section class="alerts__group" [attr.data-state]="group.state">
              <h3 class="alerts__group-title">
                {{ group.label }}
                <span class="alerts__group-count">{{ group.alerts.length }}</span>
              </h3>

              <ul class="alerts__list">
                @for (alert of group.alerts; track alert.id) {
                  <li
                    class="alerts__item"
                    [attr.data-state]="group.state"
                    [class.alerts__item--focused]="alert.id === focusedAlertId()"
                  >
                    <div class="alerts__item-main">
                      <p class="alerts__item-title">{{ alert.title }}</p>
                      <p class="alerts__item-meta">
                        <app-icon name="calendar" [size]="12" />
                        <span>{{ alert.startDate | dateLabel }}</span>
                        <span class="alerts__dash" aria-hidden="true">–</span>
                        <span>{{ alert.endDate | dateLabel }}</span>
                        <span class="alerts__dash" aria-hidden="true">·</span>
                        <span>{{ deadline(alert) }}</span>
                      </p>
                      @if (alert.note) {
                        <p class="alerts__item-note">{{ alert.note }}</p>
                      }
                      <p class="alerts__flags">
                        <span class="alerts__flag">Warns {{ remindLabel(alert.remindDaysBefore) }}</span>
                        @if (alert.muted) {
                          <span class="alerts__flag alerts__flag--muted">Muted</span>
                        }
                        @if (alert.snoozedUntil) {
                          <span class="alerts__flag alerts__flag--snoozed">
                            Snoozed until {{ alert.snoozedUntil | dateLabel }}
                          </span>
                        }
                      </p>
                    </div>

                    <div class="alerts__item-actions">
                      <button
                        appButton
                        variant="ghost"
                        size="sm"
                        type="button"
                        (click)="startEdit(alert)"
                      >
                        <app-icon name="edit" [size]="12" />
                        Edit
                      </button>
                      <button
                        appButton
                        variant="ghost"
                        size="sm"
                        type="button"
                        (click)="snooze(alert)"
                      >
                        Remind me tomorrow
                      </button>
                      <button
                        appButton
                        variant="ghost"
                        size="sm"
                        type="button"
                        (click)="toggleMute(alert)"
                      >
                        {{ alert.muted ? 'Unmute' : 'Mute' }}
                      </button>
                      <button
                        appButton
                        variant="ghost"
                        size="sm"
                        type="button"
                        (click)="remove(alert)"
                      >
                        <app-icon name="trash" [size]="12" />
                        Delete
                      </button>
                    </div>
                  </li>
                }
              </ul>
            </section>
          }
        }

        <form class="alerts__form" [formGroup]="form" (ngSubmit)="submit()">
          <h3 class="alerts__group-title">
            {{ editingId() ? 'Edit alert' : 'New alert' }}
          </h3>

          <div class="alerts__form-row">
            <label class="field">
              <span class="field__label">Alert</span>
              <input
                #titleInput
                class="field__input"
                formControlName="title"
                type="text"
                placeholder="Review the contract"
                autocomplete="off"
              />
              @if (form.controls.title.invalid && form.controls.title.touched) {
                <span class="field__error">A title is required.</span>
              }
            </label>

            <label class="field">
              <span class="field__label">Warn me</span>
              <select class="field__input" formControlName="remindDaysBefore">
                @for (option of remindOptions; track option) {
                  <option [value]="option">{{ remindLabel(option) }}</option>
                }
              </select>
            </label>
          </div>

          <div class="alerts__form-row">
            <label class="field">
              <span class="field__label">Starts</span>
              <input class="field__input" formControlName="startDate" type="date" />
            </label>

            <label class="field">
              <span class="field__label">Ends</span>
              <input class="field__input" formControlName="endDate" type="date" />
            </label>
          </div>

          <label class="field">
            <span class="field__label">
              Details
              <span class="field__hint">optional</span>
            </span>
            <textarea class="field__input" rows="2" formControlName="note"></textarea>
          </label>

          @if (rangeInvalid()) {
            <p class="alerts__error" role="alert">
              The end date must be on or after the start date.
            </p>
          }

          <footer class="alerts__form-actions">
            @if (editingId()) {
              <button appButton variant="ghost" type="button" (click)="cancelEdit()">
                Cancel
              </button>
            }
            <button
              appButton
              variant="dark"
              type="submit"
              [disabled]="form.invalid || rangeInvalid()"
            >
              {{ editingId() ? 'Save changes' : 'Add alert' }}
            </button>
          </footer>
        </form>
      </div>
    </app-modal>
  `,
})
export class ProjectAlertsModalComponent implements OnInit {
  readonly project = input.required<Project>();
  /** Alert opened from a notification click; highlighted in the list. */
  readonly focusedAlertId = input<string | null>(null);

  readonly closed = output<void>();

  private readonly store = inject(AlertsStore);
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');

  protected readonly editingId = signal<string | null>(null);
  protected readonly remindOptions = ALERT_REMIND_DAYS;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: ['', [Validators.required, nonBlank]],
    startDate: ['', Validators.required],
    endDate: ['', Validators.required],
    remindDaysBefore: [DEFAULT_REMIND_DAYS_BEFORE],
    note: [''],
  });

  constructor() {
    afterNextRender(() => this.titleInput()?.nativeElement.focus());
  }

  ngOnInit(): void {
    const today = this.store.today();
    this.form.patchValue({ startDate: today, endDate: today });
  }

  protected readonly alerts = computed(() => this.store.alertsOf(this.project().id));

  /** Non-empty state blocks, most urgent first. */
  protected readonly groups = computed<readonly AlertGroup[]>(() => {
    const alerts = this.alerts();
    const states = [...new Set(alerts.map((alert) => this.store.stateOf(alert)))].sort(
      (first, second) => ALERT_STATE_ORDER[first] - ALERT_STATE_ORDER[second],
    );

    return states.map((state) => ({
      state,
      label: ALERT_STATE_LABELS[state],
      alerts: alerts.filter((alert) => this.store.stateOf(alert) === state),
    }));
  });

  protected deadline(alert: ProjectAlert): string {
    return alertDeadlineLabel(alert, this.store.today());
  }

  protected remindLabel(days: number): string {
    return remindDaysLabel(days);
  }

  protected rangeInvalid(): boolean {
    const { startDate, endDate } = this.form.getRawValue();
    return !!startDate && !!endDate && endDate < startDate;
  }

  protected startEdit(alert: ProjectAlert): void {
    this.editingId.set(alert.id);
    this.form.setValue({
      title: alert.title,
      startDate: alert.startDate,
      endDate: alert.endDate,
      remindDaysBefore: alert.remindDaysBefore,
      note: alert.note,
    });
    this.titleInput()?.nativeElement.focus();
  }

  protected cancelEdit(): void {
    this.editingId.set(null);
    this.resetForm();
  }

  protected submit(): void {
    if (this.form.invalid || this.rangeInvalid()) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    const draft = {
      title: value.title,
      note: value.note,
      startDate: value.startDate,
      endDate: value.endDate,
      // A `<select>` hands back strings; the model normalises them anyway.
      remindDaysBefore: Number(value.remindDaysBefore),
    };

    const editing = this.editingId();
    if (editing) {
      this.store.update(editing, draft);
    } else {
      this.store.create(this.project().id, draft);
    }

    this.cancelEdit();
  }

  protected snooze(alert: ProjectAlert): void {
    this.store.snooze(alert.id);
  }

  protected toggleMute(alert: ProjectAlert): void {
    this.store.setMuted(alert.id, !alert.muted);
  }

  protected remove(alert: ProjectAlert): void {
    if (this.editingId() === alert.id) {
      this.cancelEdit();
    }
    this.store.remove(alert.id);
  }

  private resetForm(): void {
    const today = this.store.today();
    this.form.reset({
      title: '',
      startDate: today,
      endDate: today,
      remindDaysBefore: DEFAULT_REMIND_DAYS_BEFORE,
      note: '',
    });
  }
}
