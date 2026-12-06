import { booleanAttribute, ChangeDetectionStrategy, Component, input } from '@angular/core';

export type ButtonVariant = 'dark' | 'ghost';
export type ButtonSize = 'md' | 'sm';

/**
 * Reusable pill button. Applies to a native `<button>` so semantics, focus and
 * keyboard behaviour stay native.
 *
 * ```html
 * <button appButton variant="dark" size="sm">Save</button>
 * ```
 */
@Component({
  selector: 'button[appButton]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<ng-content />',
  styleUrl: './button.css',
  host: {
    '[class.ui-button--dark]': "variant() === 'dark'",
    '[class.ui-button--ghost]': "variant() === 'ghost'",
    '[class.ui-button--sm]': "size() === 'sm'",
    '[class.ui-button--block]': 'block()',
    '[attr.type]': 'type()',
  },
})
export class ButtonComponent {
  readonly variant = input<ButtonVariant>('dark');
  readonly size = input<ButtonSize>('md');
  readonly block = input(false, { transform: booleanAttribute });
  readonly type = input<'button' | 'submit' | 'reset'>('button');
}
