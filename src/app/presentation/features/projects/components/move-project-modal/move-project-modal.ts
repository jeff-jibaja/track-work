import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { Project } from '../../../../../domain/entities/project.model';
import { validateReparent } from '../../../../../domain/entities/project-tree.model';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { ModalComponent } from '../../../../shared/ui/modal/modal';

interface MoveDestination {
  readonly key: string;
  readonly parentId: string | null;
  readonly title: string;
  readonly hint: string;
}

/**
 * Keyboard and touch alternative to dragging a project in the sidebar. Lists
 * only destinations that pass the same structural validation as the drag
 * gesture: root independent, or a project whose date window contains it.
 */
@Component({
  selector: 'app-move-project-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, ModalComponent],
  styleUrl: './move-project-modal.css',
  template: `
    <app-modal [title]="'Move ' + project().title" (closed)="closed.emit()">
      <form class="move" (submit)="submit($event)">
        <p class="move__copy">
          Choose where “{{ project().title }}” should live. Subprojects must fit inside their
          parent's dates.
        </p>

        @if (destinations().length) {
          <div class="move__options" role="radiogroup" aria-label="Destination">
            @for (destination of destinations(); track destination.key) {
              <label class="move__option">
                <input
                  type="radio"
                  name="move-project-destination"
                  [value]="destination.key"
                  [checked]="selectedKey() === destination.key"
                  (change)="selectedKey.set(destination.key)"
                />
                <span class="move__option-body">
                  <span class="move__option-title">{{ destination.title }}</span>
                  <span class="move__option-hint">{{ destination.hint }}</span>
                </span>
              </label>
            }
          </div>
        } @else {
          <p class="move__empty" role="status">
            No destination is available. A subproject needs an end date inside its parent's
            window, and a project cannot move inside its own subprojects.
          </p>
        }

        <footer class="move__actions">
          <button appButton variant="ghost" type="button" (click)="closed.emit()">Cancel</button>
          <button appButton variant="dark" type="submit" [disabled]="selectedKey() === null">
            Move project
          </button>
        </footer>
      </form>
    </app-modal>
  `,
})
export class MoveProjectModalComponent {
  readonly project = input.required<Project>();
  readonly projects = input.required<readonly Project[]>();

  readonly moveRequested = output<string | null>();
  readonly closed = output<void>();

  protected readonly selectedKey = signal<string | null>(null);

  protected readonly destinations = computed<readonly MoveDestination[]>(() => {
    const all = this.projects();
    const project = this.project();
    const byId = new Map(all.map((candidate) => [candidate.id, candidate]));
    const list: MoveDestination[] = [];

    if (validateReparent(all, project.id, null).ok) {
      list.push({
        key: 'root',
        parentId: null,
        title: 'Independent project',
        hint: 'Top level, with no parent',
      });
    }

    for (const candidate of all) {
      if (candidate.id === project.id || !validateReparent(all, project.id, candidate.id).ok) {
        continue;
      }
      const currentParent = candidate.parentId ? byId.get(candidate.parentId) : null;
      list.push({
        key: `project:${candidate.id}`,
        parentId: candidate.id,
        title: candidate.title,
        hint: currentParent ? `Subproject of ${currentParent.title}` : 'Top-level project',
      });
    }

    return list;
  });

  protected submit(event: Event): void {
    event.preventDefault();
    const key = this.selectedKey();
    const destination = this.destinations().find((candidate) => candidate.key === key);
    if (destination) {
      this.moveRequested.emit(destination.parentId);
    }
  }
}
