import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { ProjectAiSuggestionsStore } from '../../../../../application/project-ai-suggestions.store';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { IconComponent } from '../../../../shared/ui/icon/icon';
import { ModalComponent } from '../../../../shared/ui/modal/modal';

/** One clarifying exchange shown in the conversation transcript. */
interface ConversationEntry {
  readonly questions: readonly string[];
  readonly answer: string | null;
}

/**
 * HU-018 review panel: clarifying conversation, unsupported-attachment
 * decision and per-task selection. Nothing reaches the board until the user
 * confirms the creation.
 */
@Component({
  selector: 'app-project-ai-suggestions-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonComponent, IconComponent, ModalComponent],
  styleUrl: './project-ai-suggestions-modal.css',
  template: `
    <app-modal title="Suggest tasks with AI" (closed)="cancel()">
      <div class="pai">
        <p class="pai__privacy">
          <app-icon name="lock" [size]="12" />
          Secret notes are never included in the context sent to the model.
        </p>

        @if (!ai.configured()) {
          <p class="pai__status" role="alert">
            No model is configured yet. Add an Ollama, OpenCode, OpenAI or Anthropic
            model to suggest tasks.
          </p>
          <footer class="pai__actions">
            <button appButton variant="ghost" size="sm" type="button" (click)="cancel()">
              Close
            </button>
            <button
              appButton
              variant="dark"
              size="sm"
              type="button"
              (click)="configureRequested.emit()"
            >
              <app-icon name="settings" [size]="11" />
              Open AI settings
            </button>
          </footer>
        } @else if (ai.awaitingAttachmentDecision()) {
          <p class="pai__status">
            These attachments cannot be read as text by the provider, so they would
            not be usable:
          </p>
          <ul class="pai__unsupported">
            @for (name of ai.unsupported(); track name) {
              <li><app-icon name="paperclip" [size]="11" /> {{ name }}</li>
            }
          </ul>
          <footer class="pai__actions">
            <button appButton variant="ghost" size="sm" type="button" (click)="cancel()">
              Cancel
            </button>
            <button
              appButton
              variant="dark"
              size="sm"
              type="button"
              (click)="ai.continueWithoutUnsupported()"
            >
              Continue without them
            </button>
          </footer>
        } @else if (ai.status() === 'loading') {
          <p class="pai__status">
            @if (ai.clarificationRound() > 0) {
              Updating the proposal with your answers…
            } @else {
              Asking the model for a first draft…
            }
          </p>
        } @else if (ai.status() === 'clarifying') {
          <div class="pai__conversation">
            @for (entry of transcript(); track $index) {
              @if (entry.answer) {
                <p class="pai__answer"><span>You</span>{{ entry.answer }}</p>
              }
              @for (question of entry.questions; track question) {
                <p class="pai__question">{{ question }}</p>
              }
            }
            @for (question of ai.questions(); track question) {
              <p class="pai__question">{{ question }}</p>
            }
          </div>
          <p class="pai__hint">
            Round {{ ai.clarificationRound() + 1 }} of 3 — after that the model
            proposes the tasks with its best judgement.
          </p>
          <textarea
            class="pai__input"
            rows="3"
            placeholder="Answer the questions, or add any extra detail…"
            [value]="answerDraft()"
            (input)="onAnswerInput($event)"
            (keydown.control.enter)="submitAnswer()"
          ></textarea>
          <footer class="pai__actions">
            <button appButton variant="ghost" size="sm" type="button" (click)="cancel()">
              Cancel
            </button>
            <button
              appButton
              variant="dark"
              size="sm"
              type="button"
              [disabled]="!answerDraft().trim()"
              (click)="submitAnswer()"
            >
              Send answer
            </button>
          </footer>
        } @else if (ai.status() === 'ready') {
          <ul class="pai__list">
            @for (suggestion of ai.suggestions(); track suggestion.title; let i = $index) {
              <li>
                <label class="pai__suggestion">
                  <input
                    type="checkbox"
                    class="pai__check"
                    [checked]="ai.selected().includes(i)"
                    (change)="ai.select(i)"
                  />
                  <span class="pai__body">
                    <span class="pai__title">{{ suggestion.title }}</span>
                    @if (suggestion.note) {
                      <span class="pai__note">{{ suggestion.note }}</span>
                    }
                    <span class="pai__meta">{{ suggestion.points }} {{ ai.unit() }} · To do</span>
                  </span>
                </label>
              </li>
            }
          </ul>
          <footer class="pai__actions">
            <button appButton variant="ghost" size="sm" type="button" (click)="cancel()">
              Cancel
            </button>
            <button
              appButton
              variant="dark"
              size="sm"
              type="button"
              [disabled]="ai.selected().length === 0"
              (click)="create()"
            >
              Create selected ({{ ai.selected().length }})
            </button>
          </footer>
        } @else if (ai.error(); as message) {
          <p class="pai__status pai__status--error" role="alert">{{ message }}</p>
          <footer class="pai__actions">
            <button appButton variant="ghost" size="sm" type="button" (click)="cancel()">
              Cancel
            </button>
            @if (ai.clarificationRound() > 0) {
              <button
                appButton
                variant="ghost"
                size="sm"
                type="button"
                (click)="ai.restart()"
              >
                Start over
              </button>
            }
            <button appButton variant="dark" size="sm" type="button" (click)="ai.retry()">
              Retry
            </button>
            <button
              appButton
              variant="ghost"
              size="sm"
              type="button"
              (click)="configureRequested.emit()"
            >
              <app-icon name="settings" [size]="11" />
              Open AI settings
            </button>
          </footer>
        }
      </div>
    </app-modal>
  `,
})
export class ProjectAiSuggestionsModalComponent {
  protected readonly ai = inject(ProjectAiSuggestionsStore);

  readonly closed = output<void>();
  readonly configureRequested = output<void>();

  protected readonly answerDraft = signal('');

  /** Clarifying exchanges rebuilt from the stored conversation history. */
  protected readonly transcript = computed<readonly ConversationEntry[]>(() => {
    const entries: ConversationEntry[] = [];
    let pending: ConversationEntry | null = null;

    for (const message of this.ai.history()) {
      if (message.role === 'assistant') {
        pending = { questions: readQuestions(message.content), answer: null };
        entries.push(pending);
      } else if (message.role === 'user' && pending) {
        entries[entries.length - 1] = { ...pending, answer: message.content };
        pending = null;
      }
    }

    return entries;
  });

  protected onAnswerInput(event: Event): void {
    this.answerDraft.set((event.target as HTMLTextAreaElement).value);
  }

  protected submitAnswer(): void {
    const answer = this.answerDraft();
    if (!answer.trim()) {
      return;
    }
    this.answerDraft.set('');
    void this.ai.answer(answer);
  }

  protected create(): void {
    if (this.ai.createSelected() > 0) {
      this.closed.emit();
    }
  }

  protected cancel(): void {
    this.ai.reset();
    this.closed.emit();
  }
}

function readQuestions(content: string): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(content);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      Array.isArray((parsed as Record<string, unknown>)['questions'])
    ) {
      return ((parsed as Record<string, unknown>)['questions'] as unknown[]).filter(
        (question): question is string => typeof question === 'string',
      );
    }
  } catch {
    // Malformed history entry; show nothing rather than raw JSON.
  }
  return [];
}
