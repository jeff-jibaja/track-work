import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { BoardColumnView } from '../../../../../application/board.store';
import { BoardProgress } from '../../../../../domain/entities/board-progress.model';
import { unitWord } from '../../../../shared/unit';
import { PointsPipe } from '../../../../shared/pipes/points.pipe';
import { AnimatedNumberComponent } from '../../../../shared/ui/animated-number/animated-number';
import { PanelDirective } from '../../../../shared/ui/panel/panel.directive';
import { SegmentedProgressComponent } from '../../../../shared/ui/segmented-progress/segmented-progress';

/** Daily summary: completion figure, segmented progress and per-column legend. */
@Component({
  selector: 'app-board-hero',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PanelDirective, AnimatedNumberComponent, SegmentedProgressComponent, PointsPipe],
  styleUrl: './board-hero.css',
  template: `
    <header class="hero" appPanel>
      <div class="hero__lead">
        <p class="eyebrow">Today · {{ date() }}</p>
        <div class="figure">
          <app-animated-number class="figure__number" [value]="progress().percent" />
          <span class="figure__symbol" aria-hidden="true">%</span>
        </div>
        <p class="figure__caption">
          <b>{{ progress().donePoints }}</b> of
          <span>{{ progress().totalPoints }}</span> {{ unitWord(unit()) }} complete
        </p>
        <p class="figure__subcaption">
          {{ progress().done }} of {{ progress().total }} tasks · weighted by effort
        </p>
      </div>

      <div class="hero__progress">
        <div class="progress__header">
          <span>Daily progress</span>
          <span class="progress__value">{{ progress().percent }}%</span>
        </div>

        <app-segmented-progress [percent]="progress().percent" label="Daily progress" />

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
      </div>
    </header>
  `,
})
export class BoardHeroComponent {
  readonly date = input.required<string>();
  readonly progress = input.required<BoardProgress>();
  readonly columns = input.required<readonly BoardColumnView[]>();
  /** HU-021: unit of the active project (`pts` / `h`). */
  readonly unit = input<'pts' | 'h'>('pts');

  protected readonly unitWord = unitWord;
}
