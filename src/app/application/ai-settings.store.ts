import { computed, inject, Injectable, signal } from '@angular/core';
import {
  AiProvider,
  AiProviderConfig,
  AiSettings,
  DEFAULT_AI_SETTINGS,
  isAiProviderConfigured,
} from '../domain/entities/ai-settings.model';
import { AiSettingsRepository } from '../domain/ports/ai-settings.repository';

/** Holds the active model configuration and persists every change locally. */
@Injectable({ providedIn: 'root' })
export class AiSettingsStore {
  private readonly repository = inject(AiSettingsRepository);

  private readonly state = signal<AiSettings>(DEFAULT_AI_SETTINGS);

  readonly settings = this.state.asReadonly();
  readonly provider = computed(() => this.state().active);
  readonly config = computed(() => this.state().providers[this.state().active]);
  readonly configured = computed(() =>
    isAiProviderConfigured(this.state().active, this.config()),
  );

  hydrate(): void {
    this.state.set(this.repository.load() ?? DEFAULT_AI_SETTINGS);
  }

  select(provider: AiProvider): void {
    this.commit({ ...this.state(), active: provider });
  }

  update(provider: AiProvider, config: AiProviderConfig): void {
    this.commit({
      active: provider,
      providers: { ...this.state().providers, [provider]: config },
    });
  }

  private commit(settings: AiSettings): void {
    this.state.set(settings);
    this.repository.save(settings);
  }
}
