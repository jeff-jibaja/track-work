import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parseJsonResult,
  PostJsonResult,
  postJson,
  readErrorDetail,
  UNREACHABLE_ENDPOINT_MESSAGE,
} from './post-json';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('postJson (web fallback path, no desktop bridge)', () => {
  beforeEach(() => {
    // Other specs may leave a partial bridge behind; this block tests the web.
    delete (window as { trackwork?: unknown }).trackwork;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts JSON with the content type header and returns status + raw body', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchSpy);

    const result = await postJson('https://example.test/v1/chat', { a: 1 }, {
      Authorization: 'Bearer k',
    });

    expect(result).toEqual({ ok: true, status: 200, bodyText: '{"ok":true}' });
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://example.test/v1/chat');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect((init.headers as Record<string, string>)['Authorization']).toBe('Bearer k');
  });

  it('reports an unreachable endpoint as status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    const result = await postJson('https://example.test', {});
    expect(result).toEqual({ ok: false, status: 0, bodyText: '' });
  });
});

describe('parseJsonResult', () => {
  it('parses a successful JSON body', () => {
    const parsed = parseJsonResult({ ok: true, status: 200, bodyText: '{"a":2}' });
    expect(parsed).toEqual({ a: 2 });
  });

  it('turns status 0 into the unreachable message', () => {
    expect(() => parseJsonResult({ ok: false, status: 0, bodyText: '' })).toThrow(
      UNREACHABLE_ENDPOINT_MESSAGE,
    );
  });

  it('surfaces the provider error message with the status', () => {
    const result: PostJsonResult = {
      ok: false,
      status: 401,
      bodyText: JSON.stringify({ error: { message: 'Invalid API key' } }),
    };
    expect(() => parseJsonResult(result)).toThrow('The model answered 401. Invalid API key');
  });

  it('rejects non-JSON success bodies', () => {
    expect(() => parseJsonResult({ ok: true, status: 200, bodyText: 'not json' })).toThrow(
      'The model returned a response that is not JSON.',
    );
  });
});

describe('readErrorDetail', () => {
  it('reads nested, flat and plain-text errors', () => {
    expect(readErrorDetail('{"error":{"message":"nested"}}')).toBe('nested');
    expect(readErrorDetail('{"error":"flat"}')).toBe('flat');
    expect(readErrorDetail('{"message":"top"}')).toBe('top');
    expect(readErrorDetail('plain text')).toBe('plain text');
  });
});
