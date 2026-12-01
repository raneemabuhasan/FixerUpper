import { describe, expect, it } from 'vitest';
import { AnthropicModel, createModelFromEnv } from '../src/ai/model.ts';

describe('model provider from env', () => {
  it('is off without a key', () => {
    expect(createModelFromEnv({})).toBeNull();
  });

  it('uses Anthropic for an Anthropic key', () => {
    const m = createModelFromEnv({ ANTHROPIC_API_KEY: 'sk-ant-test' });
    expect([m?.provider, m?.name]).toEqual(['anthropic', 'claude-sonnet-5-5']);
  });

  it('uses OpenRouter for OPENROUTER_API_KEY, or an sk-or- key in ANTHROPIC_API_KEY', () => {
    for (const env of [{ OPENROUTER_API_KEY: 'sk-or-v1-test' }, { ANTHROPIC_API_KEY: 'sk-or-v1-test' }]) {
      const m = createModelFromEnv(env);
      expect([m?.provider, m?.name]).toEqual(['openrouter', 'anthropic/claude-sonnet-5.5']);
    }
    expect(createModelFromEnv({ OPENROUTER_API_KEY: 'sk-or-v1-test', RESOLVE_AI_MODEL: 'anthropic/claude-haiku-5.5' })?.name)
      .toBe('anthropic/claude-haiku-5.5');
  });

  it('sends OpenRouter requests to its Messages endpoint with a Bearer token', async () => {
    let seen: { url: string; headers: Headers; body: any } | undefined;
    const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
      seen = { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
      return new Response(JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'anthropic/claude-sonnet-5.5',
        content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn', stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    const model = new AnthropicModel({ apiKey: 'sk-or-v1-test', provider: 'openrouter', fetch: fakeFetch });
    const res = await model.complete({ system: 's', tools: [], messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] });

    expect(seen!.url).toBe('https://openrouter.ai/api/v1/messages');
    expect(seen!.headers.get('authorization')).toBe('Bearer sk-or-v1-test');
    expect(seen!.headers.get('x-api-key')).toBeNull();
    expect(seen!.body.model).toBe('anthropic/claude-sonnet-5.5');
    expect(res.content).toEqual([{ type: 'text', text: 'hi' }]);
  });
});
