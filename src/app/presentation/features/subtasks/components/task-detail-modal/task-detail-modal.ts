import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { AiSuggestionsStore } from '../../../../../application/ai-suggestions.store';
import { BoardStore } from '../../../../../application/board.store';
import { taskStatusLabel } from '../../../../../application/describe-changes';
import { NotesStore } from '../../../../../application/notes.store';
import { ProjectsStore } from '../../../../../application/projects.store';
import { SubtasksStore } from '../../../../../application/subtasks.store';
import { Project } from '../../../../../domain/entities/project.model';
import { renderMarkdown } from '../../../../shared/rich-text/markdown-renderer';
import { RichEditorComponent } from '../../../../shared/rich-text/rich-editor/rich-editor';
import { unitLabel } from '../../../../shared/unit';
import {
  Subtask,
  SubtaskCategory,
  SubtaskDraft,
  SubtaskSuggestion,
  SubtaskStatus,
} from '../../../../../domain/entities/subtask.model';
import { Task } from '../../../../../domain/entities/task.model';
import { Clock } from '../../../../../domain/ports/clock.port';
import { normalizeTaskResultBody } from '../../../../../domain/entities/task-result.model';
import { TaskResultsStore } from '../../../../../application/task-results.store';
import { PointsPipe } from '../../../../shared/pipes/points.pipe';
import { TimestampPipe } from '../../../../shared/pipes/timestamp.pipe';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { ModalComponent } from '../../../../shared/ui/modal/modal';
import { AiSettingsModalComponent } from '../../../ai/components/ai-settings-modal/ai-settings-modal';
import { AgentRunModalComponent } from '../../../agent/components/agent-run-modal/agent-run-modal';
import { AgentConfigModalComponent } from '../../../agent/components/agent-config-modal/agent-config-modal';
import { AgentRunStore } from '../../../../../application/agent-run.store';
import {
  SubtaskAttachmentRequest,
  SubtaskFileRequest,
  SubtaskItemComponent,
  SubtaskNoteLinkRequest,
  SubtaskNoteUnlinkRequest,
} from '../subtask-item/subtask-item';
import { SubtaskFormComponent } from '../subtask-form/subtask-form';
import { SubtaskSuggestionsComponent } from '../subtask-suggestions/subtask-suggestions';

/**
 * Task detail: the parent summary plus the full subtask workflow (manual and AI
 * assisted), attachments, project file references and priority ordering.
 */
