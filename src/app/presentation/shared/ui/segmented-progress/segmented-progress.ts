import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Segmented progress indicator. Each segment fills in sequence, which reads
 * faster than a single thin bar and matches the workspace visual language.
 */
@Component({
  selector: 'app-segmented-progress',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="segmented"
      role="progressbar"
      aria-valuemin="0"
      aria-valuemax="100"
      [attr.aria-valuenow]="clampedPercent()"
      [attr.aria-label]="label()"
    >
      @for (fill of fills(); track $index) {
        <span class="segmented__segment">
          <i class="segmented__fill" [style.width.%]="fill * 100"></i>
        </span>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    .segmented {
      display: flex;
      gap: 3px;
      height: 28px;
    }

    .segmented__segment {
      flex: 1;
      overflow: hidden;
      border-radius: 6px;
      background: color-mix(in srgb, var(--tint) 7%, transparent);
    }

    .segmented__fill {
      display: block;
      width: 0;
      height: 100%;
      border-radius: 6px;
      background: var(--accent);
      transition: width 0.62s var(--ease);
    }
  `,
})
export class SegmentedProgressComponent {
  readonly percent = input.required<number>();
  readonly segments = input(36);
  readonly label = input('Daily progress');

  protected readonly clampedPercent = computed(() =>
    Math.min(100, Math.max(0, Math.round(this.percent()))),
  );

  protected readonly fills = computed(() => {
    const count = Math.max(1, this.segments());
    const ratio = this.clampedPercent() / 100;
    return Array.from({ length: count }, (_, index) =>
      Math.min(1, Math.max(0, ratio * count - index)),
    );
  });
}
