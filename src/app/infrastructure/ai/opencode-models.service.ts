import { Injectable } from '@angular/core';
import { desktopBridge } from '../desktop/desktop-bridge';
import { OpenCodeModelPayload } from '../../../../electron/bridge-model';

/** One chat-capable OpenCode Zen model, with whether it is free to use. */
export type OpenCodeModel = OpenCodeModelPayload;

/**
 * Lists OpenCode Zen's chat model catalog, including the free (`-free` /
 * zero-cost) tier. The `/models` endpoint is public pricing metadata, not
 * account usage, so the API key is optional — matching the no-credentials
 * browsing Ollama already offers.
 */
@Injectable({ providedIn: 'root' })
export class OpenCodeModelsService {
  async list(
    baseUrl: string,
    apiKey: string,
    requestSignal: AbortSignal,
  ): Promise<readonly OpenCodeModel[]> {
    const base = baseUrl.trim().replace(/\/+$/, '');
    const key = apiKey.trim();
    if (!base) {
      throw new Error('Enter the OpenCode base URL, then refresh the model list.');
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
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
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

    const models = new Map<string, boolean>();
    for (const entry of entries) {
      if (!isRecord(entry) || entry['type'] !== 'chat') {
        continue;
      }
      const id = entry['id'];
      const model = entry['model'];
      const name = typeof id === 'string' ? id : typeof model === 'string' ? model : '';
      if (!name) {
        continue;
      }
      models.set(name, isFreeModel(entry));
    }

    return [...models.entries()]
      .map(([id, free]) => ({ id, free }))
      .sort((left, right) =>
        left.free === right.free ? left.id.localeCompare(right.id) : left.free ? -1 : 1,
      );
  }
}

/** Free when the chat entry's text input and output both cost 0. */
function isFreeModel(entry: Record<string, unknown>): boolean {
  const cost = entry['cost'];
  const text = isRecord(cost) ? cost['text'] : null;
  const input = isRecord(text) ? text['input'] : null;
  const output = isRecord(text) ? text['output'] : null;
  const inputPrice = isRecord(input) ? input['price'] : null;
  const outputPrice = isRecord(output) ? output['price'] : null;
  return inputPrice === 0 && outputPrice === 0;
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
