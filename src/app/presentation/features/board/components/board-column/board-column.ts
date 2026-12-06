import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { BoardColumnView } from '../../../../../application/board.store';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { CountBadgeComponent } from '../../../../shared/ui/count-badge/count-badge';
import { EmptyStateComponent } from '../../../../shared/ui/empty-state/empty-state';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { PanelDirective } from '../../../../shared/ui/panel/panel.directive';
import { PointsPipe } from '../../../../shared/pipes/points.pipe';

/**
 * Shell of a board column: header, drop zone, empty state and the "add" action.
 * Cards are projected by the board page, so the column stays free of task logic.
 */
@Component({
  selector: 'app-board-column',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PanelDirective,
    CountBadgeComponent,
    EmptyStateComponent,
    ButtonComponent,
    IconComponent,
    PointsPipe,
  ],
  styleUrl: './board-column.css',
  templateUrl: './board-column.html',
  host: { '[class.board-column--accent]': 'column().accent' },
})
export class BoardColumnComponent {
  readonly column = input.required<BoardColumnView>();
  readonly empty = input(true);
  /** Containers hold no tasks, so they show no "add task" affordance. */
  readonly canAdd = input(true);
  readonly emptyLabel = input('Drop tasks here');
  /** HU-021: unit of the active project (`pts` / `h`). */
  readonly unit = input<'pts' | 'h'>('pts');
  readonly addTask = output<void>();
}
