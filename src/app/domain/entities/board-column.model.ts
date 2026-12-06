import { TaskStatus } from './task.model';

/** A column of the board, as defined by the business. */
export interface BoardColumn {
  readonly id: TaskStatus;
  readonly label: string;
  /** Colour of the legend dot; a CSS colour or custom property reference. */
  readonly dot: string;
}

/** Column whose cards receive the accent treatment. */
export const ACCENT_STATUS: TaskStatus = 'progress';

export const BOARD_COLUMNS: readonly BoardColumn[] = [
  { id: 'todo', label: 'To do', dot: 'rgba(20, 40, 30, 0.22)' },
  { id: ACCENT_STATUS, label: 'In progress', dot: 'var(--accent)' },
  { id: 'done', label: 'Done', dot: 'var(--ink)' },
];
