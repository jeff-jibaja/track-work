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

const STORAGE_KEY = 'track-work-ai-settings-v1';

@Injectable({ providedIn: 'root' })
export class LocalStorageAiSettingsRepository extends AiSettingsRepository {
  load(): AiSettings | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return null;
      }

      const parsed: unknown = JSON.parse(raw);
      if (!isRecord(parsed)) {
        return null;
      }

      const active: AiProvider = isAiProvider(parsed['active'])
        ? parsed['active']
        : DEFAULT_AI_SETTINGS.active;
      const stored = isRecord(parsed['providers']) ? parsed['providers'] : {};

      const providers = Object.fromEntries(
        AI_PROVIDERS.map((provider) => [
          provider,
          toConfig(stored[provider], DEFAULT_AI_SETTINGS.providers[provider]),
        ]),
      ) as Record<AiProvider, AiProviderConfig>;

      return { active, providers };
    } catch {
      return null;
    }
  }

  save(settings: AiSettings): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, ...settings }));
    } catch {
      // Settings fall back to the defaults if storage is unavailable.
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toConfig(value: unknown, fallback: AiProviderConfig): AiProviderConfig {
  if (!isRecord(value)) {
    return fallback;
  }

  return {
    baseUrl:
      typeof value['baseUrl'] === 'string' && value['baseUrl'].trim()
        ? value['baseUrl'].trim()
        : fallback.baseUrl,
    model:
      typeof value['model'] === 'string' && value['model'].trim()
        ? value['model'].trim()
        : fallback.model,
    apiKey: typeof value['apiKey'] === 'string' ? value['apiKey'] : '',
  };
}
