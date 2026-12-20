/**
 * Pure policy for the AI provider proxy: decides which URLs the renderer may
 * reach through the main process and which auth headers the main process
 * adds on its behalf.
 *
 * The renderer never sees stored provider API keys in the desktop app: it
 * names the request (provider URL + body), the main process validates the
 * target against the configured active provider and injects the credentials.
 */

/** Parses an http(s) base URL without embedded credentials. */
function parseHttpUrl(raw: string): URL | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    if (url.username || url.password) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

/**
 * True when `targetUrl` stays inside the configured provider `baseUrl`:
 * same origin, no credentials, and a path under the base path. This blocks a
 * compromised renderer from redirecting the proxy (and its auth header) to
 * another host or escaping `/v1` via `/v1evil`.
 */
export function isAllowedAiTarget(targetUrl: string, baseUrl: string): boolean {
  const base = parseHttpUrl(baseUrl);
  const target = parseHttpUrl(targetUrl);
  if (!base || !target) {
    return false;
  }
  if (target.origin !== base.origin) {
    return false;
  }
  const basePath = base.pathname.replace(/\/+$/, '');
  if (basePath === '') {
    return true;
  }
  return target.pathname === basePath || target.pathname.startsWith(`${basePath}/`);
}

/** True for an http(s) URL whose host is a local loopback address. */
export function isLoopbackHttpUrl(raw: string): boolean {
  const url = parseHttpUrl(raw);
  if (!url) {
    return false;
  }
  return (
    url.hostname === 'localhost' ||
    url.hostname === '127.0.0.1' ||
    url.hostname === '[::1]' ||
    url.hostname === '::1'
  );
}

/**
 * Auth headers for a provider. Provider credentials are only ever attached
 * by the main process; renderer-supplied auth headers are ignored.
 */
export function providerAuthHeaders(
  provider: string,
  apiKey: string,
): Record<string, string> {
  const key = apiKey.trim();
  if (!key) {
    return {};
  }
  switch (provider) {
    case 'openai':
    case 'opencode':
      return { Authorization: `Bearer ${key}` };
    case 'anthropic':
      return {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      };
    default:
      return {};
  }
}

/** True when both values parse as http(s) URLs with the same origin. */
export function sameOrigin(first: string, second: string): boolean {
  if (!first.trim() || !second.trim()) {
    return false;
  }
  try {
    return new URL(first).origin === new URL(second).origin;
  } catch {
    return false;
  }
}

/**
 * Resolves the API key to persist for a provider on save. A blank incoming
 * key keeps the saved key, but only while the base URL stays on the same
 * origin: switching hosts must require entering the new key again.
 */
export function resolveSavedApiKey(
  incomingBaseUrl: string,
  incomingApiKey: string,
  previousBaseUrl: string,
  previousApiKey: string,
): string {
  const incoming = incomingApiKey.trim();
  if (incoming) {
    return incoming;
  }
  return sameOrigin(previousBaseUrl, incomingBaseUrl) ? previousApiKey.trim() : '';
}

/** Renderer-facing copy of a stored provider: the key itself never crosses IPC. */
export function redactAiProvider(raw: unknown): {
  baseUrl: string;
  model: string;
  apiKey: string;
  hasApiKey: boolean;
} {
  const record =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    baseUrl: typeof record['baseUrl'] === 'string' ? record['baseUrl'] : '',
    model: typeof record['model'] === 'string' ? record['model'] : '',
    apiKey: '',
    hasApiKey: typeof record['apiKey'] === 'string' && record['apiKey'].trim().length > 0,
  };
}

/**
 * Filters renderer-supplied headers down to non-sensitive request metadata.
 * Auth and provider-specific headers are always injected by the main process.
 */
export function sanitizeAiForwardHeaders(headers: unknown): Record<string, string> {
  const safe: Record<string, string> = {};
  if (!headers || typeof headers !== 'object') {
    return safe;
  }
  for (const [name, value] of Object.entries(headers as Record<string, unknown>)) {
    const lower = name.toLowerCase();
    if (
      (lower === 'accept' || lower === 'content-type') &&
      typeof value === 'string' &&
      value.length <= 200
    ) {
      safe[lower] = value;
    }
  }
  return safe;
}
