import { AbstractControl, ValidationErrors } from '@angular/forms';

/** Rejects values made only of whitespace. */
export function nonBlank(control: AbstractControl): ValidationErrors | null {
  const value = control.value;
  return typeof value === 'string' && value.trim().length > 0 ? null : { required: true };
}
