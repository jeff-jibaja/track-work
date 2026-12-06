import { Injectable } from '@angular/core';
import { desktopBridge } from '../desktop/desktop-bridge';

/** Lists the models available to the configured OpenCode Zen API key. */
@Injectable({ providedIn: 'root' })
export class OpenCodeModelsService {
  async list(
    baseUrl: string,
    apiKey: string,
    requestSignal: AbortSignal,
  ): Promise<readonly string[]> {
    const base = baseUrl.trim().replace(/\/+$/, '');
    const key = apiKey.trim();
    if (!base) {
      throw new Error('Enter the OpenCode base URL, then refresh the model list.');
    }
    if (!key) {
      throw new Error('Enter your OpenCode API key, then refresh the model list.');
    }

    const bridge = desktopBridge();
    if (bridge && isOpenCodeHost(base)) {
      return bridge.aiSettings.listOpenCodeModels(base, key);
    }

    let response: Response;
    try {
      response = await fetch(`${base}/models`, {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${key}`,
        },
        signal: AbortSignal.any([requestSignal, AbortSignal.timeout(8_000)]),
      });
    } catch (error) {
      if (requestSignal.aborted) {
        throw error;
      }
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new Error('OpenCode did not respond. Check the URL and try again.');
      }
      throw new Error(
        'Could not reach OpenCode. Check the base URL and that this endpoint allows browser requests.',
      );
    }

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new Error(
          `OpenCode rejected the API key (${response.status}). Check that it is valid and can list models.`,
        );
      }
      throw new Error(`OpenCode returned ${response.status} while loading available models.`);
    }

    let payload: unknown;
    try {
      payload = (await response.json()) as unknown;
    } catch {
      throw new Error('OpenCode returned a response that is not JSON.');
    }

    if (!isRecord(payload)) {
      throw new Error('OpenCode returned an unexpected model list.');
    }

    const entries = Array.isArray(payload['data'])
      ? payload['data']
      : Array.isArray(payload['models'])
        ? payload['models']
        : null;
    if (!entries) {
      throw new Error('OpenCode returned an unexpected model list.');
    }

    const names = entries
      .map((entry) => {
        if (!isRecord(entry)) {
          return '';
        }
        const id = entry['id'];
        const model = entry['model'];
        return typeof id === 'string' ? id : typeof model === 'string' ? model : '';
      })
      .filter((name): name is string => name.length > 0);

    return [...new Set(names)].sort((left, right) => left.localeCompare(right));
  }
}

function isOpenCodeHost(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname === 'opencode.ai';
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
