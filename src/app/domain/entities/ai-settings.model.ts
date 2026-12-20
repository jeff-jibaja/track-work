/**
 * Domain entity: configuration of the model used for subtask suggestions.
 *
 * Four presets are supported: a local Ollama install, the OpenCode gateway, and
 * the OpenAI (ChatGPT) and Anthropic APIs. Every field stays editable so the
 * user can point the app at a compatible proxy when needed.
 */

export const AI_PROVIDERS = ['ollama', 'opencode', 'openai', 'anthropic'] as const;

export type AiProvider = (typeof AI_PROVIDERS)[number];

export interface AiProviderConfig {
  readonly baseUrl: string;
  readonly model: string;
  readonly apiKey: string;
  /**
   * Desktop only: the main process holds a saved key that is never sent to
   * the renderer. Web builds keep the real key in `apiKey` instead.
   */
  readonly hasApiKey?: boolean;
}

export interface AiSettings {
  readonly active: AiProvider;
  readonly providers: Readonly<Record<AiProvider, AiProviderConfig>>;
}

export interface AiProviderDefinition {
  readonly id: AiProvider;
  readonly label: string;
  readonly description: string;
  readonly requiresKey: boolean;
}

export const AI_PROVIDER_DEFINITIONS: readonly AiProviderDefinition[] = [
  {
    id: 'ollama',
    label: 'Ollama',
    description: 'Models installed on your machine. Runs offline, no key needed.',
    requiresKey: false,
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    description: 'OpenCode Zen, an OpenAI-compatible gateway.',
    requiresKey: true,
  },
  {
    id: 'openai',
    label: 'ChatGPT',
    description: 'OpenAI chat completions API.',
    requiresKey: true,
  },
  {
    id: 'anthropic',
    label: 'Anthropic',
    description: 'Claude messages API.',
    requiresKey: true,
  },
];

export const DEFAULT_AI_SETTINGS: AiSettings = {
  active: 'ollama',
  providers: {
    ollama: { baseUrl: 'http://localhost:11434', model: 'llama3.2:3b', apiKey: '' },
    opencode: { baseUrl: 'https://opencode.ai/zen/v1', model: 'gpt-4o-mini', apiKey: '' },
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini', apiKey: '' },
    anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5', apiKey: '' },
  },
};

export function isAiProvider(value: unknown): value is AiProvider {
  return typeof value === 'string' && (AI_PROVIDERS as readonly string[]).includes(value);
}

export function providerDefinition(provider: AiProvider): AiProviderDefinition {
  return (
    AI_PROVIDER_DEFINITIONS.find((definition) => definition.id === provider) ??
    AI_PROVIDER_DEFINITIONS[0]
  );
}

/** A configuration is usable once it has an endpoint, a model and (if needed) a key. */
export function isAiProviderConfigured(
  provider: AiProvider,
  config: AiProviderConfig,
): boolean {
  if (!config.baseUrl.trim() || !config.model.trim()) {
    return false;
  }

  return providerDefinition(provider).requiresKey
    ? config.apiKey.trim().length > 0 || config.hasApiKey === true
    : true;
}
