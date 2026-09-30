import type {
  ModelChatRequest,
  ModelClient,
  ModelGenerateRequest,
  ModelResult,
  ModelStreamEvent,
} from './model_client';

export interface OpenAIClientOptions {
  apiKey: string;
  baseUrl?: string;
  defaultModel?: string;
}

export class OpenAIClient implements ModelClient {
  private apiKey: string;
  private baseUrl: string;
  private defaultModel: string;

  constructor(options: OpenAIClientOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? 'https://api.openai.com/v1').replace(/\/+$/, '');
    this.defaultModel = options.defaultModel ?? 'gpt-4o-mini';
  }

  public updateDefaults(options: Partial<OpenAIClientOptions>): void {
    if (options.apiKey !== undefined) this.apiKey = options.apiKey;
    if (options.baseUrl !== undefined) this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    if (options.defaultModel !== undefined) this.defaultModel = options.defaultModel;
  }

  public async chat(request: ModelChatRequest): Promise<ModelResult> {
    const model = request.model || this.defaultModel;
    const body: Record<string, unknown> = {
      model,
      messages: request.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      ...(request.format === 'json' ? { response_format: { type: 'json_object' } } : {}),
      ...(request.options ?? {}),
    };

    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`[OpenAIClient] HTTP ${res.status}: ${errText}`);
    }

    const data = (await res.json()) as any;
    const response = data.choices?.[0]?.message?.content ?? '';
    return { response };
  }

  public async generate(request: ModelGenerateRequest): Promise<ModelResult> {
    return this.chat({
      messages: [{ role: 'user', content: request.prompt }],
      model: request.model,
      format: request.format,
      options: request.options,
    });
  }

  public async listModels(): Promise<string[]> {
    try {
      const res = await fetch(`${this.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      if (!res.ok) return [this.defaultModel];
      const data = (await res.json()) as any;
      if (Array.isArray(data.data)) {
        return data.data.map((m: any) => m.id);
      }
      return [this.defaultModel];
    } catch {
      return [this.defaultModel];
    }
  }

  public async *stream(
    request: ModelChatRequest | ModelGenerateRequest,
  ): AsyncIterable<ModelStreamEvent> {
    const isChat = 'messages' in request;
    const messages = isChat
      ? (request as ModelChatRequest).messages
      : [{ role: 'user' as const, content: (request as ModelGenerateRequest).prompt }];

    const model = request.model || this.defaultModel;
    const body = {
      model,
      messages,
      stream: true,
      ...(request.options ?? {}),
    };

    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok || !res.body) {
      const fallback = await this.chat(isChat ? (request as ModelChatRequest) : {
        messages: [{ role: 'user', content: (request as ModelGenerateRequest).prompt }],
        model: request.model,
      });
      yield { type: 'complete', text: fallback.response };
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let accumulated = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const dataStr = trimmed.slice(5).trim();
          if (dataStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(dataStr);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              accumulated += delta;
              yield { type: 'delta', text: delta };
            }
          } catch {
            // Ignore malformed streaming chunks and continue reading the stream.
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    yield { type: 'complete', text: accumulated };
  }
}
