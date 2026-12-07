import { computed, inject, Injectable, signal } from '@angular/core';
import { AiSettingsStore } from './ai-settings.store';
import { BoardStore } from './board.store';
import { NotesStore } from './notes.store';
import { ProjectsStore } from './projects.store';
import { Clock } from '../domain/ports/clock.port';
import { projectUnit } from '../domain/entities/project.model';
import {
  ChatMessage,
  MAX_CLARIFICATION_ROUNDS,
  TaskSuggestion,
} from '../domain/entities/project-task-suggestion.model';
import { ProjectTaskSuggestionContext } from '../domain/ports/project-task-suggestion.port';
import { SuggestProjectTasksUseCase } from './use-cases/suggest-project-tasks.use-case';
import { AI_REQUEST_TIMEOUT_MS } from '../infrastructure/ai/post-json';
import { extractAttachmentContext } from '../infrastructure/ai/extract-attachment-context';

/** Lifecycle of the HU-018 panel. */
export type ProjectAiSuggestionsStatus =
  | 'idle'
  | 'loading'
  | 'clarifying'
  | 'ready'
  | 'error';

const NO_QUESTIONS: readonly string[] = [];
const NO_HISTORY: readonly ChatMessage[] = [];
const NO_SUGGESTIONS: readonly TaskSuggestion[] = [];
const NO_UNSUPPORTED: readonly string[] = [];

const NOT_CONFIGURED_MESSAGE =
  'No model is configured yet. Add an Ollama, OpenCode, OpenAI or Anthropic model in AI settings.';

/**
 * Conversation state machine for AI suggested tasks (HU-018):
 * idle → loading → clarifying ⇄ (answers) → ready → created, with error
 * states that keep the conversation so the user can retry.
 */
@Injectable({ providedIn: 'root' })
export class ProjectAiSuggestionsStore {
  private readonly useCase = inject(SuggestProjectTasksUseCase);
  private readonly settings = inject(AiSettingsStore);
  private readonly projects = inject(ProjectsStore);
  private readonly board = inject(BoardStore);
  private readonly notes = inject(NotesStore);
  private readonly clock = inject(Clock);

  private readonly statusState = signal<ProjectAiSuggestionsStatus>('idle');
  private readonly errorState = signal<string | null>(null);
  private readonly questionsState = signal<readonly string[]>(NO_QUESTIONS);
  private readonly historyState = signal<readonly ChatMessage[]>(NO_HISTORY);
  private readonly suggestionsState = signal<readonly TaskSuggestion[]>(NO_SUGGESTIONS);
  private readonly selectedState = signal<readonly number[]>([]);
  private readonly unsupportedState = signal<readonly string[]>(NO_UNSUPPORTED);
  private readonly contextState = signal<ProjectTaskSuggestionContext | null>(null);

  readonly status = this.statusState.asReadonly();
  readonly error = this.errorState.asReadonly();
  readonly questions = this.questionsState.asReadonly();
  readonly history = this.historyState.asReadonly();
  readonly suggestions = this.suggestionsState.asReadonly();
  readonly selected = this.selectedState.asReadonly();
  readonly unsupported = this.unsupportedState.asReadonly();
  readonly configured = computed(() => this.settings.configured());

  /** HU-021: unit of the active project, for suggestion labels. */
  readonly unit = computed(() => {
    const project = this.projects.activeProject();
    return project ? projectUnit(project) : 'pts';
  });

  /** True while the user must decide about unusable attachments. */
  readonly awaitingAttachmentDecision = computed(
    () => this.statusState() === 'idle' && this.unsupportedState().length > 0,
  );

  /** Current clarification round (1-based), 0 before the first answer. */
  readonly clarificationRound = computed(
    () => this.historyState().filter((message) => message.role === 'assistant').length,
  );

  /** Gathers context (secrets excluded) and starts the first request. */
  async open(): Promise<void> {
    this.reset();

    if (!this.settings.configured()) {
      this.errorState.set(NOT_CONFIGURED_MESSAGE);
      this.statusState.set('error');
      return;
    }

    const project = this.projects.activeProject();
    if (!project) {
      return;
    }

    const ancestors = this.projects.ancestorsOf(project.id);
    const scopeIds = [project.id, ...ancestors.map((ancestor) => ancestor.id)];
    // HU-018: secret notes never reach the context, not even as placeholders.
    const scopeNotes = this.notes
      .notesForScope(scopeIds)
      .filter((note) => note.kind !== 'secret');

    const blobs = new Map<string, Blob | null>();
    for (const note of scopeNotes) {
      if (note.attachment) {
        blobs.set(note.id, await this.notes.readAttachment(note.id));
      }
    }

    const { contextText, unsupported } = await extractAttachmentContext(scopeNotes, blobs);

    this.contextState.set({
      project,
      ancestors,
      existingTasks: this.board.projectTasks(),
      notes: scopeNotes,
      contextText,
      today: this.clock.today(),
    });

    if (unsupported.length > 0) {
      this.unsupportedState.set(unsupported);
      return;
    }

    await this.generate();
  }

