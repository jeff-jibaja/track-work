import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { BoardColumnView } from '../../../../../application/board.store';
import { BoardProgress } from '../../../../../domain/entities/board-progress.model';
import { unitWord } from '../../../../shared/unit';
import { PointsPipe } from '../../../../shared/pipes/points.pipe';
import { AnimatedNumberComponent } from '../../../../shared/ui/animated-number/animated-number';
import { SegmentedProgressComponent } from '../../../../shared/ui/segmented-progress/segmented-progress';

/**
 * Compact project progress for the unified overview panel: a moderate
 * completion figure, the segmented bar and the per-column legend. It no
 * longer owns a glass surface — the project header provides it.
 */
@Component({
  selector: 'app-board-hero',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AnimatedNumberComponent, SegmentedProgressComponent, PointsPipe],
  styleUrl: './board-hero.css',
  template: `
    <header class="hero">
      <div class="figure-row">
        <div class="figure">
          <app-animated-number class="figure__number" [value]="progress().percent" />
          <span class="figure__symbol" aria-hidden="true">%</span>
        </div>
        <div class="figure__text">
          <p class="figure__caption">
            <b>{{ progress().donePoints }}</b> of
            <span>{{ progress().totalPoints }}</span> {{ unitWord(unit()) }} complete
          </p>
          <p class="figure__subcaption">
            {{ progress().done }} of {{ progress().total }} tasks · weighted by effort
          </p>
          @if (donePendingCount() > 0) {
            <p class="figure__notice">{{ noticeText() }}</p>
          }
        </div>
      </div>

      <app-segmented-progress
        [percent]="progress().percent"
        label="Project progress"
      />

      <ul class="legend" aria-label="Tasks per column">
        @for (column of columns(); track column.id) {
          <li class="legend__item">
            <span class="legend__dot" [style.background]="column.dot" aria-hidden="true"></span>
            {{ column.label }}
            <b>{{ column.count }}</b>
            <span class="legend__points">{{ column.points | points:unit() }}</span>
          </li>
        }
      </ul>
    </header>
  `,
})
export class BoardHeroComponent {
  readonly progress = input.required<BoardProgress>();
  readonly columns = input.required<readonly BoardColumnView[]>();
  /** HU-021: unit of the active project (`pts` / `h`). */
  readonly unit = input<'pts' | 'h'>('pts');
  /**
   * Tasks in Done whose subtasks aren't all finished, so they haven't added
   * their full points to the total yet. `0` hides the notice below.
   */
  readonly donePendingCount = input<number>(0);

  protected readonly unitWord = unitWord;

  /** Explains the mismatch instead of leaving a silent zero in the figure. */
  protected readonly noticeText = computed(() => {
    const count = this.donePendingCount();
    return count === 1
      ? '1 task in Done still has subtasks pending and has not added to the total yet.'
      : `${count} tasks in Done still have subtasks pending and have not added to the total yet.`;
  });
}