@Component({
  selector: 'app-task-detail-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ModalComponent,
    ButtonComponent,
    IconComponent,
    PointsPipe,
    TimestampPipe,
    ReactiveFormsModule,
    RichEditorComponent,
    SubtaskFormComponent,
    SubtaskItemComponent,
    SubtaskSuggestionsComponent,
    AiSettingsModalComponent,
    AgentRunModalComponent,
    AgentConfigModalComponent,
  ],
  styleUrl: './task-detail-modal.css',
  template: `
    <app-modal [title]="task().title" [wide]="true" (closed)="closed.emit()">
      <div class="detail">
        <header class="detail__meta">
          <span class="detail__status">{{ statusLabel() }}</span>
          <span class="detail__points">{{ task().points | points:unit() }}</span>
        </header>

        <section class="detail__details" aria-label="Task details">
          <div class="detail__details-head">
            <h3 class="detail__details-title">Details</h3>
            @if (!editingDetails()) {
              <button
                appButton
                variant="ghost"
                size="sm"
                type="button"
                (click)="startDetailsEdit()"
              >
                <app-icon name="edit" [size]="11" />
                {{ task().note ? 'Edit details' : 'Add details' }}
              </button>
            }
          </div>

          @if (editingDetails()) {
            <form class="detail__details-form" [formGroup]="detailsForm" (ngSubmit)="saveDetails()">
              <app-rich-editor
                formControlName="note"
                label="Task details"
                [showPreview]="true"
                (filesPasted)="onDetailsPasted()"
              />
              @if (detailsHint()) {
                <p class="detail__details-hint" role="status">{{ detailsHint() }}</p>
              }
              <div class="detail__details-actions">
                <button
                  appButton
                  variant="ghost"
                  size="sm"
                  type="button"
                  (click)="cancelDetailsEdit()"
                >
                  Cancel
                </button>
                <button appButton variant="dark" size="sm" type="submit">Save details</button>
              </div>
            </form>
          } @else if (task().note) {
            <div class="detail__note markdown-body" [innerHTML]="noteHtml()"></div>
          } @else {
            <p class="detail__details-empty">
              No details yet. Describe the task in Markdown: headings, checklists, links or code.
            </p>
          }
        </section>

        <section class="detail__summary" aria-label="Subtask progress">
          <div class="detail__progress">
            <div class="detail__progress-head">
              <span>{{ summary().done }} of {{ summary().total }} subtasks</span>
              <span>{{ summary().donePoints }} / {{ summary().points }} {{ unit() }}</span>
              @if (summary().blocked > 0) {
                <span class="detail__blocked">{{ summary().blocked }} blocked</span>
              }
            </div>
            <div class="detail__bar" aria-hidden="true">
              <span [style.width.%]="progressPercent()"></span>
            </div>
          </div>

          <div class="detail__actions">
            <button
              appButton
              variant="ghost"
              size="sm"
              type="button"
              [disabled]="adding()"
              (click)="adding.set(true)"            >
              <app-icon name="plus" [size]="11" [weight]="2" />
              Add subtask
            </button>
            <button
              appButton
              variant="ghost"
              size="sm"
              type="button"
              (click)="openAgentRun(task(), null)"
            >
              <app-icon name="sparkles" [size]="11" />
              {{ agent.available() ? 'Run agent' : 'Run agent (desktop only)' }}
            </button>
            <button
              appButton
              variant="dark"
              size="sm"
              type="button"
              [disabled]="ai.loading() || !project()"
              (click)="askAi()"
            >
              <app-icon name="sparkles" [size]="11" />
              {{ ai.loading() ? 'Thinking…' : 'Suggest with AI' }}
            </button>
            <button
              appButton
              variant="ghost"
              size="sm"
              type="button"
              (click)="agentConfigOpen.set(true)"
            >
              <app-icon name="settings" [size]="11" />
              Agent settings
            </button>
          </div>
        </section>

        @if (!ai.configured()) {
          <p class="detail__ai-hint">
            Connect Ollama, OpenCode, ChatGPT or Anthropic to draft subtasks from the project
            and task context.
            <button type="button" class="detail__link" (click)="settingsOpen.set(true)">
              Configure a model
            </button>
          </p>
        }

        @if (adding()) {
          <app-subtask-form
            [unit]="unit()"
            (saved)="addSubtask($event)"
            (cancelled)="adding.set(false)"
          />
        }

        @if (ai.loading() || ai.suggestions().length || ai.error()) {
          <app-subtask-suggestions
            [suggestions]="ai.suggestions()"
            [loading]="ai.loading()"
            [error]="ai.error()"
            [configured]="ai.configured()"
            [unit]="unit()"
            (accepted)="acceptSuggestions($event)"
            (configureRequested)="settingsOpen.set(true)"
            (dismissed)="ai.clear()"
          />
        }

        <ol class="detail__list">
          @for (subtask of subtasks(); track subtask.id; let i = $index) {
            <li>
              <app-subtask-item
                [subtask]="subtask"
                [index]="i"
                [total]="subtasks().length"
                [editing]="editingId() === subtask.id"
                [projectNotes]="projectNotes()"
                [unit]="unit()"
                (statusChanged)="setStatus(subtask.id, $event)"
                (moveRequested)="move(subtask.id, $event)"
                (editRequested)="editingId.set(subtask.id)"
                (deleteRequested)="remove(subtask.id)"
                (saved)="update(subtask.id, $event)"
                (cancelled)="editingId.set(null)"
                (categoryChanged)="changeCategory(subtask.id, $event)"
                (attachFile)="attach($event)"
                (removeAttachment)="detach($event)"
                (linkNote)="link($event)"
                (unlinkNote)="unlink($event)"
                (runRequested)="openAgentRun(task(), subtask)"
              />
            </li>
          } @empty {
            <li class="detail__empty">
              No subtasks yet. Add the first one by hand, or let the model propose a draft.
            </li>
          }
        </ol>

        <section class="results" aria-label="Task results">
          <header class="results__head">
            <h3 class="results__title">Results</h3>
            <span class="results__count">
              {{ results().length }} {{ results().length === 1 ? 'entry' : 'entries' }}
            </span>
          </header>

          <div class="results__composer">
            <textarea
              class="results__input"
              rows="3"
              [attr.maxlength]="2000"
              aria-label="What was done on this task"
              placeholder="What was done? What did you touch? Leave the next step clear."
              [value]="resultDraft()"
              (input)="resultDraft.set($any($event.target).value)"
              (keydown.control.enter)="addResult($event)"
              (keydown.meta.enter)="addResult($event)"
            ></textarea>
            <div class="results__actions">
              <span class="results__hint">⌘/Ctrl + Enter to save</span>
              <button
                appButton
                variant="dark"
                size="sm"
                type="button"
                [disabled]="!canAddResult()"
                (click)="addResult()"
              >
                <app-icon name="plus" [size]="11" [weight]="2" />
                Add result
              </button>
            </div>
          </div>

          <ol class="results__list">
            @for (result of results(); track result.id) {
              <li class="results__item">
                <div class="results__item-head">
                  <time class="results__time" [attr.datetime]="result.createdAt">
                    {{ result.createdAt | timestamp }}
                  </time>
                  <button
                    type="button"
                    class="results__delete"
                    aria-label="Delete result"
                    (click)="removeResult(result.id)"
                  >
                    <app-icon name="trash" [size]="11" />
                  </button>
                </div>
                <p class="results__body">{{ result.body }}</p>
              </li>
            } @empty {
              <li class="results__empty">
                No results recorded yet. Log what you did so the task keeps its own history.
              </li>
            }
          </ol>
        </section>
      </div>
    </app-modal>

    @if (settingsOpen()) {
      <app-ai-settings-modal (closed)="settingsOpen.set(false)" />
    }

    @if (agentRunTarget() && project()) {
      <app-agent-run-modal
        [project]="project()"
        [task]="agentRunTarget()!.task"
        [subtask]="agentRunTarget()!.subtask"
        (detached)="closed.emit()"
        (closed)="agentRunTarget.set(null)"
      />
    }

    @if (agentConfigOpen()) {
      <app-agent-config-modal
        [project]="project()!"
        (closed)="agentConfigOpen.set(false)"
      />
    }
  `,
})
export class TaskDetailModalComponent {
  readonly task = input.required<Task>();
  readonly project = input<Project | null>(null);

