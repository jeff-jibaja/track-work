import {
  ChangeDetectionStrategy,
  Component,
  forwardRef,
  input,
  signal,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { POINT_OPTIONS } from '../../../../domain/entities/task.model';

/**
 * Reusable point selector, wired as a form control so it can be used with
 * `formControlName` inside any editor.
 */
@Component({
  selector: 'app-point-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './point-picker.css',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => PointPickerComponent),
      multi: true,
    },
  ],
  template: `
    <div class="point-picker" role="group" [attr.aria-label]="label()">
      @for (option of options(); track option) {
        <button
          type="button"
          class="point-picker__option"
          [class.point-picker__option--selected]="option === value()"
          [attr.aria-pressed]="option === value()"
          [attr.aria-label]="option + (option === 1 ? ' point' : ' points')"
          [disabled]="disabled()"
          (click)="select(option)"
        >
          {{ option }}
        </button>
      }
    </div>
  `,
})
export class PointPickerComponent implements ControlValueAccessor {
  readonly options = input<readonly number[]>(POINT_OPTIONS);
  readonly label = input('Points');

  protected readonly value = signal<number>(POINT_OPTIONS[0]);
  protected readonly disabled = signal(false);

  private onChange: (value: number) => void = () => {};
  private onTouched: () => void = () => {};

  writeValue(value: number | null): void {
    if (typeof value === 'number') {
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

  protected select(points: number): void {
    this.value.set(points);
    this.onChange(points);
    this.onTouched();
  }
}
