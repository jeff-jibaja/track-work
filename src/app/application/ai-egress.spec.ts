import {
  isAllowedAiTarget,
  isLoopbackHttpUrl,
  providerAuthHeaders,
  redactAiProvider,
  resolveSavedApiKey,
  sanitizeAiForwardHeaders,
} from '../../../electron/ai-egress';

describe('AI egress policy', () => {
  it('allows URLs under the configured base path on the same origin', () => {
    expect(
      isAllowedAiTarget('https://api.openai.com/v1/chat/completions', 'https://api.openai.com/v1'),
    ).toBe(true);
    expect(
      isAllowedAiTarget('http://localhost:11434/api/chat', 'http://localhost:11434'),
    ).toBe(true);
  });

  it('rejects another origin, credentials or a path outside the base', () => {
    expect(
      isAllowedAiTarget('https://evil.example/v1/chat/completions', 'https://api.openai.com/v1'),
    ).toBe(false);
    expect(
      isAllowedAiTarget('https://api.openai.com/v1evil/chat', 'https://api.openai.com/v1'),
    ).toBe(false);
    expect(
      isAllowedAiTarget('https://user:pass@api.openai.com/v1/chat', 'https://api.openai.com/v1'),
    ).toBe(false);
    expect(
      isAllowedAiTarget('https://api.openai.com.evil.example/v1/chat', 'https://api.openai.com/v1'),
    ).toBe(false);
  });

  it('recognises loopback URLs only', () => {
    expect(isLoopbackHttpUrl('http://localhost:11434')).toBe(true);
    expect(isLoopbackHttpUrl('http://127.0.0.1:11434/api/tags')).toBe(true);
    expect(isLoopbackHttpUrl('http://[::1]:11434')).toBe(true);
    expect(isLoopbackHttpUrl('http://192.168.1.10:11434')).toBe(false);
    expect(isLoopbackHttpUrl('https://opencode.ai/zen/v1')).toBe(false);
  });

  it('builds provider auth headers from the key', () => {
    expect(providerAuthHeaders('openai', 'k1')).toEqual({ Authorization: 'Bearer k1' });
    expect(providerAuthHeaders('anthropic', 'k2')).toEqual({
      'x-api-key': 'k2',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
    expect(providerAuthHeaders('ollama', '')).toEqual({});
    expect(providerAuthHeaders('openai', '  ')).toEqual({});
  });

  it('keeps only non-sensitive headers from the renderer', () => {
    expect(
      sanitizeAiForwardHeaders({
        Accept: 'application/json',
        Authorization: 'Bearer stolen',
        'x-api-key': 'stolen',
        'anthropic-version': '2023-06-01',
        'X-Other': 'value',
      }),
    ).toEqual({ accept: 'application/json' });
  });

  it('redacts saved keys and reports whether one exists', () => {
    expect(redactAiProvider({ baseUrl: 'https://api.openai.com/v1', model: 'gpt', apiKey: 'sk-1' })).toEqual({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt',
      apiKey: '',
      hasApiKey: true,
    });
    expect(redactAiProvider({ baseUrl: 'http://localhost:11434', model: 'llama', apiKey: '' })).toEqual({
      baseUrl: 'http://localhost:11434',
      model: 'llama',
      apiKey: '',
      hasApiKey: false,
    });
  });

  it('keeps a saved key on blank save only for the same origin', () => {
    expect(resolveSavedApiKey('https://api.openai.com/v1', '', 'https://api.openai.com/v1', 'sk-old')).toBe('sk-old');
    expect(resolveSavedApiKey('https://evil.example/v1', '', 'https://api.openai.com/v1', 'sk-old')).toBe('');
    expect(resolveSavedApiKey('https://api.openai.com/v1', 'sk-new', 'https://api.openai.com/v1', 'sk-old')).toBe('sk-new');
  });
});
