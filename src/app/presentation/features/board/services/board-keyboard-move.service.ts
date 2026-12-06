import { Injectable, inject, signal } from '@angular/core';
import { BoardStore } from '../../../../application/board.store';
import { Task } from '../../../../domain/entities/task.model';

/**
 * Keyboard alternative to pointer drag & drop for moving cards between
 * columns (Alt/⌘ + ←/→ on a focused card).
 *
 * Pure policy, no DOM: it resolves the neighbour column, keeps the task's
 * relative position inside the target column (clamped to its length) and
 * delegates to `BoardStore.moveTask`, the same entry point the pointer
 * flow uses. Every attempt updates an announcement string that the board
 * page renders inside an `aria-live="polite"` region.
 */
@Injectable()
export class BoardKeyboardMoveService {
  private readonly store = inject(BoardStore);

  private readonly announcementState = signal('');

  /** Text mirrored into the board page's live region. */
  readonly announcement = this.announcementState.asReadonly();

  /**
   * Moves `task` one column to the left (-1) or right (+1).
   * Returns whether the store accepted the move.
   */
  move(task: Task, direction: -1 | 1): boolean {
    const columns = this.store.columns();
    const sourceIndex = columns.findIndex((column) => column.id === task.status);
    const targetIndex = sourceIndex + direction;
    const title = task.title.trim() || 'Untitled task';

    if (sourceIndex === -1 || targetIndex < 0 || targetIndex >= columns.length) {
      this.announcementState.set(
        `"${title}" is already in the ${direction === -1 ? 'first' : 'last'} column.`,
      );
      return false;
    }

    const source = columns[sourceIndex];
    const target = columns[targetIndex];
    const currentIndex = source.tasks.findIndex((candidate) => candidate.id === task.id);
    // Keep the relative position, clamped to the target column's length.
    const index = Math.max(
      0,
      Math.min(currentIndex < 0 ? target.tasks.length : currentIndex, target.tasks.length),
    );

    if (!this.store.moveTask(task.id, target.id, index)) {
      this.announcementState.set(`Could not move "${title}".`);
      return false;
    }

    this.announcementState.set(
      `"${title}" moved to ${target.label}, position ${index + 1} of ${target.tasks.length + 1}.`,
    );
    return true;
  }
}
