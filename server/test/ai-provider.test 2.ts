import { describe, expect, it } from 'vitest';
import {
  AiUnavailableError, AnthropicModel, FallbackModel, createModelFromEnv,
  type ModelClient, type ModelRequest, type ModelResponse,
} from '../src/ai/model.ts';

const REQUEST: ModelRequest = { system: 's', tools: [], messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] };

function okResponse(model: string): Response {
  return new Response(JSON.stringify({
    id: 'msg_1', type: 'message', role: 'assistant', model,
    content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn', stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

// Records every request and answers like OpenRouter: a key check or a Messages reply.
function fakeOpenRouter(opts: { remainingUsd?: number | null; failModel?: string; failStatus?: number } = {}) {
  const calls: { url: string; headers: Headers; body: any }[] = [];
  const fetchFn = (async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : null };
    calls.push(call);
    if (call.url.endsWith('/api/v1/key'))
      return new Response(JSON.stringify({ data: { usage: 1.5, limit_remaining: opts.remainingUsd ?? null } }), { status: 200 });
    if (call.body?.model === opts.failModel)
      return new Response(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'nope' } }), { status: opts.failStatus ?? 503 });
    return okResponse(call.body.model);
  }) as typeof fetch;
  const modelCalls = () => calls.filter(c => c.url.endsWith('/v1/messages')).map(c => c.body.model);
  return { fetchFn, calls, modelCalls };
}

describe('model provider from env', () => {
  it('is off without a key', () => {
    expect(createModelFromEnv({})).toBeNull();
  });

  it('uses Anthropic for an Anthropic key, with Haiku as the fallback', () => {
    const m = createModelFromEnv({ ANTHROPIC_API_KEY: 'sk-ant-test' }) as FallbackModel;
    expect((m.primary as AnthropicModel).provider).toBe('anthropic');
    expect([m.primary.name, m.fallback.name]).toEqual(['claude-sonnet-5-5', 'claude-haiku-5-5']);
  });

  it('uses OpenRouter for OPENROUTER_API_KEY, or an sk-or- key in ANTHROPIC_API_KEY', () => {
    for (const env of [{ OPENROUTER_API_KEY: 'sk-or-v1-test' }, { ANTHROPIC_API_KEY: 'sk-or-v1-test' }]) {
      const m = createModelFromEnv(env) as FallbackModel;
      expect((m.primary as AnthropicModel).provider).toBe('openrouter');
      expect([m.primary.name, m.fallback.name]).toEqual(['anthropic/claude-sonnet-5.5', 'anthropic/claude-haiku-5.5']);
    }
  });

  it('lets the models be changed, and the fallback turned off', () => {
    const m = createModelFromEnv({ OPENROUTER_API_KEY: 'k', RESOLVE_AI_MODEL: 'a/main', RESOLVE_AI_FALLBACK_MODEL: 'a/cheap' }) as FallbackModel;
    expect([m.primary.name, m.fallback.name]).toEqual(['a/main', 'a/cheap']);
    const off = createModelFromEnv({ OPENROUTER_API_KEY: 'k', RESOLVE_AI_FALLBACK_MODEL: 'off' });
    expect(off).toBeInstanceOf(AnthropicModel);
  });

  it('sends OpenRouter requests to its Messages endpoint with a Bearer token', async () => {
    const or = fakeOpenRouter();
    const model = new AnthropicModel({ apiKey: 'sk-or-v1-test', provider: 'openrouter', fetch: or.fetchFn });
    const res = await model.complete(REQUEST);
    const [call] = or.calls;
    expect(call.url).toBe('https://openrouter.ai/api/v1/messages');
    expect(call.headers.get('authorization')).toBe('Bearer sk-or-v1-test');
    expect(call.headers.get('x-api-key')).toBeNull();
    expect(call.body.model).toBe('anthropic/claude-sonnet-5.5');
    expect(res.content).toEqual([{ type: 'text', text: 'hi' }]);
  });
});

