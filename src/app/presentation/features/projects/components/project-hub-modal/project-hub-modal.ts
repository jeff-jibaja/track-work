import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { ActivityStore } from '../../../../../application/activity.store';
import { NotesStore } from '../../../../../application/notes.store';
import { ProjectsStore } from '../../../../../application/projects.store';
import { Project } from '../../../../../domain/entities/project.model';
import { isFileNote, ProjectNote } from '../../../../../domain/entities/project-note.model';
import { subtreeIds } from '../../../../../domain/entities/project-tree.model';
import { ModalComponent } from '../../../../shared/ui/modal/modal';
import { ActivityTimelineComponent } from '../activity-timeline/activity-timeline';
import { NoteCardComponent } from '../note-card/note-card';
import { NoteComposerComponent } from '../note-composer/note-composer';

/** A note in the consolidated view, annotated with the project it belongs to. */
interface ScopedNote {
  readonly note: ProjectNote;
  readonly originTitle: string;
  /** Whether the note belongs to the open project (and can be deleted). */
  readonly own: boolean;
}

type HubTab = 'notes' | 'activity';

export interface ProjectHubNavigation {
  readonly scope: 'context' | 'subtree';
  readonly filter: 'all' | 'files';
  readonly requestId: number;
}

/**
 * Project workspace: notes (files, secrets, text) plus the change timeline.
 * The default note view includes ancestors; sidebar navigation can instead
 * scope Notes to a project and its descendants.
 */
@Component({
  selector: 'app-project-hub-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalComponent, NoteComposerComponent, NoteCardComponent, ActivityTimelineComponent],
  styleUrl: './project-hub-modal.css',
  template: `
    <app-modal [title]="project().title" [wide]="true" (closed)="closed.emit()">
      <div class="hub">
        <p class="hub__subtitle">{{ subtitle() }}</p>

        <div class="hub__tabs" role="tablist" aria-label="Project details">
          <button
            type="button"
            role="tab"
            id="hub-tab-notes"
            class="hub__tab"
            [class.hub__tab--active]="tab() === 'notes'"
            [attr.aria-selected]="tab() === 'notes'"
            aria-controls="hub-panel-notes"
            (click)="tab.set('notes')"
          >
            Notes
            <span class="hub__count">{{ scopedNotes().length }}</span>
          </button>
          <button
            type="button"
            role="tab"
            id="hub-tab-activity"
            class="hub__tab"
            [class.hub__tab--active]="tab() === 'activity'"
            [attr.aria-selected]="tab() === 'activity'"
            aria-controls="hub-panel-activity"
            (click)="tab.set('activity')"
          >
            Activity
            <span class="hub__count">{{ activity().length }}</span>
          </button>
        </div>

        @if (tab() === 'notes') {
          <div
            class="hub__panel"
            id="hub-panel-notes"
            role="tabpanel"
            aria-labelledby="hub-tab-notes"
          >
            <div class="hub__filters" role="group" aria-label="Filter project notes">
              <button
                type="button"
                class="hub__filter"
                [class.hub__filter--active]="notesFilter() === 'all'"
                [attr.aria-pressed]="notesFilter() === 'all'"
                (click)="notesFilter.set('all')"
              >
                All notes
              </button>
              <button
                type="button"
                class="hub__filter"
                [class.hub__filter--active]="notesFilter() === 'files'"
                [attr.aria-pressed]="notesFilter() === 'files'"
                (click)="notesFilter.set('files')"
              >
                Files
              </button>
            </div>

            @if (editingNote(); as note) {
              <app-note-composer
                [projectId]="project().id"
                [noteToEdit]="note"
                [originTitle]="editingOriginTitle()"
                (updated)="finishEditing()"
                (cancelled)="cancelEditing()"
              />
            } @else if (notesFilter() === 'all') {
              <app-note-composer [projectId]="project().id" />
            } @else {
              <button type="button" class="hub__add-note" (click)="notesFilter.set('all')">
                Show all notes to add a note
              </button>
            }

            <ul class="hub__notes">
              @for (entry of scopedNotes(); track entry.note.id) {
                <li>
                  <app-note-card
                    [note]="entry.note"
                    [originTitle]="entry.own ? null : entry.originTitle"
                    [deletable]="entry.own"
                    (editRequested)="editNote($event)"
                    (deleteRequested)="removeNote($event)"
                  />
                </li>
              } @empty {
                <li class="hub__empty">
                  {{
                    notesFilter() === 'files'
                      ? 'No image or document notes with attachments in this scope.'
                      : 'No notes yet. Add a brief, a secret, an image or a document.'
                  }}
                </li>
              }
            </ul>
          </div>
        } @else {
          <div
            class="hub__panel"
            id="hub-panel-activity"
            role="tabpanel"
            aria-labelledby="hub-tab-activity"
          >
            <app-activity-timeline [entries]="activity()" />
          </div>
        }
      </div>
    </app-modal>
  `,
})
export class ProjectHubModalComponent {
  readonly project = input.required<Project>();
  readonly navigation = input.required<ProjectHubNavigation>();

