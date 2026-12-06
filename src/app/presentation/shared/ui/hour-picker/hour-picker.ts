import {
  ChangeDetectionStrategy,
  Component,
  forwardRef,
  input,
  signal,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import {
  DEFAULT_TASK_HOURS,
  HOURS_STEP,
  MAX_HOURS,
  MIN_HOURS,
  normalizeHours,
} from '../../../../domain/entities/estimate.model';

/**
 * HU-021: reusable hours estimator, wired as a form control. A free numeric
 * field in 0.5 h steps, clamped to [0.5, 500]; replaces the point picker in
 * hours projects.
 */
@Component({
  selector: 'app-hour-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './hour-picker.css',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => HourPickerComponent),
      multi: true,
    },
  ],
  template: `
    <input
      class="hour-picker"
      type="number"
      [attr.aria-label]="label()"
      [value]="value()"
      [disabled]="disabled()"
      [step]="step"
      [min]="min"
      [max]="max"
      (input)="onInput($event)"
      (blur)="onTouched()"
    />
    <span class="hour-picker__unit" aria-hidden="true">h</span>
  `,
})
export class HourPickerComponent implements ControlValueAccessor {
  readonly label = input('Hours');

  protected readonly step = HOURS_STEP;
  protected readonly min = MIN_HOURS;
  protected readonly max = MAX_HOURS;

  protected readonly value = signal<number>(DEFAULT_TASK_HOURS);
  protected readonly disabled = signal(false);

  private onChange: (value: number) => void = () => {};
  protected onTouched: () => void = () => {};

  writeValue(value: number | null): void {
    if (typeof value === 'number' && Number.isFinite(value)) {
      this.value.set(value);
    }
  }

  registerOnChange(fn: (value: number) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }

  protected onInput(event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    const hours = normalizeHours(Number(raw), this.value());
    this.value.set(hours);
    this.onChange(hours);
  }
}
