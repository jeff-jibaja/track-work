import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  output,
  resource,
  signal,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AiSettingsStore } from '../../../../../application/ai-settings.store';
import {
  AI_PROVIDER_DEFINITIONS,
  AiProvider,
  AiProviderConfig,
  providerDefinition,
} from '../../../../../domain/entities/ai-settings.model';
import { ButtonComponent } from '../../../../shared/ui/button/button';
import { ModalComponent } from '../../../../shared/ui/modal/modal';
import { OllamaModelsService } from '../../../../../infrastructure/ai/ollama-models.service';
import {
  OpenCodeModel,
  OpenCodeModelsService,
} from '../../../../../infrastructure/ai/opencode-models.service';

/** One entry of the model picker: the raw id (saved) and its display label. */
interface CatalogEntry {
  readonly id: string;
  readonly label: string;
}

/** Configuration of the model used to suggest subtasks. */
@Component({
  selector: 'app-ai-settings-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, ButtonComponent, ModalComponent],
  styleUrl: './ai-settings-modal.css',
  template: `
    <app-modal title="AI model" (closed)="closed.emit()">
      <form class="ai-form" [formGroup]="form" (ngSubmit)="save()">
        <div class="ai-form__providers" role="tablist" aria-label="AI provider">
          @for (provider of providers; track provider.id) {
            <button
              type="button"
              role="tab"
              class="ai-form__provider"
              [class.ai-form__provider--active]="provider.id === active()"
              [attr.aria-selected]="provider.id === active()"
              (click)="selectProvider(provider.id)"
            >
              {{ provider.label }}
            </button>
          }
        </div>

        <p class="ai-form__description">{{ definition().description }}</p>

        <div class="field">
          <div class="field__head">
            <label class="field__label" for="ai-model">Model</label>
            @if (supportsModelCatalog()) {
              <button
                type="button"
                class="ai-form__model-refresh"
                [disabled]="modelCatalogLoading()"
                (click)="refreshModelCatalog()"
              >
                {{ modelCatalogLoading() ? 'Loading…' : 'Refresh list' }}
              </button>
            }
          </div>
          @if (supportsModelCatalog() && catalogModels().length > 0 && !manualModelEntry()) {
            <select
              id="ai-model"
              class="field__input"
              formControlName="model"
              aria-describedby="ai-model-status"
            >
              @if (modelNotListed()) {
                <option [value]="form.controls.model.value">
                  {{ form.controls.model.value }} (not listed)
                </option>
              }
              @for (entry of catalogModels(); track entry.id) {
                <option [value]="entry.id">{{ entry.label }}</option>
              }
            </select>
          } @else {
            <input
              id="ai-model"
              class="field__input"
              formControlName="model"
              type="text"
              autocomplete="off"
              spellcheck="false"
              [attr.list]="
                supportsModelCatalog() && catalogModels().length > 0 ? 'ai-model-list' : null
              "
              [attr.aria-describedby]="supportsModelCatalog() ? 'ai-model-status' : null"
              [placeholder]="supportsModelCatalog() ? 'Choose or enter a model ID' : 'Model ID'"
            />
          }
          @if (supportsModelCatalog()) {
            @if (catalogModels().length > 0) {
              <datalist id="ai-model-list">
                @for (entry of catalogModels(); track entry.id) {
                  <option [value]="entry.id">{{ entry.label }}</option>
                }
              </datalist>
              <button type="button" class="ai-form__model-mode" (click)="toggleManualModelEntry()">
                {{ manualModelEntry() ? 'Choose a listed model' : 'Enter a model ID manually' }}
              </button>
            }

            <div id="ai-model-status" class="ai-form__model-status" aria-live="polite">
              @if (modelCatalogLoading()) {
                <span>Loading {{ catalogDescription() }}…</span>
              } @else if (hasModelCatalogError()) {
                <span class="ai-form__model-status--error" role="alert">
                  {{ modelCatalogErrorMessage() }}
                </span>
              } @else if (!form.controls.baseUrl.value.trim()) {
                Enter the {{ active() === 'ollama' ? 'Ollama' : 'OpenCode' }} base URL and refresh
                the list.
              } @else if (modelNotListed()) {
                <span class="ai-form__model-status--warning">
                  This model is not in the {{ catalogDescription() }} list. Choose one above or
                  enter another ID.
                </span>
              } @else if (catalogModels().length > 0) {
                {{ catalogModels().length }} {{ catalogAvailabilityLabel() }}
                {{ catalogModels().length === 1 ? 'model' : 'models' }}. Choose from the list or
                enter an ID.
              } @else {
                {{ emptyCatalogMessage() }}
              }
            </div>
          }
        </div>

        <label class="field">
          <span class="field__label">Base URL</span>
          <input
            class="field__input"
            formControlName="baseUrl"
            type="url"
            autocomplete="off"
            spellcheck="false"
          />
        </label>

        <label class="field">
          <span class="field__label">
            API key
            @if (!definition().requiresKey) {
              <span class="field__hint">optional</span>
            }
          </span>
          <input
            class="field__input"
            formControlName="apiKey"
            type="password"
            autocomplete="off"
            [placeholder]="
              definition().requiresKey
                ? hasSavedKey()
                  ? 'Key saved — leave blank to keep it'
                  : 'Required for this provider'
                : 'Not needed for Ollama'
            "
          />
        </label>

        <p class="ai-form__hint">{{ providerHint() }}</p>
        <p class="ai-form__security">
          In the desktop app the key is kept by the main process in the local database and is never
          loaded back into this window; the browser build stores it in localStorage. In both cases
          it is sent only to the endpoint above. Use a scoped key.
        </p>

        <footer class="ai-form__actions">
          <button appButton variant="ghost" type="button" (click)="closed.emit()">Cancel</button>
          <button appButton variant="dark" type="submit" [disabled]="!canSave()">Save model</button>
        </footer>
      </form>
    </app-modal>
  `,
})
export class AiSettingsModalComponent implements OnInit {
  readonly closed = output<void>();