describe('cheaper-model fallback', () => {
  it('uses the main model while the budget is healthy', async () => {
    const or = fakeOpenRouter({ remainingUsd: 49.72 });
    const m = createModelFromEnv({ OPENROUTER_API_KEY: 'k' }, or.fetchFn)!;
    await m.complete(REQUEST);
    expect(or.modelCalls()).toEqual(['anthropic/claude-sonnet-5.5']);
    expect(m.name).toBe('anthropic/claude-sonnet-5.5');
  });

  it('switches to the cheaper model when the budget drops under the threshold', async () => {
    const or = fakeOpenRouter({ remainingUsd: 8 });
    const m = createModelFromEnv({ OPENROUTER_API_KEY: 'k' }, or.fetchFn) as FallbackModel;
    await m.complete(REQUEST);
    expect(or.modelCalls()).toEqual(['anthropic/claude-haiku-5.5']);
    expect(m.usingFallback).toBe(true);
    expect(m.reason).toBe('Budget left ($8.00) is under $10.');
  });

  it('uses a custom threshold, and treats a key with no cap as healthy', async () => {
    const tight = fakeOpenRouter({ remainingUsd: 20 });
    await createModelFromEnv({ OPENROUTER_API_KEY: 'k', RESOLVE_AI_SWITCH_BELOW_USD: '25' }, tight.fetchFn)!.complete(REQUEST);
    expect(tight.modelCalls()).toEqual(['anthropic/claude-haiku-5.5']);
    const uncapped = fakeOpenRouter({ remainingUsd: null });
    await createModelFromEnv({ OPENROUTER_API_KEY: 'k' }, uncapped.fetchFn)!.complete(REQUEST);
    expect(uncapped.modelCalls()).toEqual(['anthropic/claude-sonnet-5.5']);
  });

  it('checks the budget at most once a minute', async () => {
    let t = 0;
    let remaining = 30;
    const primary: ModelClient = { name: 'main', complete: async () => ({ content: [], stopReason: 'end_turn' }) };
    const fallback: ModelClient = { name: 'cheap', complete: async () => ({ content: [], stopReason: 'end_turn' }) };
    let checks = 0;
    const m = new FallbackModel(primary, fallback, { switchBelowUsd: 10, now: () => t, remainingUsd: async () => { checks++; return remaining; } });
    await m.complete(REQUEST);
    remaining = 5;
    t = 30_000;
    await m.complete(REQUEST);
    expect([checks, m.name]).toEqual([1, 'main']);
    t = 61_000;
    await m.complete(REQUEST);
    expect([checks, m.name]).toEqual([2, 'cheap']);
  });

  it('keeps going if the budget check itself fails', async () => {
    const primary: ModelClient = { name: 'main', complete: async () => ({ content: [], stopReason: 'end_turn' }) };
    const fallback: ModelClient = { name: 'cheap', complete: async () => ({ content: [], stopReason: 'end_turn' }) };
    const m = new FallbackModel(primary, fallback, { switchBelowUsd: 10, remainingUsd: async () => { throw new Error('offline'); } });
    await m.complete(REQUEST);
    expect(m.name).toBe('main');
  });

  it('retries once on the cheaper model when the main model fails', async () => {
    const or = fakeOpenRouter({ remainingUsd: 40, failModel: 'anthropic/claude-sonnet-5.5', failStatus: 503 });
    const m = createModelFromEnv({ OPENROUTER_API_KEY: 'k' }, or.fetchFn)!;
    const res = await m.complete(REQUEST);
    expect(res.content).toEqual([{ type: 'text', text: 'hi' }]);
    expect(or.modelCalls()).toEqual(['anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5.5', 'anthropic/claude-haiku-5.5']);
  });

  it('does not retry a bad key on the other model', async () => {
    const or = fakeOpenRouter({ remainingUsd: 40, failModel: 'anthropic/claude-sonnet-5.5', failStatus: 401 });
    const m = createModelFromEnv({ OPENROUTER_API_KEY: 'k' }, or.fetchFn)!;
    await expect(m.complete(REQUEST)).rejects.toBeInstanceOf(AiUnavailableError);
    expect(or.modelCalls()).toEqual(['anthropic/claude-sonnet-5.5']);
  });
});
