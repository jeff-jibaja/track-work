import { Injectable } from '@angular/core';
import { parseJsonResult, postJson as postJsonRequest } from './post-json';
import {
  AiProviderConfig,
  AiSettings,
} from '../../domain/entities/ai-settings.model';
import { SubtaskSuggestion } from '../../domain/entities/subtask.model';
import { AiSuggestionPort, SubtaskSuggestionInput } from '../../domain/ports/ai-suggestion.port';
import { buildSubtaskPrompt } from './build-subtask-prompt';
import { parseSubtaskSuggestions } from './parse-subtask-suggestions';
const SYSTEM_PROMPT = 'You are a planning assistant. You answer with raw JSON only.';

/** Calls the configured provider and turns its answer into safe suggestions. */
@Injectable({ providedIn: 'root' })
export class HttpAiSuggestionAdapter extends AiSuggestionPort {
  async suggest(
    settings: AiSettings,
    input: SubtaskSuggestionInput,
  ): Promise<readonly SubtaskSuggestion[]> {
    const config = settings.providers[settings.active];
    const prompt = buildSubtaskPrompt(input);

    const content =
      settings.active === 'ollama'
        ? await this.askOllama(config, prompt)
        : settings.active === 'anthropic'
          ? await this.askAnthropic(config, prompt)
          : await this.askOpenAiCompatible(config, prompt);

    return parseSubtaskSuggestions(content, input.project.measurement);
  }

  private async askOllama(config: AiProviderConfig, prompt: string): Promise<string> {
    const response = await this.postJson(`${base(config.baseUrl)}/api/chat`, {
      model: config.model,
      stream: false,
      format: 'json',
      options: { temperature: 0.4 },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
    });

    const message = isRecord(response) ? response['message'] : null;
    const content = isRecord(message) ? message['content'] : null;
    return typeof content === 'string' ? content : '';
  }

  private async askOpenAiCompatible(
    config: AiProviderConfig,
    prompt: string,
  ): Promise<string> {
    const response = await this.postJson(
      `${base(config.baseUrl)}/chat/completions`,
      {
        model: config.model,
        temperature: 0.4,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: prompt },
        ],
      },
      config.apiKey.trim() ? { Authorization: `Bearer ${config.apiKey}` } : {},
    );

    const choices = isRecord(response) ? response['choices'] : null;
    const first = Array.isArray(choices) ? choices[0] : null;
    const message = isRecord(first) ? first['message'] : null;
    const content = isRecord(message) ? message['content'] : null;
    return typeof content === 'string' ? content : '';
  }

  private async askAnthropic(config: AiProviderConfig, prompt: string): Promise<string> {
    const response = await this.postJson(
      `${base(config.baseUrl)}/messages`,
      {
        model: config.model,
        max_tokens: 1600,
        temperature: 0.4,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: prompt }],
      },
      {
        ...(config.apiKey.trim() ? { 'x-api-key': config.apiKey } : {}),
        'anthropic-version': '2023-06-01',
        // Required for direct browser calls; the key never leaves this device.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    );

    const content = isRecord(response) ? response['content'] : null;
    if (!Array.isArray(content)) {
      return '';
    }

    return content
      .map((block) => (isRecord(block) && typeof block['text'] === 'string' ? block['text'] : ''))
      .join('\n')
      .trim();
  }

  /**
   * Shared JSON POST: runs in the Electron main process inside the shell (no
   * CORS — several providers never answer the browser preflight) and directly
   * from the renderer on the web.
   */
  private async postJson(
    url: string,
    body: unknown,
    headers: Readonly<Record<string, string>> = {},
  ): Promise<unknown> {
    return parseJsonResult(await postJsonRequest(url, body, headers));
  }
}

function base(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

