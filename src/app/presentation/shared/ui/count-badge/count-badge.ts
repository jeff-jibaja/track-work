import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Small pill used to show how many items a column holds. */
@Component({
  selector: 'app-count-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '{{ value() }}',
  host: {
    class: 'count-badge',
    '[attr.aria-label]': 'label() ? label() + ": " + value() : null',
  },
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 26px;
      padding: 3px 10px;
      border: 1px solid var(--hair);
      border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--glass) 72%, transparent);
      color: var(--muted);
      font-size: 12px;
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      line-height: 1.4;
    }
  `,
})
export class CountBadgeComponent {
  readonly value = input.required<number>();
  readonly label = input('');
}
