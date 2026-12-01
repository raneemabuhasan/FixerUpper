// The one place that talks to the model provider. Everything else uses ModelClient,
// so tests can swap in a scripted model and the provider can change without touching the coordinator.
import Anthropic from '@anthropic-ai/sdk';

export type AssistantBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown };

export type UserBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean };

export type ChatTurn =
  | { role: 'user'; content: UserBlock[] }
  | { role: 'assistant'; content: AssistantBlock[] };

export interface ToolSpec {
  name: string;
  description: string;
  input_schema: { type: 'object'; [key: string]: unknown };
}

export interface ModelRequest {
  system: string;
  tools: ToolSpec[];
  messages: ChatTurn[];
}

export interface ModelResponse {
  content: AssistantBlock[];
  stopReason: string;
}

export interface ModelClient {
  readonly name: string;
  complete(request: ModelRequest): Promise<ModelResponse>;
}

// Thrown for anything that means "the model could not answer": no key, network, provider error.
// The route turns it into a recoverable 503. Saved tickets are never touched by it.
export class AiUnavailableError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'AiUnavailableError';
  }
}

export const DEFAULT_MODEL = 'claude-sonnet-5-5';
// OpenRouter serves Anthropic models through an Anthropic-compatible Messages endpoint.
export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api';
export const OPENROUTER_DEFAULT_MODEL = 'anthropic/claude-sonnet-5.5';

export type Provider = 'anthropic' | 'openrouter';

export class AnthropicModel implements ModelClient {
  readonly name: string;
  readonly provider: Provider;
  private readonly client: Anthropic;

  constructor(opts: { apiKey: string; model?: string; timeoutMs?: number; provider?: Provider; fetch?: typeof fetch }) {
    this.provider = opts.provider ?? 'anthropic';
    const common = { timeout: opts.timeoutMs ?? 30_000, maxRetries: 1, ...(opts.fetch ? { fetch: opts.fetch } : {}) };
    if (this.provider === 'openrouter') {
      this.name = opts.model ?? OPENROUTER_DEFAULT_MODEL;
      // OpenRouter expects the key as a Bearer token, not Anthropic's x-api-key header.
      this.client = new Anthropic({ ...common, apiKey: null, authToken: opts.apiKey, baseURL: OPENROUTER_BASE_URL });
    } else {
      this.name = opts.model ?? DEFAULT_MODEL;
      this.client = new Anthropic({ ...common, apiKey: opts.apiKey });
    }
  }
  async complete(request: ModelRequest): Promise<ModelResponse> {
    try {
      const res = await this.client.messages.create({
        model: this.name,
        max_tokens: 1024,
        system: request.system,
        tools: request.tools as Anthropic.Tool[],
        messages: request.messages as Anthropic.MessageParam[],
      });
      const content: AssistantBlock[] = [];
      for (const block of res.content) {
        if (block.type === 'text') content.push({ type: 'text', text: block.text });
        else if (block.type === 'tool_use') content.push({ type: 'tool_use', id: block.id, name: block.name, input: block.input });
      }
      return { content, stopReason: res.stop_reason ?? 'end_turn' };
    } catch (err) {
      throw new AiUnavailableError('The model request failed.', err);
    }
  }
}

export const FALLBACK_MODELS: Record<Provider, string> = {
  anthropic: 'claude-haiku-5-5',
  openrouter: 'anthropic/claude-haiku-5.5',
};
export const DEFAULT_SWITCH_BELOW_USD = 10;

export interface KeyStatus {
  usageUsd: number;
  // Null when the key has no spending cap of its own.
  remainingUsd: number | null;
}

