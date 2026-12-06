import { booleanAttribute, ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconComponent, IconName } from '../icon/icon';

/**
 * Reusable round icon button for compact actions.
 * `label` is mandatory and becomes the accessible name of the button.
 *
 * ```html
 * <button appIconButton icon="edit" label="Edit task" (click)="edit()"></button>
 * ```
 */
@Component({
  selector: 'button[appIconButton]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  template: '<app-icon [name]="icon()" [size]="iconSize()" />',
  styleUrl: './icon-button.css',
  host: {
    '[attr.aria-label]': 'label()',
    '[attr.title]': 'label()',
    '[attr.type]': 'type()',
    '[class.ui-icon-button--accent]': 'accent()',
  },
})
export class IconButtonComponent {
  readonly icon = input.required<IconName>();
  readonly label = input.required<string>();
  readonly iconSize = input(14);
  readonly accent = input(false, { transform: booleanAttribute });
  readonly type = input<'button' | 'submit' | 'reset'>('button');
}