  readonly closed = output<void>();

  private readonly subtasksStore = inject(SubtasksStore);
  private readonly taskResultsStore = inject(TaskResultsStore);
  private readonly notes = inject(NotesStore);
  private readonly projectsStore = inject(ProjectsStore);
  private readonly boardStore = inject(BoardStore);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly ai = inject(AiSuggestionsStore);
  protected readonly agent = inject(AgentRunStore);
  private readonly clock = inject(Clock);

  protected readonly adding = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly settingsOpen = signal(false);
  protected readonly agentConfigOpen = signal(false);

  /** Task details are Markdown; edited inline with the shared rich editor. */
  protected readonly editingDetails = signal(false);
  protected readonly detailsHint = signal<string | null>(null);
  protected readonly detailsForm = inject(FormBuilder).nonNullable.group({
    note: [''],
  });

  /** Rendered Markdown details, sanitized through the shared pipeline. */
  protected readonly noteHtml = computed<SafeHtml>(() =>
    // DOMPurify-sanitized inside renderMarkdown; bypassing Angular afterwards.
    this.sanitizer.bypassSecurityTrustHtml(renderMarkdown(this.task().note)),
  );

  /** Append-only results of the task, newest first. */
  protected readonly results = computed(() => this.taskResultsStore.forTask(this.task().id));
  protected readonly resultDraft = signal('');
  protected readonly canAddResult = computed(
    () => normalizeTaskResultBody(this.resultDraft()).length > 0,
  );

  /** Current agent run target: the task itself, or one subtask. */
  protected readonly agentRunTarget = signal<{
    task: Task;
    subtask: Subtask | null;
  } | null>(null);

  protected openAgentRun(task: Task, subtask: Subtask | null): void {
    this.agentRunTarget.set({ task, subtask });
  }

  /** HU-021: unit of the owning project (`pts` / `h`). */
  protected readonly unit = computed(() => unitLabel(this.project()));

  protected readonly subtasks = computed(() => this.subtasksStore.forTask(this.task().id));
  protected readonly summary = computed(() => this.subtasksStore.summary(this.task().id));

  /** File notes of the task's project and its ancestors, linkable from subtasks. */
  protected readonly projectNotes = computed(() => {
    const project = this.project();
    if (!project) {
      return [];
    }
    const scope = [
      project.id,
      ...this.projectsStore.ancestorsOf(project.id).map((ancestor) => ancestor.id),
    ];
    return this.notes.filesForScope(scope);
  });

