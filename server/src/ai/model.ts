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

// Returns null when no key is set, so the server still starts and the assistant reports itself unavailable.
// OPENROUTER_API_KEY wins if both are set. An OpenRouter key (sk-or-...) pasted into ANTHROPIC_API_KEY also works.
export function createModelFromEnv(env: NodeJS.ProcessEnv = process.env): AnthropicModel | null {
  const model = env.RESOLVE_AI_MODEL?.trim() || undefined;
  const openRouterKey = env.OPENROUTER_API_KEY?.trim();
  const anthropicKey = env.ANTHROPIC_API_KEY?.trim();
  if (openRouterKey) return new AnthropicModel({ apiKey: openRouterKey, model, provider: 'openrouter' });
  if (anthropicKey?.startsWith('sk-or-')) return new AnthropicModel({ apiKey: anthropicKey, model, provider: 'openrouter' });
  if (anthropicKey) return new AnthropicModel({ apiKey: anthropicKey, model });
  return null;
}
