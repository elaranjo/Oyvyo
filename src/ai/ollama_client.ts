import { Ollama } from 'ollama';
import { ModelClient, ModelChatRequest, ModelGenerateRequest, ModelResult, ModelStreamEvent } from './model_client';

export interface OllamaClientOptions {
  baseUrl: string;
  defaultModel: string;
  defaultStream?: boolean;
  defaultOptions?: Record<string, unknown>;
  apiKey?: string;
}

export class OllamaClient implements ModelClient {
  private baseUrl: string;
  private defaultModel: string;
  private defaultStream: boolean;
  private defaultOptions: Record<string, unknown>;
  private apiKey?: string;
  private client: Ollama;

  constructor(options: OllamaClientOptions) {
    this.baseUrl = this.normaliseHost(options.baseUrl);
    this.defaultModel = options.defaultModel;
    this.defaultStream = options.defaultStream ?? false;
    this.defaultOptions = options.defaultOptions ?? {};
    this.apiKey = options.apiKey?.trim() || undefined;
    this.client = this.createClient();
  }

  public updateDefaults(options: Partial<OllamaClientOptions>): void {
    let shouldRefreshClient = false;

    if (options.baseUrl) {
      const normalised = this.normaliseHost(options.baseUrl);
      if (normalised !== this.baseUrl) {
        this.baseUrl = normalised;
        shouldRefreshClient = true;
      }
    }
    if (options.defaultModel) {
      this.defaultModel = options.defaultModel;
    }
    if (typeof options.defaultStream === 'boolean') {
      this.defaultStream = options.defaultStream;
    }
    if (options.defaultOptions) {
      this.defaultOptions = options.defaultOptions;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'apiKey')) {
      const nextKey = options.apiKey?.trim() || undefined;
      if (nextKey !== this.apiKey) {
        this.apiKey = nextKey;
        shouldRefreshClient = true;
      }
    }

    if (shouldRefreshClient) {
      this.client = this.createClient();
    }
  }

  public async generate(request: ModelGenerateRequest): Promise<ModelResult> {
    const model = request.model ?? this.defaultModel;
    const stream = this.defaultStream;
    const mergedOptions = {
      ...this.defaultOptions,
      ...(request.options ?? {}),
    };
    const options = Object.keys(mergedOptions).length > 0 ? mergedOptions : undefined;
    const format = request.format;

    try {
      if (stream) {
        let aggregated = '';
        const iterator = await this.client.generate({
          model,
          prompt: request.prompt,
          stream: true,
          options,
          format,
          images: request.images,
        });
        for await (const part of iterator) {
          if (typeof part.response === 'string') {
            aggregated += part.response;
          }
        }
        return { response: aggregated.trim() };
      }

      const result = await this.client.generate({
        model,
        prompt: request.prompt,
        stream: false,
        options,
        format,
        images: request.images,
      });

      if (!result || typeof result.response !== 'string') {
        throw new Error('[OllamaClient] Unexpected response payload');
      }

      return { response: result.response.trim() };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error';
      throw new Error(`[OllamaClient] ${message}`);
    }
  }

  public async chat(request: ModelChatRequest): Promise<ModelResult> {
    const model = request.model ?? this.defaultModel;
    const stream = this.defaultStream;
    const mergedOptions = {
      ...this.defaultOptions,
      ...(request.options ?? {}),
    };
    const options = Object.keys(mergedOptions).length > 0 ? mergedOptions : undefined;
    const format = request.format;

    const messages = request.images?.length
      ? request.messages.map((message, index) =>
          index === request.messages.length - 1
            ? { ...message, images: request.images }
            : message,
        )
      : request.messages;

    try {
      if (stream) {
        let aggregated = '';
        const response = await this.client.chat({
          model,
          messages,
          stream: true,
          options,
          format,
        });
        for await (const part of response) {
          if (part.message && typeof part.message.content === 'string') {
            aggregated += part.message.content;
          }
        }
        return { response: aggregated.trim() };
      }

      const result = await this.client.chat({
        model,
        messages,
        stream: false,
        options,
        format,
      });

      if (!result || !result.message || typeof result.message.content !== 'string') {
        throw new Error('[OllamaClient] Unexpected chat response payload');
      }

      return { response: result.message.content.trim() };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error';
      throw new Error(`[OllamaClient] ${message}`);
    }
  }

  public async *stream(request: ModelChatRequest | ModelGenerateRequest): AsyncIterable<ModelStreamEvent> {
    const model = request.model ?? this.defaultModel;
    const options = Object.keys({ ...this.defaultOptions, ...(request.options ?? {}) }).length > 0
      ? { ...this.defaultOptions, ...(request.options ?? {}) } : undefined;

    let response: any;
    if ('messages' in request) {
      const messages = request.images?.length
        ? request.messages.map((message, index) =>
            index === request.messages.length - 1
              ? { ...message, images: request.images }
              : message,
          )
        : request.messages;
      response = await this.client.chat({
        model,
        messages,
        stream: true,
        options,
        format: request.format,
      });
    } else {
      response = await this.client.generate({
        model,
        prompt: request.prompt,
        stream: true,
        options,
        format: request.format,
        images: request.images,
      });
    }
    let aggregate = '';
    for await (const part of response as any) {
      const text = 'message' in part ? part.message?.content : part.response;
      if (typeof text === 'string' && text) {
        aggregate += text;
        yield { type: 'delta', text };
      }
    }
    yield { type: 'complete', text: aggregate };
  }

  public async listModels(): Promise<string[]> {
    try {
      const response = await this.client.list();
      return response.models.map((m) => m.name);
    } catch (error) {
      console.error('[OllamaClient] Failed to list models:', error);
      throw error;
    }
  }

  public async analyzeImage(base64Png: string, prompt: string, model?: string): Promise<ModelResult> {
    return this.generate({ prompt, model: model ?? this.defaultModel, images: [base64Png] });
  }

  private createClient(): Ollama {
    const authHeader = this.apiKey
      ? this.apiKey.startsWith('Bearer ')
        ? this.apiKey
        : `Bearer ${this.apiKey}`
      : undefined;

    const headers = authHeader
      ? {
        Authorization: authHeader,
      }
      : undefined;

    return new Ollama({
      host: this.baseUrl,
      headers,
    });
  }

  private normaliseHost(input: string): string {
    const trimmed = input.trim();
    if (!trimmed || trimmed === 'https://ollama.com') {
      return 'http://localhost:11434';
    }

    let host = trimmed.replace(/\/+$/, '');
    const generateSuffix = '/api/generate';
    if (host.endsWith(generateSuffix)) {
      host = host.slice(0, -generateSuffix.length);
    }
    return host || 'http://localhost:11434';
  }
}

export default OllamaClient;