  protected readonly progressPercent = computed(() => {
    const summary = this.summary();
    if (summary.points > 0) {
      return Math.round((summary.donePoints / summary.points) * 100);
    }
    return summary.total ? Math.round((summary.done / summary.total) * 100) : 0;
  });

  protected statusLabel(): string {
    return taskStatusLabel(this.task().status);
  }

  protected startDetailsEdit(): void {
    this.detailsForm.setValue({ note: this.task().note });
    this.detailsHint.set(null);
    this.editingDetails.set(true);
  }

  protected cancelDetailsEdit(): void {
    this.editingDetails.set(false);
    this.detailsHint.set(null);
  }

  /** Saves the Markdown details; title and estimate stay untouched. */
  protected saveDetails(): void {
    const saved = this.boardStore.updateTask(this.task().id, {
      title: this.task().title,
      note: this.detailsForm.controls.note.value,
      points: this.task().points,
    });
    if (saved) {
      this.editingDetails.set(false);
      this.detailsHint.set(null);
    }
  }

  /** Tasks have no attachment store: screenshots belong to a project note. */
  protected onDetailsPasted(): void {
    this.detailsHint.set('Screenshots cannot be attached to tasks — add them from a project note.');
  }

  protected askAi(): void {
    if (!this.ai.configured()) {
      this.settingsOpen.set(true);
      return;
    }

    const project = this.project();
    if (!project) {
      return;
    }

    void this.ai.suggest({
      project,
      task: this.task(),
      subtasks: this.subtasks(),
      today: this.clock.today(),
    });
  }

  protected acceptSuggestions(suggestions: readonly SubtaskSuggestion[]): void {
    for (const suggestion of suggestions) {
      this.subtasksStore.add(this.task().projectId, this.task().id, {
        title: suggestion.title,
        points: suggestion.points,
        category: suggestion.category,
        startDate: suggestion.startDate,
        endDate: suggestion.endDate,
      });
    }
    this.ai.clear();
  }

  protected addResult(event?: Event): void {
    event?.preventDefault();
    if (!this.canAddResult()) {
      return;
    }

    const added = this.taskResultsStore.add(this.task().projectId, this.task().id, {
      body: this.resultDraft(),
    });
    if (added) {
      this.resultDraft.set('');
    }
  }

  protected removeResult(resultId: string): void {
    this.taskResultsStore.remove(resultId);
  }

  protected addSubtask(draft: SubtaskDraft): void {
    if (this.subtasksStore.add(this.task().projectId, this.task().id, draft)) {
      this.adding.set(false);
    }
  }

  protected update(subtaskId: string, draft: SubtaskDraft): void {
    if (this.subtasksStore.update(subtaskId, draft)) {
      this.editingId.set(null);
    }
  }

  protected remove(subtaskId: string): void {
    if (this.subtasksStore.remove(subtaskId) && this.editingId() === subtaskId) {
      this.editingId.set(null);
    }
  }

  protected setStatus(subtaskId: string, status: SubtaskStatus): void {
    this.subtasksStore.setStatus(subtaskId, status);
  }

  protected move(subtaskId: string, index: number): void {
    this.subtasksStore.move(subtaskId, index);
  }

  protected changeCategory(subtaskId: string, category: SubtaskCategory): void {
    const subtask = this.subtasks().find((candidate) => candidate.id === subtaskId);
    if (!subtask) {
      return;
    }

    this.subtasksStore.update(subtaskId, {
      title: subtask.title,
      points: subtask.points,
      startDate: subtask.startDate,
      endDate: subtask.endDate,
      category,
    });
  }

  protected attach(request: SubtaskFileRequest): void {
    void this.subtasksStore.addAttachment(request.subtaskId, request.file);
  }

  protected detach(request: SubtaskAttachmentRequest): void {
    void this.subtasksStore.removeAttachment(request.subtaskId, request.attachmentId);
  }

  protected link(request: SubtaskNoteLinkRequest): void {
    this.subtasksStore.linkNote(request.subtaskId, request.noteId, request.noteTitle);
  }

  protected unlink(request: SubtaskNoteUnlinkRequest): void {
    this.subtasksStore.unlinkNote(request.subtaskId, request.noteId, request.noteTitle);
  }
}