  readonly closed = output<void>();

  private readonly notesStore = inject(NotesStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly projectsStore = inject(ProjectsStore);

  protected readonly tab = linkedSignal({
    source: () => this.navigation(),
    computation: (): HubTab => 'notes',
  });
  protected readonly notesScope = computed(() => this.navigation().scope);
  protected readonly notesFilter = linkedSignal({
    source: () => this.navigation(),
    computation: (navigation) => navigation.filter,
  });
  private readonly editingNoteId = linkedSignal({
    source: () => this.navigation(),
    computation: (): string | null => null,
  });

  protected readonly subtitle = computed(() => {
    const scope = this.notesScope();
    const filter = this.notesFilter();
    if (this.tab() === 'activity') {
      return 'Activity from this project and its subprojects.';
    }
    const location =
      scope === 'subtree' ? 'this project and its subprojects' : 'this project and its ancestors';
    const content = filter === 'files' ? 'Image and document notes with attachments' : 'Notes';
    return `${content} from ${location}.`;
  });

  protected readonly editingNote = computed(() => {
    const id = this.editingNoteId();
    return id ? (this.notesStore.notes().find((note) => note.id === id) ?? null) : null;
  });

  protected readonly editingOriginTitle = computed(() => {
    const note = this.editingNote();
    if (!note || note.projectId === this.project().id) {
      return null;
    }
    return (
      this.projectsStore.projects().find((project) => project.id === note.projectId)?.title ?? null
    );
  });

  /** Notes in the chosen project scope, newest first, with their origin. */
  protected readonly scopedNotes = computed<readonly ScopedNote[]>(() => {
    const project = this.project();
    const projects = this.projectsStore.projects();
    const scope =
      this.notesScope() === 'subtree'
        ? subtreeIds(projects, project.id)
        : [
            project.id,
            ...this.projectsStore.ancestorsOf(project.id).map((ancestor) => ancestor.id),
          ];
    const titles = new Map(projects.map((candidate) => [candidate.id, candidate.title]));

    return this.notesStore
      .notesForScope(scope)
      .filter(
        (note) =>
          this.notesFilter() === 'all' || (isFileNote(note.kind) && note.attachment !== null),
      )
      .map((note) => ({
        note,
        originTitle: titles.get(note.projectId) ?? '',
        own: note.projectId === project.id,
      }));
  });

  /** Consolidated timeline: this node plus all its descendants. */
  protected readonly activity = computed(() =>
    this.activityStore.entriesForProjects(
      subtreeIds(this.projectsStore.projects(), this.project().id),
    ),
  );

  protected async removeNote(noteId: string): Promise<void> {
    await this.notesStore.delete(noteId);
  }

  protected editNote(noteId: string): void {
    this.editingNoteId.set(noteId);
  }

  protected finishEditing(): void {
    this.editingNoteId.set(null);
  }

  protected cancelEditing(): void {
    this.editingNoteId.set(null);
  }
}