  private readonly settings = inject(AiSettingsStore);
  private readonly ollamaCatalog = inject(OllamaModelsService);
  private readonly openCodeCatalog = inject(OpenCodeModelsService);

  protected readonly providers = AI_PROVIDER_DEFINITIONS;
  protected readonly active = signal<AiProvider>(this.settings.provider());
  protected readonly definition = computed(() => providerDefinition(this.active()));
  protected readonly hasSavedKey = computed(() => {
    const config = this.settings.settings().providers[this.active()];
    return config.hasApiKey === true || config.apiKey.trim().length > 0;
  });
  protected readonly manualModelEntry = signal(false);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    model: [''],
    baseUrl: [''],
    apiKey: [''],
  });

  private readonly drafts: Partial<Record<AiProvider, AiProviderConfig>> = {};
  private readonly ollamaBaseUrl = signal<string | null>(null);
  private readonly ollamaRefreshRevision = signal(0);
  protected readonly ollamaModels = resource({
    params: () => {
      const baseUrl = this.ollamaBaseUrl();
      return baseUrl ? { baseUrl, revision: this.ollamaRefreshRevision() } : undefined;
    },
    defaultValue: [] as readonly string[],
    loader: ({ params, abortSignal }) => this.ollamaCatalog.list(params.baseUrl, abortSignal),
  });
  private readonly openCodeBaseUrl = signal<string | null>(null);
  private readonly openCodeApiKey = signal<string | null>(null);
  private readonly openCodeRefreshRevision = signal(0);
  protected readonly openCodeModels = resource({
    params: () => {
      const baseUrl = this.openCodeBaseUrl();
      return baseUrl
        ? { baseUrl, apiKey: this.openCodeApiKey() ?? '', revision: this.openCodeRefreshRevision() }
        : undefined;
    },
    defaultValue: [] as readonly OpenCodeModel[],
    loader: ({ params, abortSignal }) =>
      this.openCodeCatalog.list(params.baseUrl, params.apiKey, abortSignal),
  });

  ngOnInit(): void {
    this.load(this.active());
    if (this.supportsModelCatalog()) {
      this.refreshModelCatalog();
    }
  }

  protected selectProvider(provider: AiProvider): void {
    this.drafts[this.active()] = this.form.getRawValue();
    this.active.set(provider);
    this.manualModelEntry.set(false);
    this.load(provider);
    if (provider === 'ollama') {
      this.clearOpenCodeCatalog();
      this.refreshModelCatalog();
    } else if (provider === 'opencode') {
      this.ollamaBaseUrl.set(null);
      this.refreshModelCatalog();
    } else {
      this.ollamaBaseUrl.set(null);
      this.clearOpenCodeCatalog();
    }
  }

  protected refreshModelCatalog(): void {
    if (this.active() === 'ollama') {
      this.ollamaBaseUrl.set(this.form.controls.baseUrl.value.trim() || null);
      this.ollamaRefreshRevision.update((revision) => revision + 1);
    } else if (this.active() === 'opencode') {
      this.openCodeBaseUrl.set(this.form.controls.baseUrl.value.trim() || null);
      this.openCodeApiKey.set(this.form.controls.apiKey.value.trim() || null);
      this.openCodeRefreshRevision.update((revision) => revision + 1);
    }
  }

  protected supportsModelCatalog(): boolean {
    return this.active() === 'ollama' || this.active() === 'opencode';
  }

  protected toggleManualModelEntry(): void {
    this.manualModelEntry.update((manual) => !manual);
  }

  protected catalogModels(): readonly CatalogEntry[] {
    if (this.active() === 'ollama') {
      return this.ollamaModels.value().map((id) => ({ id, label: id }));
    }
    if (this.active() === 'opencode') {
      return this.openCodeModels
        .value()
        .map((model) => ({ id: model.id, label: model.free ? `${model.id} (Free)` : model.id }));
    }
    return [];
  }

  protected modelCatalogLoading(): boolean {
    return this.active() === 'ollama'
      ? this.ollamaModels.isLoading()
      : this.active() === 'opencode'
        ? this.openCodeModels.isLoading()
        : false;
  }

  protected hasModelCatalogError(): boolean {
    return this.active() === 'ollama'
      ? this.ollamaModels.error() !== undefined
      : this.active() === 'opencode'
        ? this.openCodeModels.error() !== undefined
        : false;
  }

  protected modelCatalogErrorMessage(): string {
    const error =
      this.active() === 'ollama' ? this.ollamaModels.error() : this.openCodeModels.error();
    if (error instanceof Error) {
      return error.message;
    }
    return this.active() === 'ollama'
      ? 'Could not load installed models. Check that Ollama is running and the URL/CORS settings are correct.'
      : 'Could not load available models. Check the OpenCode base URL and your connection.';
  }

  protected modelNotListed(): boolean {
    const models = this.catalogModels();
    const model = this.form.controls.model.value.trim();
    return (
      this.supportsModelCatalog() &&
      (this.active() === 'ollama'
        ? this.ollamaModels.status() === 'resolved'
        : this.openCodeModels.status() === 'resolved') &&
      models.length > 0 &&
      !!model &&
      !models.some((entry) => entry.id === model)
    );
  }

  protected catalogDescription(): string {
    return this.active() === 'ollama' ? 'installed Ollama models' : 'available OpenCode models';
  }

  protected catalogAvailabilityLabel(): string {
    return this.active() === 'ollama' ? 'installed' : 'available';
  }

  protected emptyCatalogMessage(): string {
    return this.active() === 'ollama'
      ? 'No installed models found. Pull a model or enter its tag manually.'
      : 'No available models found. Check your OpenCode account and model access.';
  }

  private clearOpenCodeCatalog(): void {
    this.openCodeBaseUrl.set(null);
    this.openCodeApiKey.set(null);
  }

  protected providerHint(): string {
    switch (this.active()) {
      case 'ollama':
        return 'Run `ollama serve`, then choose an installed model or enter its tag. If needed, allow this origin with OLLAMA_ORIGINS.';
      case 'opencode':
        return 'OpenCode Zen exposes an OpenAI-compatible API. Models marked "(Free)" work without a key, but a Zen key is still required to save this provider.';
      case 'openai':
        return 'Uses the Chat Completions API. Example model: gpt-4.1-mini.';
      case 'anthropic':
        return 'Uses the Messages API with direct browser access enabled. Example model: claude-sonnet-4-5.';
    }
  }

  protected canSave(): boolean {
    const value = this.form.getRawValue();
    const needsKey = this.definition().requiresKey;
    return (
      value.baseUrl.trim().length > 0 &&
      value.model.trim().length > 0 &&
      (!needsKey || value.apiKey.trim().length > 0 || this.hasSavedKey())
    );
  }

  protected save(): void {
    if (!this.canSave()) {
      return;
    }

    const value = this.form.getRawValue();
    const existing = this.settings.settings().providers[this.active()];
    const typedKey = value.apiKey.trim();
    // Blank key + saved key = keep the saved one (desktop main merges it too).
    const apiKey = typedKey || existing.apiKey;
    this.settings.update(this.active(), {
      baseUrl: value.baseUrl,
      model: value.model,
      apiKey,
      hasApiKey: existing.hasApiKey === true || apiKey.trim().length > 0,
    });
    this.closed.emit();
  }

  private load(provider: AiProvider): void {
    const config = this.drafts[provider] ?? this.settings.settings().providers[provider];
    this.form.setValue({
      model: config.model,
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
    });
  }
}
