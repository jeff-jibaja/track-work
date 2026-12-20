import { Injectable } from '@angular/core';
import { desktopBridge } from '../desktop/desktop-bridge';

/** Lists the model tags installed on the Ollama endpoint configured by the user. */
@Injectable({ providedIn: 'root' })
export class OllamaModelsService {
  async list(baseUrl: string, requestSignal: AbortSignal): Promise<readonly string[]> {
    const base = baseUrl.trim().replace(/\/+$/, '');
    if (!base) {
      throw new Error('Enter the Ollama base URL, then refresh the model list.');
    }

    let payload: unknown;
    const bridge = desktopBridge();
    if (bridge) {
      // Packaged renderer has no network egress; the main process validates
      // loopback/configured targets and performs the request.
      const result = await bridge.aiSettings.listOllamaModels(base);
      if (result.status === 0) {
        throw new Error('Could not reach Ollama. Check that it is running and the base URL.');
      }
      if (!result.ok) {
        throw new Error(`Ollama returned ${result.status} while loading installed models.`);
      }
      try {
        payload = JSON.parse(result.bodyText) as unknown;
      } catch {
        throw new Error('Ollama returned a response that is not JSON.');
      }
    } else {
      let response: Response;
      try {
        response = await fetch(`${base}/api/tags`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.any([requestSignal, AbortSignal.timeout(8_000)]),
        });
      } catch (error) {
        if (requestSignal.aborted) {
          throw error;
        }
        if (error instanceof DOMException && error.name === 'TimeoutError') {
          throw new Error('Ollama did not respond. Check that it is running and try again.');
        }
        throw new Error(
          'Could not reach Ollama. Check that it is running, the base URL, and OLLAMA_ORIGINS.',
        );
      }

      if (!response.ok) {
        throw new Error(`Ollama returned ${response.status} while loading installed models.`);
      }

      try {
        payload = (await response.json()) as unknown;
      } catch {
        throw new Error('Ollama returned a response that is not JSON.');
      }
    }

    if (!isRecord(payload) || !Array.isArray(payload['models'])) {
      throw new Error('Ollama returned an unexpected model list.');
    }

    const names = payload['models']
      .map((entry) => {
        if (!isRecord(entry)) {
          return '';
        }
        const model = entry['model'];
        const name = entry['name'];
        return typeof model === 'string' ? model : typeof name === 'string' ? name : '';
      })
      .filter((name): name is string => name.length > 0);

    return [...new Set(names)].sort((left, right) => left.localeCompare(right));
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
