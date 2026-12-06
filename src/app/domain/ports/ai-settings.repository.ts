import { AiProviderConfig, AiSettings } from '../entities/ai-settings.model';

/** Persistence port for the AI model configuration. */
export abstract class AiSettingsRepository {
  abstract load(): AiSettings | null;
  abstract save(settings: AiSettings): void;
}

export type { AiProviderConfig };