// Reads the OpenRouter key's spend and remaining budget.
export async function openRouterKeyStatus(apiKey: string, fetchFn: typeof fetch = fetch): Promise<KeyStatus> {
  const res = await fetchFn('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw new Error(`OpenRouter key check failed with HTTP ${res.status}`);
  const body = (await res.json()) as { data?: { usage?: number; limit_remaining?: number | null } };
  return { usageUsd: body.data?.usage ?? 0, remainingUsd: body.data?.limit_remaining ?? null };
}

function statusOf(err: unknown): number | undefined {
  const cause = err instanceof AiUnavailableError ? err.cause : err;
  const status = (cause as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

// Uses the main model until the key's remaining budget drops below a threshold, then the cheaper one.
// Also retries a failed call once on the cheaper model, except for bad keys, where both would fail.
export class FallbackModel implements ModelClient {
  private cheapMode = false;
  private lastUsed: ModelClient;
  private checkedAt = Number.NEGATIVE_INFINITY;
  // Why the cheaper model is in use, for logs and the status endpoint.
  reason: string | null = null;

  constructor(
    readonly primary: ModelClient,
    readonly fallback: ModelClient,
    private readonly opts: {
      remainingUsd?: () => Promise<number | null>;
      switchBelowUsd?: number;
      checkEveryMs?: number;
      now?: () => number;
    } = {},
  ) {
    this.lastUsed = primary;
  }

  get name(): string {
    return this.cheapMode ? this.fallback.name : this.lastUsed.name;
  }

  get usingFallback(): boolean {
    return this.cheapMode;
  }

  private async checkBudget(): Promise<void> {
    const { remainingUsd, switchBelowUsd, checkEveryMs = 60_000, now = Date.now } = this.opts;
    if (!remainingUsd || switchBelowUsd === undefined || now() - this.checkedAt < checkEveryMs) return;
    this.checkedAt = now();
    try {
      const remaining = await remainingUsd();
      const wasCheap = this.cheapMode;
      this.cheapMode = remaining !== null && remaining < switchBelowUsd;
      this.reason = this.cheapMode ? `Budget left ($${remaining!.toFixed(2)}) is under $${switchBelowUsd}.` : null;
      if (this.cheapMode !== wasCheap)
        console.warn(this.cheapMode ? `${this.reason} Switching to ${this.fallback.name}.` : `Budget restored. Back to ${this.primary.name}.`);
    } catch (err) {
      // A failed budget check never blocks the resident. Keep the current model and try again later.
      console.warn(`Could not check the AI budget (${err instanceof Error ? err.message : String(err)}); keeping the current model.`);
    }
  }

  async complete(request: ModelRequest): Promise<ModelResponse> {
    await this.checkBudget();
    if (this.cheapMode) {
      this.lastUsed = this.fallback;
      return this.fallback.complete(request);
    }
    try {
      this.lastUsed = this.primary;
      return await this.primary.complete(request);
    } catch (err) {
      const status = statusOf(err);
      if (status === 401 || status === 403) throw err;
      console.warn(`${this.primary.name} failed${status ? ` (HTTP ${status})` : ''}; retrying once with ${this.fallback.name}.`);
      this.lastUsed = this.fallback;
      return this.fallback.complete(request);
    }
  }
}

function keyFromEnv(env: NodeJS.ProcessEnv): { apiKey: string; provider: Provider } | null {
  const openRouterKey = env.OPENROUTER_API_KEY?.trim();
  const anthropicKey = env.ANTHROPIC_API_KEY?.trim();
  if (openRouterKey) return { apiKey: openRouterKey, provider: 'openrouter' };
  if (anthropicKey?.startsWith('sk-or-')) return { apiKey: anthropicKey, provider: 'openrouter' };
  if (anthropicKey) return { apiKey: anthropicKey, provider: 'anthropic' };
  return null;
}

// Returns null when no key is set, so the server still starts and the assistant reports itself unavailable.
// OPENROUTER_API_KEY wins if both are set. An OpenRouter key (sk-or-...) pasted into ANTHROPIC_API_KEY also works.
// RESOLVE_AI_FALLBACK_MODEL picks the cheaper model ("off" disables it). For OpenRouter keys,
// RESOLVE_AI_SWITCH_BELOW_USD sets when to switch to it based on the key's remaining budget (default $10).
export function createModelFromEnv(env: NodeJS.ProcessEnv = process.env, fetchFn?: typeof fetch): ModelClient | null {
  const key = keyFromEnv(env);
  if (!key) return null;
  const primary = new AnthropicModel({ ...key, model: env.RESOLVE_AI_MODEL?.trim() || undefined, fetch: fetchFn });

  const fallbackName = env.RESOLVE_AI_FALLBACK_MODEL?.trim() || FALLBACK_MODELS[key.provider];
  if (fallbackName.toLowerCase() === 'off' || fallbackName === primary.name) return primary;
  const fallback = new AnthropicModel({ ...key, model: fallbackName, fetch: fetchFn });

  if (key.provider !== 'openrouter') return new FallbackModel(primary, fallback);
  const raw = env.RESOLVE_AI_SWITCH_BELOW_USD?.trim();
  const switchBelowUsd = raw && Number.isFinite(Number(raw)) ? Number(raw) : DEFAULT_SWITCH_BELOW_USD;
  return new FallbackModel(primary, fallback, {
    switchBelowUsd,
    remainingUsd: async () => (await openRouterKeyStatus(key.apiKey, fetchFn)).remainingUsd,
  });
}
