import { desktopBridge } from '../desktop/desktop-bridge';

/**
 * Raw outcome of a JSON POST, normalised so the caller does not care where
 * the request physically ran.
 */
export interface PostJsonResult {
  readonly ok: boolean;
  /** HTTP status; `0` when the endpoint could not be reached at all. */
  readonly status: number;
  readonly bodyText: string;
}

export const AI_REQUEST_TIMEOUT_MS = 60_000;

export const UNREACHABLE_ENDPOINT_MESSAGE =
  'Could not reach the model endpoint. Check the URL and that the model is running.';

/**
 * Posts JSON to an AI provider.
 *
 * Inside the Electron shell the request runs in the MAIN process (Node has no
 * CORS): several providers — OpenAI, Anthropic, Zhipu/GLM — do not answer the
 * browser preflight with `Access-Control-Allow-*`, so a direct `fetch` from
 * the renderer is always rejected there. On the web the renderer calls the
 * endpoint directly (only CORS-enabled endpoints such as a local Ollama with
 * `OLLAMA_ORIGINS` work there).
 */
export async function postJson(
  url: string,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
  timeoutMs: number = AI_REQUEST_TIMEOUT_MS,
): Promise<PostJsonResult> {
  const bridge = desktopBridge();
  if (bridge) {
    return bridge.request.postJson(url, body, headers, timeoutMs);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { ok: false, status: 0, bodyText: '' };
  }

  return { ok: response.ok, status: response.status, bodyText: await response.text() };
}

/** Parses a successful result as JSON; turns failures into readable errors. */
export function parseJsonResult(result: PostJsonResult): unknown {
  if (result.status === 0) {
    throw new Error(UNREACHABLE_ENDPOINT_MESSAGE);
  }

  if (!result.ok) {
    const detail = readErrorDetail(result.bodyText);
    throw new Error(`The model answered ${result.status}.${detail ? ` ${detail}` : ''}`);
  }

  try {
    return JSON.parse(result.bodyText) as unknown;
  } catch {
    throw new Error('The model returned a response that is not JSON.');
  }
}

/** Extracts the most human-readable message from an error response body. */
export function readErrorDetail(bodyText: string): string {
  try {
    const parsed: unknown = JSON.parse(bodyText);
    if (isRecord(parsed)) {
      const error = parsed['error'];
      if (isRecord(error) && typeof error['message'] === 'string') {
        return error['message'];
      }
      if (typeof error === 'string') {
        return error;
      }
      if (typeof parsed['message'] === 'string') {
        return parsed['message'];
      }
    }
  } catch {
    // Plain text error.
  }
  return bodyText.slice(0, 200);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
