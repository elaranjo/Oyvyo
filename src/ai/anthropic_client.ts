import Anthropic from '@anthropic-ai/sdk';
import type {
  ModelClient,
  ModelChatRequest,
  ModelGenerateRequest,
  ModelResult,
} from './model_client';

export interface AnthropicClientOptions {
  apiKey: string;
  defaultModel?: string;
  maxTokens?: number;
}

const JSON_INSTRUCTION =
  '\n\nRespond ONLY with a valid JSON object. No markdown fences, no prose outside the JSON.';

export class AnthropicClient implements ModelClient {
  private client: Anthropic;
  private defaultModel?: string;
  private maxTokens: number;

  constructor(options: AnthropicClientOptions) {
    this.client = new Anthropic({ apiKey: options.apiKey });
    this.defaultModel = options.defaultModel;
    this.maxTokens = options.maxTokens ?? 16000;
  }

  public updateDefaults(options: Partial<AnthropicClientOptions>): void {
    if (options.apiKey) {
      this.client = new Anthropic({ apiKey: options.apiKey });
    }
    if (options.defaultModel) {
      this.defaultModel = options.defaultModel;
    }
    if (options.maxTokens) {
      this.maxTokens = options.maxTokens;
    }
  }

  public async chat(request: ModelChatRequest): Promise<ModelResult> {
    const model = this.resolveModel(request.model);
    const wantsJson = request.format === 'json';

    // API exige que system vá em campo separado e mensagens alternem user/assistant.
    const systemParts: string[] = [];
    const messages: Anthropic.MessageParam[] = [];
    const nonSystemMsgs = request.messages.filter((m) => m.role !== 'system');
    for (let i = 0; i < request.messages.length; i++) {
      const msg = request.messages[i];
      if (msg.role === 'system') {
        systemParts.push(msg.content);
      } else {
        const isLastNonSystem = msg === nonSystemMsgs[nonSystemMsgs.length - 1];
        let textContent = msg.content;
        if (wantsJson && isLastNonSystem) {
          textContent += JSON_INSTRUCTION;
        }
        if (isLastNonSystem && request.images?.length) {
          const contentBlocks: Anthropic.ContentBlockParam[] = [
            ...request.images.map((img) => ({
              type: 'image' as const,
              source: {
                type: 'base64' as const,
                media_type: 'image/png' as const,
                data: img,
              },
            })),
            {
              type: 'text' as const,
              text: textContent,
            },
          ];
          messages.push({ role: msg.role, content: contentBlocks });
        } else {
          messages.push({ role: msg.role, content: textContent });
        }
      }
    }
    if (messages.length === 0) {
      throw new Error('[AnthropicClient] chat requires at least one non-system message');
    }

    const baseParams = {
      model,
      max_tokens: this.maxTokens,
      system: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
      messages,
    };

    // Structured outputs nativo quando schema informado; se o modelo/conta
    // não suportar (400), refaz com instrução em texto.
    if (wantsJson && request.schema) {
      try {
        const response = await this.client.messages.create({
          ...baseParams,
          output_config: {
            format: { type: 'json_schema', schema: request.schema },
          },
        } as Anthropic.MessageCreateParamsNonStreaming);
        return { response: this.extractText(response) };
      } catch (error) {
        if (!(error instanceof Anthropic.BadRequestError)) {
          throw this.wrapError(error);
        }
        console.warn(
          '[AnthropicClient] Structured output rejected; falling back to prompt instruction.',
        );
      }
    }

    try {
      const response = await this.client.messages.create(baseParams);
      return { response: this.extractText(response) };
    } catch (error) {
      throw this.wrapError(error);
    }
  }

  public async generate(request: ModelGenerateRequest): Promise<ModelResult> {
    return this.chat({
      messages: [{ role: 'user', content: request.prompt }],
      model: request.model,
      format: request.format,
      schema: request.schema,
    });
  }

  public async listModels(): Promise<string[]> {
    try {
      const ids: string[] = [];
      for await (const model of this.client.models.list()) {
        ids.push(model.id);
      }
      return ids;
    } catch (error) {
      console.error('[AnthropicClient] Failed to list models:', error);
      return [];
    }
  }

  public async analyzeImage(
    base64Png: string,
    prompt: string,
    model?: string,
  ): Promise<ModelResult> {
    try {
      const response = await this.client.messages.create({
        model: this.resolveModel(model),
        max_tokens: this.maxTokens,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: { type: 'base64', media_type: 'image/png', data: base64Png },
              },
              { type: 'text', text: prompt },
            ],
          },
        ],
      });
      return { response: this.extractText(response) };
    } catch (error) {
      throw this.wrapError(error);
    }
  }

  private resolveModel(requested?: string): string {
    const model = requested ?? this.defaultModel;
    if (!model) {
      throw new Error(
        '[AnthropicClient] No model selected. Pick one from the provider model list in Settings.',
      );
    }
    return model;
  }

  private extractText(response: Anthropic.Message): string {
    return response.content
      .filter((block): block is Anthropic.TextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('')
      .trim();
  }

  private wrapError(error: unknown): Error {
    if (error instanceof Anthropic.AuthenticationError) {
      return new Error('[AnthropicClient] Invalid API key. Check Settings.');
    }
    if (error instanceof Anthropic.RateLimitError) {
      return new Error('[AnthropicClient] Rate limited. Try again shortly.');
    }
    if (error instanceof Anthropic.APIError) {
      return new Error(`[AnthropicClient] API error ${error.status}: ${error.message}`);
    }
    return error instanceof Error ? error : new Error(String(error));
  }
}

export default AnthropicClient;
