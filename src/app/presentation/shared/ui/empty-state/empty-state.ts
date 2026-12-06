import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Placeholder shown by empty collections and drop zones. */
@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '{{ label() }}',
  host: { class: 'empty-state' },
  styles: `
    :host {
      display: block;
      padding: 20px 12px;
      border: 1px dashed color-mix(in srgb, var(--tint) 14%, transparent);
      border-radius: var(--radius-md);
      text-align: center;
      font-size: 12.5px;
      font-weight: 300;
      color: var(--muted);
      transition: opacity 0.25s;
    }
  `,
})
export class EmptyStateComponent {
  readonly label = input('Nothing here yet');
}
