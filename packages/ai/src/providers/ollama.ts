import { config } from '@visapilot/config';
import type { IProvider, CompletionOptions, ChatMessage, CompletionResponse, EmbeddingResponse } from './base.ts';
import { AIProviderType } from './base.ts';
import { normalizeJsonSchemaForOllama, resolveOllamaModelName } from '../utils/json-parser.ts';

interface OllamaApiResponse {
  model?: string;
  response?: string;
  message?: { role?: string; content?: string };
  prompt_eval_count?: number;
  eval_count?: number;
}

export class OllamaProvider implements IProvider {
  readonly name = 'Ollama';
  readonly type = AIProviderType.LOCAL;

  private baseUrl: string;
  private defaultModel: string;
  private embeddingModel: string;
  private timeout: number;
  private keepAlive: string;
  private defaultNumCtx: number;

  constructor() {
    this.baseUrl = config.OLLAMA_BASE_URL;
    this.defaultModel = config.OLLAMA_MODEL;
    this.embeddingModel = config.OLLAMA_EMBEDDING_MODEL;
    this.timeout = config.OLLAMA_REQUEST_TIMEOUT;
    this.keepAlive = config.OLLAMA_KEEP_ALIVE || '30m';
    this.defaultNumCtx = config.OLLAMA_NUM_CTX || 4096;
  }

  private async request<T>(
    endpoint: string,
    body: Record<string, unknown>,
    timeoutMs: number = this.timeout,
  ): Promise<T> {
    const url = `${this.baseUrl}/api/${endpoint}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Ollama API error (${response.status}): ${errorText}`);
      }

      if (endpoint === 'generate') {
        const text = await response.text();
        const lines = text.trim().split('\n').filter(Boolean);
        const responses = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
        const fullResponse = responses.reduce(
          (acc: Record<string, unknown>, curr: Record<string, unknown>) => ({
            ...curr,
            response: ((acc.response as string) || '') + ((curr.response as string) || ''),
          }),
          {} as Record<string, unknown>,
        );
        return fullResponse as unknown as T;
      }

      return (await response.json()) as T;
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error(`Ollama request timed out after ${timeoutMs}ms`);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private buildFormatParam(options: CompletionOptions): unknown {
    if (options.responseSchema) {
      return normalizeJsonSchemaForOllama(options.responseSchema);
    }
    if (options.jsonMode) {
      return 'json';
    }
    return undefined;
  }

  private buildOptions(options: CompletionOptions): Record<string, unknown> {
    return {
      temperature: options.temperature ?? 0.3,
      num_predict: options.maxTokens ?? 1536,
      num_ctx: options.numCtx ?? this.defaultNumCtx,
      top_p: options.topP ?? 0.9,
      frequency_penalty: options.frequencyPenalty ?? 0,
      presence_penalty: options.presencePenalty ?? 0,
      stop: options.stop,
    };
  }

  private extractUsage(res: OllamaApiResponse): CompletionResponse['usage'] | undefined {
    if (res.prompt_eval_count === undefined && res.eval_count === undefined) {
      return undefined;
    }
    const promptTokens = res.prompt_eval_count ?? 0;
    const completionTokens = res.eval_count ?? 0;
    return {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
    };
  }

  async generateCompletion(
    prompt: string,
    options: CompletionOptions = {},
  ): Promise<CompletionResponse> {
    const targetModel = resolveOllamaModelName(options.model, this.defaultModel);
    const format = this.buildFormatParam(options);
    const body: Record<string, unknown> = {
      model: targetModel,
      prompt,
      stream: false,
      keep_alive: this.keepAlive,
      options: this.buildOptions(options),
    };
    if (format !== undefined) {
      body.format = format;
    }

    const response = await this.request<OllamaApiResponse>(
      'generate',
      body,
      options.timeoutMs ?? this.timeout,
    );

    return {
      response: (response.response ?? response.message?.content ?? '').trim(),
      model: response.model || targetModel,
      usage: this.extractUsage(response),
    };
  }

  async generateChatCompletion(
    messages: ChatMessage[],
    options: CompletionOptions = {},
  ): Promise<CompletionResponse> {
    const targetModel = resolveOllamaModelName(options.model, this.defaultModel);
    const format = this.buildFormatParam(options);
    const body: Record<string, unknown> = {
      model: targetModel,
      messages,
      stream: false,
      keep_alive: this.keepAlive,
      options: this.buildOptions(options),
    };
    if (format !== undefined) {
      body.format = format;
    }

    const response = await this.request<OllamaApiResponse>(
      'chat',
      body,
      options.timeoutMs ?? this.timeout,
    );

    // Ollama /api/chat returns response.message.content; support fallback to response.response
    const content = response.message?.content ?? response.response ?? '';

    return {
      response: content.trim(),
      model: response.model || targetModel,
      usage: this.extractUsage(response),
    };
  }

  async generateEmbedding(text: string, model?: string): Promise<EmbeddingResponse> {
    const embeddingModel = model || this.embeddingModel;
    const response = await this.request<{ embedding: number[] }>('embeddings', {
      model: embeddingModel,
      prompt: text,
      keep_alive: this.keepAlive,
    });

    return {
      embedding: response.embedding,
      model: embeddingModel,
    };
  }

  async pullModel(model: string): Promise<void> {
    const url = `${this.baseUrl}/api/pull`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: model, stream: false }),
    });

    if (!response.ok) {
      throw new Error(`Failed to pull model ${model}: ${response.statusText}`);
    }
  }

  async isAvailable(): Promise<boolean> {
    try {
      const url = `${this.baseUrl}/api/tags`;
      const response = await fetch(url, {
        signal: AbortSignal.timeout(5000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  async listModels(): Promise<string[]> {
    const url = `${this.baseUrl}/api/tags`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to list models: ${response.statusText}`);
    }
    const data = (await response.json()) as { models: Array<{ name: string }> };
    return data.models.map((m) => m.name);
  }

  private matchesModel(availableModel: string, configuredModel: string): boolean {
    const a = availableModel.toLowerCase();
    const c = configuredModel.toLowerCase();
    if (a === c) return true;
    const aBase = a.split(':')[0];
    const cBase = c.split(':')[0];
    return a === `${c}:latest` || c === `${a}:latest` || (aBase === cBase && !c.includes(':'));
  }

  async healthCheck(): Promise<{
    available: boolean;
    modelLoaded: boolean;
    models: string[];
  }> {
    const available = await this.isAvailable();
    if (!available) {
      return { available: false, modelLoaded: false, models: [] };
    }

    const models = await this.listModels();
    const modelLoaded = models.some(
      (m) => this.matchesModel(m, this.defaultModel) || this.matchesModel(m, this.embeddingModel),
    );

    return { available, modelLoaded, models };
  }
}
