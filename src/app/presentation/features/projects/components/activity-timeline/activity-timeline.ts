import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ActivityEntry } from '../../../../../domain/entities/activity.model';
import { ActivityLabelPipe } from '../../../../shared/pipes/activity-label.pipe';
import { TimestampPipe } from '../../../../shared/pipes/timestamp.pipe';

/** Readable, append only history of a project. */
@Component({
  selector: 'app-activity-timeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActivityLabelPipe, TimestampPipe],
  styleUrl: './activity-timeline.css',
  template: `
    <ol class="timeline" aria-label="Project activity">
      @for (entry of entries(); track entry.id) {
        <li class="timeline__item">
          <span class="timeline__dot" [attr.data-type]="entry.type" aria-hidden="true"></span>

          <div class="timeline__content">
            <p class="timeline__headline">
              <span class="timeline__action">{{ entry.type | activityLabel }}</span>
              <span class="timeline__subject">{{ entry.subject }}</span>
            </p>
            <p class="timeline__time">{{ entry.at | timestamp }}</p>

            @if (entry.details.length) {
              <ul class="timeline__details">
                @for (detail of entry.details; track $index) {
                  <li class="timeline__detail">
                    <span class="timeline__label">{{ detail.label }}</span>
                    @if (detail.from) {
                      <span class="timeline__from">{{ detail.from }}</span>
                      <span class="timeline__arrow" aria-hidden="true">→</span>
                    }
                    <span class="timeline__to">{{ detail.to || 'None' }}</span>
                  </li>
                }
              </ul>
            }
          </div>
        </li>
      } @empty {
        <li class="timeline__empty">
          No activity yet. Every project, task, subtask and note change will appear here.
        </li>
      }
    </ol>
  `,
})
export class ActivityTimelineComponent {
  readonly entries = input.required<readonly ActivityEntry[]>();
}