  /** Continues generation, leaving the flagged attachments out. */
  async continueWithoutUnsupported(): Promise<void> {
    this.unsupportedState.set(NO_UNSUPPORTED);
    await this.generate();
  }

  /** Cancels the attachment decision without generating anything. */
  cancelAttachmentDecision(): void {
    this.reset();
  }

  /** Sends a user answer for the current clarifying round. */
  async answer(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed || this.statusState() !== 'clarifying') {
      return;
    }

    this.historyState.set([
      ...this.historyState(),
      { role: 'user', content: trimmed },
    ]);
    this.questionsState.set(NO_QUESTIONS);
    await this.generate();
  }

  /** Retries the last request after an error; the conversation is preserved. */
  async retry(): Promise<void> {
    if (this.statusState() !== 'error' || !this.contextState()) {
      return;
    }
    await this.generate();
  }

  /** Starts over from scratch (fresh context, empty conversation). */
  async restart(): Promise<void> {
    await this.open();
  }

  protected toggleSelection(index: number): void {
    const selected = this.selectedState();
    this.selectedState.set(
      selected.includes(index)
        ? selected.filter((candidate) => candidate !== index)
        : [...selected, index],
    );
  }

  select(index: number): void {
    this.toggleSelection(index);
  }

  /**
   * Creates the selected tasks in the active project through the regular
   * BoardStore path (each one records its own `task.created` activity entry).
   */
  createSelected(): number {
    if (this.statusState() !== 'ready') {
      return 0;
    }

    const picked = new Set(this.selectedState());
    let created = 0;
    this.suggestionsState().forEach((suggestion, index) => {
      if (!picked.has(index)) {
        return;
      }
      const ok = this.board.addTask('todo', {
        title: suggestion.title,
        note: suggestion.note,
        points: suggestion.points,
      });
      if (ok) {
        created += 1;
      }
    });

    if (created > 0) {
      this.reset();
    }
    return created;
  }

  /** Clears every trace of the conversation. */
  reset(): void {
    this.statusState.set('idle');
    this.errorState.set(null);
    this.questionsState.set(NO_QUESTIONS);
    this.historyState.set(NO_HISTORY);
    this.suggestionsState.set(NO_SUGGESTIONS);
    this.selectedState.set([]);
    this.unsupportedState.set(NO_UNSUPPORTED);
    this.contextState.set(null);
  }

  private async generate(): Promise<void> {
    const context = this.contextState();
    if (!context) {
      return;
    }

    this.statusState.set('loading');
    this.errorState.set(null);
    this.selectedState.set([]);

    const request = this.useCase.execute(
      context,
      this.historyState(),
      this.settings.settings(),
    );

    try {
      const reply = await this.withTimeout(request, AI_REQUEST_TIMEOUT_MS);

      if (reply.kind === 'questions') {
        if (this.clarificationRound() >= MAX_CLARIFICATION_ROUNDS) {
          // The forced task instruction was ignored; let the user retry.
          this.errorState.set(
            'The model kept asking questions after the limit. Retry, or answer with more detail.',
          );
          this.statusState.set('error');
          return;
        }
        this.historyState.set([
          ...this.historyState(),
          { role: 'assistant', content: JSON.stringify({ questions: reply.questions }) },
        ]);
        this.questionsState.set(reply.questions);
        this.statusState.set('clarifying');
        return;
      }

      this.suggestionsState.set(reply.tasks);
      this.statusState.set('ready');
      if (reply.tasks.length === 0) {
        this.errorState.set(
          'The model did not propose new tasks. Retry, or add them by hand.',
        );
        this.statusState.set('error');
      }
    } catch (error) {
      // Conversation and answers are kept so the user can retry in place.
      this.errorState.set(
        error instanceof Error ? error.message : 'The model could not propose tasks.',
      );
      this.statusState.set('error');
    }
  }

  /**
   * Garantiza que la petición al modelo siempre se resuelva: si el proveedor
   * no responde (endpoint sin respuesta, modelo cargándose, tasa limitada…)
   * la promesa rechaza tras `ms` y el store pasa a `error` en vez de quedar
   * en `loading` para siempre.
   */
  private withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      const settle = (value: T) => {
        clearTimeout(timer);
        resolve(value);
      };
      const fail = (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      };
      promise.then(settle, fail);
      timer = setTimeout(
        () =>
          reject(
            new Error(
              `The model did not answer in ${Math.round(ms / 1000)} s. Verify the endpoint or open AI settings.`,
            ),
          ),
        ms,
      );
    });
  }
}
