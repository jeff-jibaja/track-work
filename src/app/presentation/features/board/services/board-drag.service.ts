import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { BoardStore } from '../../../../application/board.store';
import { isTaskStatus, Task } from '../../../../domain/entities/task.model';
import { FlipService } from '../../../shared/animations/flip.service';

const DRAG_THRESHOLD = 5;
const DROP_ANIMATION_MS = 260;
const DRAG_EASING = 'cubic-bezier(.22,.61,.36,1)';

export interface DragGhost {
  readonly task: Task;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

interface DragState {
  readonly task: Task;
  readonly element: HTMLElement;
  readonly startX: number;
  readonly startY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly width: number;
  active: boolean;
}

/**
 * Pointer based drag & drop for the board.
 *
 * Keeps all pointer geometry and DOM measurement concerns out of the components:
 * the page only renders the ghost and forwards `pointerdown` events.
 * Reordering goes through the store, so the board stays a pure function of state.
 */
@Injectable()
export class BoardDragService {
  private readonly store = inject(BoardStore);
  private readonly flip = inject(FlipService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly ghostState = signal<DragGhost | null>(null);
  private readonly draggingIdState = signal<string | null>(null);

  private drag: DragState | null = null;

  readonly ghost = this.ghostState.asReadonly();
  readonly draggingId = this.draggingIdState.asReadonly();
  readonly isDragging = computed(() => this.draggingIdState() !== null);

  readonly ghostTransform = computed(() => {
    const ghost = this.ghostState();
    return ghost
      ? `translate3d(${ghost.x}px, ${ghost.y}px, 0) rotate(1.4deg) scale(1.03)`
      : 'none';
  });

  private readonly onPointerMove = (event: PointerEvent) => this.track(event);
  private readonly onPointerUp = () => this.finish();
  private readonly onPointerCancel = () => this.cancel();

  constructor() {
    this.destroyRef.onDestroy(() => this.releaseListeners());
  }

  start(event: PointerEvent, task: Task, element: HTMLElement): void {
    if (event.button !== 0 || this.drag) {
      return;
    }

    const rect = element.getBoundingClientRect();
    this.drag = {
      task,
      element,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      active: false,
    };

    event.preventDefault();
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
  }

  private track(event: PointerEvent): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }

    if (!drag.active) {
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (distance < DRAG_THRESHOLD) {
        return;
      }
      drag.active = true;
      this.draggingIdState.set(drag.task.id);
    }

    this.ghostState.set({
      task: drag.task,
      width: drag.width,
      x: event.clientX - drag.offsetX,
      y: event.clientY - drag.offsetY,
    });

    this.reorder(drag.task, event.clientX, event.clientY);
  }

  private reorder(task: Task, x: number, y: number): void {
    const zone = this.findDropZone(x, y);
    if (!zone) {
      return;
    }

    const status = zone.dataset['dropZone'];
    if (!isTaskStatus(status)) {
      return;
    }

    const cards = Array.from(zone.querySelectorAll<HTMLElement>('[data-task-id]')).filter(
      (element) => element.dataset['taskId'] !== task.id,
    );

    let index = cards.length;
    for (let position = 0; position < cards.length; position += 1) {
      const rect = cards[position].getBoundingClientRect();
      if (y < rect.top + rect.height / 2) {
        index = position;
        break;
      }
    }

    this.flip.capture();
    if (this.store.moveTask(task.id, status, index)) {
      this.flip.play();
    } else {
      this.flip.clear();
    }
  }

  private findDropZone(x: number, y: number): HTMLElement | null {
    const under = document.elementFromPoint(x, y);
    const zone = under instanceof Element ? under.closest<HTMLElement>('[data-drop-zone]') : null;
    if (zone) {
      return zone;
    }

    // Outside every column: pick the closest one horizontally, like the
    // original board did, so drops near the edges still land.
    let closest: HTMLElement | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;

    for (const candidate of document.querySelectorAll<HTMLElement>('[data-drop-zone]')) {
      const rect = candidate.getBoundingClientRect();
      const distance = Math.abs(x - (rect.left + rect.width / 2));
      if (distance < closestDistance) {
        closest = candidate;
        closestDistance = distance;
      }
    }

    return closest;
  }

  private finish(): void {
    const drag = this.drag;
    this.releaseListeners();

    if (!drag?.active) {
      return;
    }

    this.draggingIdState.set(null);
    this.landGhost(drag.task.id);
  }

  private cancel(): void {
    this.releaseListeners();
    this.draggingIdState.set(null);
    this.ghostState.set(null);
  }

  private releaseListeners(): void {
    this.drag = null;
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
  }

  /** Animates the floating card onto its final slot, then removes it. */
  private landGhost(taskId: string): void {
    const ghostElement = document.querySelector<HTMLElement>('[data-drag-ghost]');
    const target = this.findCard(taskId);

    if (!ghostElement || !target || prefersReducedMotion()) {
      this.ghostState.set(null);
      return;
    }

    const rect = target.getBoundingClientRect();
    const clear = () => this.ghostState.set(null);

    const animation = ghostElement.animate(
      [{ opacity: 1 }, { transform: `translate(${rect.left}px, ${rect.top}px)`, opacity: 0 }],
      { duration: DROP_ANIMATION_MS, easing: DRAG_EASING },
    );

    animation.onfinish = clear;
    window.setTimeout(clear, DROP_ANIMATION_MS + 80);

    target.animate([{ transform: 'scale(.985)' }, { transform: 'none' }], {
      duration: DROP_ANIMATION_MS,
      easing: DRAG_EASING,
    });
  }

  private findCard(taskId: string): HTMLElement | null {
    return (
      Array.from(document.querySelectorAll<HTMLElement>(`[data-task-id="${taskId}"]`)).find(
        (element) => !element.closest('[data-drag-ghost]'),
      ) ?? null
    );
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
