import { afterNextRender, inject, Injectable, Injector } from '@angular/core';

const FLIP_SELECTOR = '[data-task-id]';
const FLIP_EASING = 'cubic-bezier(.22,.61,.36,1)';

/**
 * FLIP helper: capture the current positions, mutate state, then animate every
 * surviving element from its previous position to its new one.
 *
 * Used by the board so cards glide instead of jumping when a drag reorders them.
 */
@Injectable({ providedIn: 'root' })
export class FlipService {
  private readonly injector = inject(Injector);
  private snapshots = new Map<Element, DOMRect>();

  capture(selector = FLIP_SELECTOR): void {
    this.snapshots = new Map();
    for (const element of document.querySelectorAll(selector)) {
      if (element.closest('[data-drag-ghost]')) {
        continue;
      }
      this.snapshots.set(element, element.getBoundingClientRect());
    }
  }

  play(duration = 360): void {
    const snapshots = this.snapshots;
    this.snapshots = new Map();

    if (!snapshots.size || prefersReducedMotion()) {
      return;
    }

    afterNextRender(
      () => {
        for (const [element, first] of snapshots) {
          if (!element.isConnected) {
            continue;
          }

          const last = element.getBoundingClientRect();
          const deltaX = first.left - last.left;
          const deltaY = first.top - last.top;

          if (Math.abs(deltaX) < 0.5 && Math.abs(deltaY) < 0.5) {
            continue;
          }

          element.animate(
            [{ transform: `translate(${deltaX}px, ${deltaY}px)` }, { transform: 'none' }],
            { duration, easing: FLIP_EASING },
          );
        }
      },
      { injector: this.injector },
    );
  }

  clear(): void {
    this.snapshots = new Map();
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
