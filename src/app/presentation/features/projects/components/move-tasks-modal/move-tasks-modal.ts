import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { Project } from '../../../../../domain/entities/project.model';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { ModalComponent } from '../../../../shared/ui/modal/modal';

/**
 * Asks where to move the tasks of a project that is about to become a
 * container (it just gained its first subproject). The user picks a
 * destination or cancels, which rolls the subproject creation back.
 */
@Component({
  selector: 'app-move-tasks-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, ModalComponent],
  styleUrl: './move-tasks-modal.css',
  template: `
    <app-modal
      [title]="'Move ' + taskCount() + ' ' + (taskCount() === 1 ? 'task' : 'tasks')"
      (closed)="cancelRequested.emit()"
    >
      <div class="move">
        <p class="move__copy">
          @if (mode() === 'reparent') {
            Moving “{{ created().title }}” inside “{{ source().title }}” makes
            “{{ source().title }}” a container, so it cannot hold tasks directly. Choose where to
            move its {{ taskCount() === 1 ? 'task' : taskCount() + ' tasks' }}.
          } @else {
            “{{ source().title }}” now has a subproject, so it becomes a container and
            cannot hold tasks directly. Choose where to move its
            {{ taskCount() === 1 ? 'task' : taskCount() + ' tasks' }}.
          }
        </p>

        @if (destinations().length) {
          <div class="move__options" role="radiogroup" aria-label="Destination project">
            @for (destination of destinations(); track destination.id) {
              <label class="move__option">
                <input
                  type="radio"
                  name="move-destination"
                  [value]="destination.id"
                  [checked]="destinationId() === destination.id"
                  (change)="choose(destination.id)"
                />
                <span>{{ destination.title }}</span>
                @if (destination.id === created().id) {
                  <span class="move__tag">
                    {{ mode() === 'reparent' ? 'moved subproject' : 'new subproject' }}
                  </span>
                }
              </label>
            }
          </div>
        } @else {
          <p class="move__empty" role="status">
            No leaf project is available to receive these tasks. Create a project or subproject
            first, then try again.
          </p>
        }

        <footer class="move__actions">
          <button appButton variant="ghost" type="button" (click)="cancelRequested.emit()">
            {{ mode() === 'reparent' ? 'Cancel' : 'Cancel creation' }}
          </button>
          <button
            appButton
            variant="dark"
            type="button"
            [disabled]="!destinations().length"
            (click)="confirm()"
          >
            Move {{ taskCount() === 1 ? 'task' : 'tasks' }}
          </button>
        </footer>
      </div>
    </app-modal>
  `,
})
export class MoveTasksModalComponent {
  /** `reparent` means the subproject already existed and was dragged in. */
  readonly mode = input<'create' | 'reparent'>('create');
  /** Project that just became (or is about to become) a container. */
  readonly source = input.required<Project>();
  /** The freshly created or moved-in subproject. */
  readonly created = input.required<Project>();
  /** Candidate destinations (leaf projects), new subproject first. */
  readonly destinations = input.required<readonly Project[]>();
  readonly taskCount = input.required<number>();

  readonly moveRequested = output<string>();
  readonly cancelRequested = output<void>();

  /** Null means "the first destination" (the new subproject). */
  protected readonly destinationId = signal<string | null>(null);

  protected choose(destinationId: string): void {
    this.destinationId.set(destinationId);
  }

  protected confirm(): void {
    const id =
      this.destinationId() ?? this.destinations()[0]?.id;
    if (id) {
      this.moveRequested.emit(id);
    }
  }
}
