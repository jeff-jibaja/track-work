import { Injectable } from '@angular/core';
import {
  AI_PROVIDERS,
  AiProvider,
  AiProviderConfig,
  AiSettings,
  DEFAULT_AI_SETTINGS,
  isAiProvider,
} from '../../domain/entities/ai-settings.model';
import { AiSettingsRepository } from '../../domain/ports/ai-settings.repository';
import { desktopBridge } from './desktop-bridge';

/**
 * Desktop implementation of the AI settings port. Cached in memory so the
 * synchronous port holds; the app initializer warms it before hydration.
 */
@Injectable({ providedIn: 'root' })
export class IpcAiSettingsRepository extends AiSettingsRepository {
  private cache: AiSettings | null = null;

  /** Loads the persisted settings into memory; awaited before hydration. */
  async warmup(): Promise<void> {
    const bridge = desktopBridge();
    if (!bridge) {
      return;
    }

    const stored = await bridge.aiSettings.load();
    if (!stored) {
      this.cache = null;
      return;
    }

    const storedProviders = stored.providers ?? {};
    const providers = Object.fromEntries(
      AI_PROVIDERS.map((provider) => {
        const config = storedProviders[provider];
        const fallback: AiProviderConfig = DEFAULT_AI_SETTINGS.providers[provider];
        return [
          provider,
          {
            baseUrl: config?.baseUrl?.trim() || fallback.baseUrl,
            model: config?.model?.trim() || fallback.model,
            apiKey: config?.apiKey ?? '',
            hasApiKey: config?.hasApiKey === true || Boolean(config?.apiKey?.trim()),
          },
        ];
      }),
    ) as Record<AiProvider, AiProviderConfig>;

    this.cache = {
      active: isAiProvider(stored.active) ? stored.active : DEFAULT_AI_SETTINGS.active,
      providers,
    };
  }

  load(): AiSettings | null {
    return this.cache;
  }

  save(settings: AiSettings): void {
    this.cache = settings;
    const bridge = desktopBridge();
    if (bridge) {
      void bridge.aiSettings.save(settings).catch(() => undefined);
    }
  }
}
