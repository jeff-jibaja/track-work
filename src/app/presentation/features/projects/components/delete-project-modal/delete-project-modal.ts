import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DeleteProjectPlan } from '../../../../../application/use-cases/delete-project.use-case';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { ModalComponent } from '../../../../shared/ui/modal/modal';

/**
 * Confirmation for deleting a project (HU-009). States the cascade and shows
 * the aggregate impact of the subtree before the user confirms; containers
 * make the scope explicit ("… and N subprojects").
 */
@Component({
  selector: 'app-delete-project-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, ModalComponent],
  styleUrl: './delete-project-modal.css',
  template: `
    <app-modal [title]="title()" (closed)="cancelled.emit()">
      <div class="delete-impact">
        <p class="delete-impact__copy">{{ lead() }}</p>

        <p class="delete-impact__counts" aria-label="Impact of the deletion">
          @if (plan().impact.subprojects > 0) {
            <span class="delete-impact__count">
              {{ plan().impact.subprojects }}
              {{ plan().impact.subprojects === 1 ? 'subproject' : 'subprojects' }}
            </span>
          }
          <span class="delete-impact__count">
            {{ plan().impact.tasks }} {{ plan().impact.tasks === 1 ? 'task' : 'tasks' }}
          </span>
          <span class="delete-impact__count">
            {{ plan().impact.subtasks }}
            {{ plan().impact.subtasks === 1 ? 'subtask' : 'subtasks' }}
          </span>
          <span class="delete-impact__count">
            {{ plan().impact.notes }} {{ plan().impact.notes === 1 ? 'note' : 'notes' }}
          </span>
        </p>

        <p class="delete-impact__warning">
          Binary attachments and the project history are removed too. This cannot be
          undone.
        </p>

        <footer class="delete-impact__actions">
          <button appButton variant="ghost" type="button" (click)="cancelled.emit()">
            Cancel
          </button>
          <button appButton variant="dark" type="button" (click)="confirmed.emit()">
            {{ plan().impact.subprojects > 0 ? 'Delete subtree' : 'Delete project' }}
          </button>
        </footer>
      </div>
    </app-modal>
  `,
})
export class DeleteProjectModalComponent {
  readonly plan = input.required<DeleteProjectPlan>();

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();

  /** Containers make the subtree scope explicit in the dialog title. */
  protected readonly title = computed(() => {
    const impact = this.plan().impact;
    return impact.subprojects > 0
      ? `Delete “${this.plan().title}” and ${impact.subprojects} ${
          impact.subprojects === 1 ? 'subproject' : 'subprojects'
        }?`
      : `Delete “${this.plan().title}”?`;
  });

  protected readonly lead = computed(() =>
    this.plan().impact.subprojects > 0
      ? `Everything under “${this.plan().title}” will be deleted: its subprojects, and every task, subtask and note inside them.`
      : `“${this.plan().title}” will be deleted with every task, subtask and note inside it.`,
  );
}
