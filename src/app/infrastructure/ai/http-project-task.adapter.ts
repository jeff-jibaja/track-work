import { Injectable } from '@angular/core';
import { parseJsonResult, postJson as postJsonRequest } from './post-json';
import {
  AiProviderConfig,
  AiSettings,
} from '../../domain/entities/ai-settings.model';
import { ChatMessage } from '../../domain/entities/project-task-suggestion.model';
import { ProjectTaskSuggestionPort } from '../../domain/ports/project-task-suggestion.port';

const SYSTEM_PROMPT = 'You are a planning assistant. You answer with raw JSON only.';

/**
 * Multi-turn variant of `HttpAiSuggestionAdapter` for HU-018: it sends the
 * whole clarifying conversation and returns the raw model answer, leaving
 * parsing to the pure layer.
 */
@Injectable({ providedIn: 'root' })
export class HttpProjectTaskAdapter extends ProjectTaskSuggestionPort {
  async respond(
    settings: AiSettings,
    messages: readonly ChatMessage[],
  ): Promise<string> {
    const config = settings.providers[settings.active];
    const conversation = [{ role: 'system' as const, content: SYSTEM_PROMPT }, ...messages.filter((message) => message.role !== 'system')];

    return settings.active === 'ollama'
      ? this.askOllama(config, conversation)
      : settings.active === 'anthropic'
        ? this.askAnthropic(config, conversation)
        : this.askOpenAiCompatible(config, conversation);
  }

  private async askOllama(
    config: AiProviderConfig,
    conversation: readonly ChatMessage[],
  ): Promise<string> {
    const response = await this.postJson(`${base(config.baseUrl)}/api/chat`, {
      model: config.model,
      stream: false,
      format: 'json',
      options: { temperature: 0.4 },
      messages: conversation,
    });

    const message = isRecord(response) ? response['message'] : null;
    const content = isRecord(message) ? message['content'] : null;
    return typeof content === 'string' ? content : '';
  }

  private async askOpenAiCompatible(
    config: AiProviderConfig,
    conversation: readonly ChatMessage[],
  ): Promise<string> {
    const response = await this.postJson(
      `${base(config.baseUrl)}/chat/completions`,
      {
        model: config.model,
        temperature: 0.4,
        messages: conversation,
      },
      config.apiKey.trim() ? { Authorization: `Bearer ${config.apiKey}` } : {},
    );

    const choices = isRecord(response) ? response['choices'] : null;
    const first = Array.isArray(choices) ? choices[0] : null;
    const message = isRecord(first) ? first['message'] : null;
    const content = isRecord(message) ? message['content'] : null;
    return typeof content === 'string' ? content : '';
  }

  private async askAnthropic(
    config: AiProviderConfig,
    conversation: readonly ChatMessage[],
  ): Promise<string> {
    const system = conversation
      .filter((message) => message.role === 'system')
      .map((message) => message.content)
      .join('\n');
    const turns = conversation.filter((message) => message.role !== 'system');

    const response = await this.postJson(
      `${base(config.baseUrl)}/messages`,
      {
        model: config.model,
        max_tokens: 1600,
        temperature: 0.4,
        system,
        messages: turns,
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

