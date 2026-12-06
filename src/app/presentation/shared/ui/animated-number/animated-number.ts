import { ChangeDetectionStrategy, Component, effect, input, OnDestroy, signal } from '@angular/core';

const EASE_OUT_CUBIC = (progress: number) => 1 - Math.pow(1 - progress, 3);

/**
 * Counts up to a new value instead of swapping numbers abruptly.
 * Respects `prefers-reduced-motion`.
 */
@Component({
  selector: 'app-animated-number',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '{{ display() }}',
  host: { 'aria-hidden': 'true' },
})
export class AnimatedNumberComponent implements OnDestroy {
  readonly value = input.required<number>();
  readonly duration = input(620);

  protected readonly display = signal(0);

  private frameId: number | null = null;
  private shown = 0;

  constructor() {
    effect(() => this.animateTo(this.value()));
  }

  ngOnDestroy(): void {
    this.stop();
  }

  private animateTo(target: number): void {
    this.stop();

    if (this.shown === target || prefersReducedMotion()) {
      this.shown = target;
      this.display.set(target);
      return;
    }

    const from = this.shown;
    const duration = Math.max(1, this.duration());
    const startedAt = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const value = Math.round(from + (target - from) * EASE_OUT_CUBIC(progress));
      this.shown = value;
      this.display.set(value);

      if (progress < 1) {
        this.frameId = requestAnimationFrame(step);
      } else {
        this.shown = target;
        this.display.set(target);
        this.frameId = null;
      }
    };

    this.frameId = requestAnimationFrame(step);
  }

  private stop(): void {
    if (this.frameId !== null) {
      cancelAnimationFrame(this.frameId);
      this.frameId = null;
    }
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
